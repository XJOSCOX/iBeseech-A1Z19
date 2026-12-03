BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_catalog.pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'Location Management requires the dedicated migration role' USING ERRCODE='42501';
  END IF;
END
$owner$;

-- Keep the existing observation row and its original expiry. Only new proofs
-- qualify for fresh display, Home confirmation, or travel inference.
ALTER TABLE ibeseech.device_dating_location
  ADD COLUMN approximate_cell_point extensions.geography(Point,4326),
  ADD COLUMN evidence_session uuid,
  ADD COLUMN accepted_at timestamptz,
  ADD COLUMN accuracy_metres double precision CHECK (accuracy_metres >= 0),
  ADD COLUMN proof_version smallint CHECK (proof_version IN (1,2));

CREATE TABLE ibeseech.member_location_state (
  profile_id uuid PRIMARY KEY REFERENCES ibeseech.member_profiles(id) ON DELETE CASCADE,
  current_revision bigint NOT NULL DEFAULT 0,
  choice_revision bigint NOT NULL DEFAULT 0,
  trip_revision bigint NOT NULL DEFAULT 0,
  home_version text,
  home_city_id integer,
  home_market text,
  home_point extensions.geography(Point,4326),
  home_uncertainty_metres double precision,
  home_confirmed_at timestamptz,
  home_evidence_revision bigint,
  home_deferred boolean NOT NULL DEFAULT false,
  dating_mode text CHECK (dating_mode IN ('current','home','ask')),
  remote_slot integer CHECK (remote_slot BETWEEN 1 AND 10),
  remote_version text,
  remote_city_id integer,
  trip_open boolean NOT NULL DEFAULT false,
  trip_choice text CHECK (trip_choice IN ('current','home')),
  trip_detection_epoch integer,
  CHECK ((home_point IS NULL) = (home_version IS NULL)),
  CHECK (trip_open OR trip_choice IS NULL),
  CHECK ((remote_slot IS NULL) = (remote_version IS NULL)),
  CHECK ((remote_slot IS NULL) = (remote_city_id IS NULL))
);

CREATE TABLE ibeseech.location_challenges (
  profile_id uuid NOT NULL REFERENCES ibeseech.member_profiles(id) ON DELETE CASCADE,
  session_id uuid NOT NULL,
  environment text NOT NULL,
  operation_id uuid NOT NULL,
  token uuid UNIQUE NOT NULL,
  precision text NOT NULL CHECK (precision IN ('legacy','approximate','precise')),
  base_revision bigint NOT NULL,
  issued_at timestamptz NOT NULL,
  renewed boolean NOT NULL DEFAULT false,
  used boolean NOT NULL DEFAULT false,
  result_digest bytea,
  PRIMARY KEY (profile_id,session_id,operation_id)
);
CREATE INDEX location_challenges_expiry ON ibeseech.location_challenges(issued_at);

CREATE TABLE ibeseech.location_request_budget (
  profile_id uuid NOT NULL REFERENCES ibeseech.member_profiles(id) ON DELETE CASCADE,
  session_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('issue','submit')),
  charged_at timestamptz NOT NULL
);
CREATE INDEX location_budget_account ON ibeseech.location_request_budget(profile_id,kind,charged_at);
CREATE INDEX location_budget_expiry ON ibeseech.location_request_budget(charged_at);

CREATE TABLE ibeseech.location_choice_operations (
  profile_id uuid NOT NULL REFERENCES ibeseech.member_profiles(id) ON DELETE CASCADE,
  session_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  digest bytea NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (profile_id,session_id,operation_id)
);
CREATE INDEX location_choice_expiry ON ibeseech.location_choice_operations(expires_at);

CREATE TABLE ibeseech.location_policy_versions (
  environment text NOT NULL,
  revision integer NOT NULL,
  settings jsonb NOT NULL,
  actor_id uuid,
  action text NOT NULL CHECK (action IN ('initial','publish','rollback')),
  source_revision integer,
  recorded_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (environment,revision)
);
CREATE TABLE ibeseech.location_policy_drafts (
  environment text PRIMARY KEY,
  base_revision integer NOT NULL,
  version integer NOT NULL,
  edited_by uuid NOT NULL,
  settings jsonb NOT NULL
);

DO $access$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY[
    'member_location_state','location_challenges','location_request_budget',
    'location_choice_operations','location_policy_versions','location_policy_drafts'
  ] LOOP
    EXECUTE format('ALTER TABLE ibeseech.%I ENABLE ROW LEVEL SECURITY',relation);
    EXECUTE format('ALTER TABLE ibeseech.%I FORCE ROW LEVEL SECURITY',relation);
    EXECUTE format('REVOKE ALL ON ibeseech.%I FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime',relation);
    EXECUTE format('CREATE POLICY location_owner ON ibeseech.%I TO ibeseech_migrator USING (true) WITH CHECK (true)',relation);
  END LOOP;
END
$access$;

CREATE FUNCTION ibeseech.location_policy_default() RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT '{"foregroundMinutes":15,"travelMiles":50,"coldLaunch":true,
    "travelDetection":true,"recoverableRetry":true,"defaultMode":"ask","backgroundTracking":false}'::jsonb
$$;

CREATE FUNCTION ibeseech.location_policy(request_environment text)
RETURNS TABLE(revision integer,settings jsonb,travel_epoch integer,travel_resumed_at timestamptz)
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce(p.revision,1),coalesce(p.settings,ibeseech.location_policy_default()),
    coalesce(disabled.revision,0),
    (SELECT v.recorded_at FROM ibeseech.location_policy_versions v
      WHERE v.environment=request_environment AND v.revision>disabled.revision
        AND v.settings->'travelDetection'='true'::jsonb ORDER BY v.revision LIMIT 1)
  -- A disabled revision remains a barrier even if an enabled rollback restores
  -- old values. Resume only with evidence captured after the reactivation.
  FROM (SELECT 1) seed LEFT JOIN LATERAL (
    SELECT v.revision,v.settings FROM ibeseech.location_policy_versions v
    WHERE v.environment=request_environment ORDER BY v.revision DESC LIMIT 1
  ) p ON true
  CROSS JOIN LATERAL (
    SELECT max(v.revision) AS revision FROM ibeseech.location_policy_versions v
    WHERE v.environment=request_environment AND v.settings->'travelDetection'='false'::jsonb
  ) disabled
$$;

INSERT INTO ibeseech.location_policy_versions(environment,revision,settings,action)
SELECT environment,1,ibeseech.location_policy_default(),'initial'
FROM unnest(ARRAY['local','development']) environment;

CREATE FUNCTION ibeseech.location_is_fresh(
  proof_version smallint, observed_at timestamptz, expires_at timestamptz, minutes integer, at_time timestamptz
) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce(proof_version IN (1,2) AND expires_at>at_time
    AND observed_at<=at_time AND observed_at>at_time-make_interval(mins=>2*minutes),false)
$$;

CREATE FUNCTION ibeseech.location_trip_transition(
  was_open boolean, lower_metres double precision, upper_metres double precision, threshold_miles integer
) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE WHEN was_open THEN NOT coalesce(
      upper_metres <= (threshold_miles-greatest(4,threshold_miles*0.2))*1609.344,false)
    ELSE coalesce(lower_metres>=threshold_miles*1609.344,false) END
$$;

CREATE FUNCTION ibeseech.location_paid_origin(profile uuid, env text, wanted_slot integer)
RETURNS TABLE(point extensions.geography, label text, market text, version text, city_id integer)
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT c.center,c.label,c.market_code,c.version,c.geoname_id
  FROM ibeseech.discovery_selected_locations s
  JOIN ibeseech.member_profiles p ON p.id=s.profile_id
  JOIN ibeseech.location_catalog cat ON cat.version=s.version AND cat.active
  JOIN ibeseech.location_city_reference c ON (c.version,c.geoname_id)=(s.version,s.city_id)
  CROSS JOIN LATERAL (SELECT ibeseech.discovery_tier(p.account_id,env) AS tier) t
  WHERE s.profile_id=profile AND s.slot=wanted_slot
    AND t.tier IN ('gold','platinum')
    AND s.slot<=(ibeseech.discovery_effective_policy(ibeseech.discovery_policy_current())
      #>> ARRAY['location','maxSelected',t.tier])::integer
    AND ibeseech.discovery_market_active(env,c.market_code)
$$;

CREATE FUNCTION ibeseech.location_origin(profile uuid, env text, legacy_slot integer)
RETURNS TABLE(
  kind text,point extensions.geography, label text, market text,
  fresh boolean, current_label text, current_market text, scope jsonb, reason text
)
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  WITH evaluated AS (
    SELECT l.version,l.city_id,coalesce(city.market_code,l.region_code) AS device_market,
      coalesce(city.label,l.region_code) AS device_label,
      l.precise_point IS NOT NULL AS is_precise, l.precise_point,l.coarse_point,
      coalesce(l.precise_point,l.approximate_cell_point,l.coarse_point,city.center) AS device_point,
      ibeseech.location_is_fresh(l.proof_version,l.observed_at,l.expires_at,
        (cfg.settings->>'foregroundMinutes')::integer,statement_timestamp()) AS fresh,
      state.home_point,state.home_version,state.home_market,state.home_city_id,
      coalesce(home_city.label,state.home_market) AS home_label,
      paid.point AS paid_point,paid.label AS paid_label,paid.market AS paid_market,
      paid.version AS paid_version,paid.city_id AS paid_city,
      CASE WHEN state.dating_mode IN ('home','current') THEN state.dating_mode='home'
        WHEN (cfg.settings->>'travelDetection')::boolean AND state.trip_open
          AND state.trip_detection_epoch=cfg.travel_epoch
          AND (state.trip_choice IS NOT NULL OR coalesce(state.dating_mode,cfg.settings->>'defaultMode')='ask')
          THEN state.trip_choice IS DISTINCT FROM 'current'
        ELSE coalesce(state.dating_mode,cfg.settings->>'defaultMode')='home' END AS wants_home
    FROM ibeseech.device_dating_location l
    JOIN ibeseech.location_catalog cat ON cat.version=l.version AND cat.active
    LEFT JOIN ibeseech.location_city_reference city ON (city.version,city.geoname_id)=(l.version,l.city_id)
    LEFT JOIN ibeseech.member_location_state state ON state.profile_id=l.profile_id
    LEFT JOIN ibeseech.location_city_reference home_city ON (home_city.version,home_city.geoname_id)=(state.home_version,state.home_city_id)
    CROSS JOIN ibeseech.location_policy(env) cfg
    LEFT JOIN LATERAL ibeseech.location_paid_origin(l.profile_id,coalesce(env,''),coalesce(legacy_slot,state.remote_slot)) paid
      ON legacy_slot IS NOT NULL OR (paid.version,paid.city_id)=(state.remote_version,state.remote_city_id)
    WHERE l.profile_id=profile AND l.expires_at>statement_timestamp()
  ), chosen AS (
    SELECT e.*,CASE WHEN paid_point IS NOT NULL THEN 'remote'
      WHEN legacy_slot IS NOT NULL THEN NULL
      WHEN wants_home AND home_point IS NOT NULL AND home_version=version
        AND ibeseech.discovery_market_active(env,home_market) THEN 'home'
      WHEN device_point IS NOT NULL AND ibeseech.discovery_market_active(env,device_market) THEN 'current'
      END AS kind
    FROM evaluated e WHERE device_point IS NOT NULL
  )
  SELECT c.kind,CASE c.kind WHEN 'remote' THEN paid_point WHEN 'home' THEN home_point ELSE device_point END,
    CASE c.kind WHEN 'remote' THEN paid_label WHEN 'home' THEN home_label ELSE device_label END,
    CASE c.kind WHEN 'remote' THEN paid_market WHEN 'home' THEN home_market ELSE device_market END,
    c.fresh,device_label,device_market,
    jsonb_build_array(c.kind,fresh,is_precise,
      CASE c.kind WHEN 'remote' THEN jsonb_build_array(paid_version,paid_city)
        WHEN 'home' THEN jsonb_build_array(home_version,home_city_id,home_market,sha256(extensions.st_asbinary(home_point::extensions.geometry)))
        ELSE jsonb_build_array(version,city_id,device_market,sha256(extensions.st_asbinary(device_point::extensions.geometry))) END),
    CASE c.kind WHEN 'remote' THEN 'selected_remote' WHEN 'home' THEN 'confirmed_home'
      ELSE CASE WHEN wants_home THEN 'home_unavailable'
        WHEN fresh THEN 'current_observation' ELSE 'saved_observation' END END
  FROM chosen c WHERE c.kind IS NOT NULL
$$;

-- Keep the stable outward function signature used by the existing delivery and
-- media paths. Its distance output is for disclosure, not membership testing.
CREATE OR REPLACE FUNCTION ibeseech.discovery_proximity(
  viewer_profile uuid, subject_profile uuid, request_environment text, selected_slot integer
) RETURNS TABLE(within_radius boolean, distance_metres double precision, remote_origin boolean)
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce(extensions.st_dwithin(v.point,s.point,
      least(ibeseech.discovery_radius_miles(viewer_profile),ibeseech.discovery_radius_miles(subject_profile))*1609.344)
      AND ibeseech.discovery_radius_miles(viewer_profile) IS NOT NULL
      AND ibeseech.discovery_radius_miles(subject_profile) IS NOT NULL,false),
    CASE WHEN v.kind='current' AND s.kind='current' AND v.fresh AND s.fresh
      THEN extensions.st_distance(v.point,s.point) END,
    v.kind='remote' OR s.kind='remote'
  FROM ibeseech.location_origin(viewer_profile,request_environment,selected_slot) v
  CROSS JOIN ibeseech.location_origin(subject_profile,request_environment,NULL) s
$$;

CREATE FUNCTION ibeseech.location_charge(profile uuid, session uuid, category text, at_time timestamptz)
RETURNS integer LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  oldest_account timestamptz;
  oldest_session timestamptz;
  account_count integer;
  session_count integer;
  retry_at timestamptz;
BEGIN
  -- The authenticated outer command holds the existing account lock.
  SELECT count(*),min(charged_at),count(*) FILTER (WHERE session_id=session),
    min(charged_at) FILTER (WHERE session_id=session)
  INTO account_count,oldest_account,session_count,oldest_session
  FROM ibeseech.location_request_budget b
  WHERE b.profile_id=profile AND b.kind=category AND b.charged_at>at_time-interval '60 seconds';
  IF account_count>=12 OR session_count>=4 THEN
    retry_at:=greatest(CASE WHEN account_count>=12 THEN oldest_account END,
      CASE WHEN session_count>=4 THEN oldest_session END)+interval '60 seconds';
    RETURN greatest(1,ceil(extract(epoch FROM retry_at-at_time))::integer);
  END IF;
  INSERT INTO ibeseech.location_request_budget VALUES(profile,session,category,at_time);
  RETURN 0;
END
$$;

CREATE FUNCTION ibeseech.location_evidence_view(profile uuid, catalog text, env text, at_time timestamptz)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce((
    SELECT jsonb_build_object(
      'state',CASE WHEN ibeseech.location_is_fresh(l.proof_version,l.observed_at,l.expires_at,
        (p.settings->>'foregroundMinutes')::integer,at_time) THEN 'fresh' ELSE 'saved' END,
      'code',coalesce(c.geoname_id::text,'region:'||l.region_code),'label',coalesce(c.label,l.region_code),
      'regionCode',coalesce(c.market_code,l.region_code),'source','foreground',
      'ageSeconds',greatest(0,floor(extract(epoch FROM at_time-l.observed_at))),
      'observedAt',l.observed_at,'expiresAt',l.expires_at,
      'precision',CASE WHEN l.precise_point IS NULL THEN 'approximate' ELSE 'precise' END)
    FROM ibeseech.device_dating_location l
    LEFT JOIN ibeseech.location_city_reference c ON (c.version,c.geoname_id)=(l.version,l.city_id)
    CROSS JOIN ibeseech.location_policy(env) p
    WHERE l.profile_id=profile AND l.version=catalog AND l.expires_at>at_time
  ),'{"state":"unavailable"}'::jsonb)
$$;

CREATE FUNCTION ibeseech.location_accept_observation(
  profile uuid, evidence_session uuid, catalog text, env text, payload jsonb,
  at_time timestamptz, capture_time timestamptz, protocol smallint, accuracy_metres double precision
) RETURNS text LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  selected_city integer;
  market text;
  matched_boundaries integer;
  grid extensions.geometry;
  point extensions.geography;
  lat integer;
  lon integer;
  precise boolean := payload ? 'latitudeE5' OR payload ? 'longitudeE5';
  prior ibeseech.device_dating_location;
  state ibeseech.member_location_state;
  cfg record;
  distance_metres double precision;
  uncertainty double precision;
  open_next boolean;
  trip_changed boolean:=false;
  same_area boolean;
BEGIN
  SELECT * INTO prior FROM ibeseech.device_dating_location l WHERE l.profile_id=profile;
  IF prior.observed_at IS NOT NULL AND prior.observed_at>=capture_time THEN RETURN 'conflict'; END IF;
  IF precise THEN
    IF jsonb_typeof(payload->'latitudeE5') IS DISTINCT FROM 'number'
      OR jsonb_typeof(payload->'longitudeE5') IS DISTINCT FROM 'number'
      OR coalesce(payload->>'latitudeE5','') !~ '^-?[0-9]{1,8}$'
      OR coalesce(payload->>'longitudeE5','') !~ '^-?[0-9]{1,8}$'
      THEN RETURN 'invalid'; END IF;
    lat := (payload->>'latitudeE5')::integer;
    lon := (payload->>'longitudeE5')::integer;
    IF lat NOT BETWEEN -9000000 AND 8999999 OR lon NOT BETWEEN -18000000 AND 17999999
      THEN RETURN 'invalid'; END IF;
    grid := extensions.st_setsrid(extensions.st_makepoint(lon/100000.0,lat/100000.0),4326);
  ELSE
    IF jsonb_typeof(payload->'latitudeCell') IS DISTINCT FROM 'number'
      OR jsonb_typeof(payload->'longitudeCell') IS DISTINCT FROM 'number'
      OR coalesce(payload->>'latitudeCell','') !~ '^-?[0-9]{1,4}$'
      OR coalesce(payload->>'longitudeCell','') !~ '^-?[0-9]{1,4}$'
      THEN RETURN 'invalid'; END IF;
    lat := (payload->>'latitudeCell')::integer;
    lon := (payload->>'longitudeCell')::integer;
    IF lat NOT BETWEEN -4500 AND 4499 OR lon NOT BETWEEN -9000 AND 8999
      THEN RETURN 'invalid'; END IF;
    grid := extensions.st_makeenvelope(lon*0.02,lat*0.02,(lon+1)*0.02,(lat+1)*0.02,4326);
  END IF;
  point := (CASE WHEN precise THEN grid ELSE extensions.st_centroid(grid) END)::extensions.geography;
  SELECT count(*),min(b.market_code) INTO matched_boundaries,market
  FROM ibeseech.location_market_reference b
  WHERE b.version=catalog AND extensions.st_intersects(b.boundary,grid);
  -- A coastal cell may cover water. When it misses all mapped land, accept
  -- only a single nearby geographic reference within the coastline tolerance.
  IF matched_boundaries=0 THEN
    SELECT count(*),min(b.market_code) INTO matched_boundaries,market
    FROM ibeseech.location_market_reference b
    WHERE b.version=catalog AND extensions.st_dwithin(b.boundary::extensions.geography,point,5000);
  END IF;
  IF matched_boundaries<>1 THEN RETURN 'unavailable'; END IF;
  SELECT c.geoname_id INTO selected_city FROM ibeseech.location_city_reference c
  JOIN ibeseech.location_market_reference b USING (version,market_code)
  WHERE c.version=catalog AND c.market_code=market AND extensions.st_dwithin(c.center,point,50000)
    AND extensions.st_covers(b.boundary,c.center::extensions.geometry)
  ORDER BY extensions.st_distance(c.center,point),c.geoname_id LIMIT 1;

  SELECT * INTO cfg FROM ibeseech.location_policy(env);
  SELECT * INTO state FROM ibeseech.member_location_state s WHERE s.profile_id=profile;
  IF protocol=2 AND state.home_point IS NOT NULL AND state.home_version=catalog
    AND (cfg.settings->>'travelDetection')::boolean
    AND (cfg.travel_resumed_at IS NULL OR capture_time>=cfg.travel_resumed_at)
    AND ibeseech.location_is_fresh(protocol,capture_time,capture_time+interval '24 hours',
      (cfg.settings->>'foregroundMinutes')::integer,at_time) THEN
    distance_metres:=extensions.st_distance(state.home_point,point);
    uncertainty:=state.home_uncertainty_metres+greatest(accuracy_metres,CASE WHEN precise THEN 100 ELSE 3200 END);
    open_next:=ibeseech.location_trip_transition(state.trip_open,
      greatest(0,distance_metres-uncertainty),distance_metres+uncertainty,(cfg.settings->>'travelMiles')::integer);
    trip_changed:=open_next IS DISTINCT FROM state.trip_open
      OR (open_next AND state.trip_detection_epoch IS DISTINCT FROM cfg.travel_epoch);
    IF trip_changed THEN
      UPDATE ibeseech.member_location_state s SET trip_open=open_next,
        trip_detection_epoch=CASE WHEN open_next THEN cfg.travel_epoch END,
        trip_choice=CASE WHEN open_next AND state.trip_open THEN state.trip_choice END,
        trip_revision=s.trip_revision+1 WHERE s.profile_id=profile;
    END IF;
  ELSIF protocol=2 AND state.trip_open AND state.home_version IS DISTINCT FROM catalog THEN
    trip_changed:=true;
    UPDATE ibeseech.member_location_state s SET trip_open=false,trip_choice=NULL,trip_detection_epoch=NULL,
      trip_revision=s.trip_revision+1 WHERE s.profile_id=profile;
  END IF;

  same_area:=prior.version=catalog AND prior.city_id IS NOT DISTINCT FROM selected_city
    AND prior.region_code IS NOT DISTINCT FROM (CASE WHEN selected_city IS NULL THEN market END)
    AND (prior.precise_point IS NOT NULL)=precise AND prior.proof_version=protocol
    AND extensions.st_dwithin(coalesce(prior.precise_point,prior.approximate_cell_point,prior.coarse_point,(
      SELECT c.center FROM ibeseech.location_city_reference c WHERE (c.version,c.geoname_id)=(prior.version,prior.city_id))),
      point,CASE WHEN precise THEN 100 ELSE 3200 END);
  IF same_area AND prior.observed_at>at_time-make_interval(mins=>(cfg.settings->>'foregroundMinutes')::integer)
    AND NOT trip_changed
  THEN RETURN 'ok'; END IF;

  INSERT INTO ibeseech.device_dating_location AS location(
    profile_id,version,city_id,region_code,observed_at,expires_at,precise_point,coarse_point,
    evidence_session,accepted_at,proof_version,accuracy_metres,approximate_cell_point
  ) VALUES (
    profile,catalog,selected_city,CASE WHEN selected_city IS NULL THEN market END,
    capture_time,capture_time+interval '24 hours',
    CASE WHEN precise THEN CASE WHEN same_area THEN prior.precise_point ELSE point END END,
    CASE WHEN NOT precise AND selected_city IS NULL THEN
      CASE WHEN same_area THEN coalesce(prior.coarse_point,point) ELSE point END END,
    evidence_session,at_time,protocol,greatest(accuracy_metres,CASE WHEN precise THEN 100 ELSE 3200 END),
    CASE WHEN NOT precise THEN CASE WHEN same_area THEN coalesce(prior.approximate_cell_point,point) ELSE point END END
  )
  ON CONFLICT (profile_id) DO UPDATE SET version=excluded.version,city_id=excluded.city_id,
    region_code=excluded.region_code,observed_at=excluded.observed_at,expires_at=excluded.expires_at,
    precise_point=excluded.precise_point,coarse_point=excluded.coarse_point,
    evidence_session=excluded.evidence_session,accepted_at=excluded.accepted_at,
    proof_version=excluded.proof_version,accuracy_metres=excluded.accuracy_metres,
    approximate_cell_point=excluded.approximate_cell_point;
  UPDATE ibeseech.member_location_state s SET current_revision=s.current_revision+1 WHERE s.profile_id=profile;
  RETURN 'ok';
END
$$;

CREATE FUNCTION ibeseech.location_acquisition(
  profile uuid, session uuid, env text, catalog text, op uuid, action text, payload jsonb, protocol smallint
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  now_at timestamptz:=statement_timestamp();
  state ibeseech.member_location_state;
  proof ibeseech.location_challenges;
  precision text;
  next_token uuid;
  retry_seconds integer;
  age_ms integer;
  captured timestamptz;
  accuracy double precision;
  digest bytea;
  resolution text;
  renewal boolean;
BEGIN
  INSERT INTO ibeseech.member_location_state(profile_id) VALUES(profile) ON CONFLICT DO NOTHING;
  SELECT * INTO state FROM ibeseech.member_location_state s WHERE s.profile_id=profile;
  IF action='clear' THEN
    DELETE FROM ibeseech.device_dating_location l WHERE l.profile_id=profile
      AND (l.evidence_session=session OR l.evidence_session IS NULL OR payload->>'reason'='member_clear');
    IF FOUND THEN
      UPDATE ibeseech.member_location_state s SET current_revision=s.current_revision+1,
        trip_revision=s.trip_revision+CASE WHEN s.trip_open THEN 1 ELSE 0 END,
        trip_open=false,trip_choice=NULL,trip_detection_epoch=NULL WHERE s.profile_id=profile;
    END IF;
    DELETE FROM ibeseech.location_challenges c WHERE c.profile_id=profile
      AND (c.session_id=session OR payload->>'reason'='member_clear');
    RETURN '{"outcome":"ok"}';
  END IF;
  IF catalog IS NULL THEN RETURN '{"outcome":"unavailable"}'; END IF;
  IF action='cancel' THEN
    UPDATE ibeseech.location_challenges c SET used=true WHERE c.profile_id=profile AND c.session_id=session
      AND c.environment=env AND c.operation_id=op AND NOT c.used;
    RETURN '{"outcome":"ok"}';
  END IF;
  IF action='challenge' THEN
    precision:=CASE WHEN protocol=1 THEN 'legacy' ELSE payload->>'precision' END;
    renewal:=coalesce(payload->'renew'='true'::jsonb,false);
    IF precision IS NULL OR precision NOT IN ('legacy','approximate','precise')
      OR (protocol=2 AND precision='legacy') THEN RETURN '{"outcome":"invalid"}'; END IF;
    IF protocol=1 THEN
      SELECT * INTO proof FROM ibeseech.location_challenges c
      WHERE c.profile_id=profile AND c.session_id=session AND c.environment=env AND c.precision='legacy'
        AND NOT c.used AND c.issued_at>now_at-interval '90 seconds'
        AND c.base_revision=state.current_revision ORDER BY c.issued_at DESC LIMIT 1;
    ELSE
      SELECT * INTO proof FROM ibeseech.location_challenges c
      WHERE c.profile_id=profile AND c.session_id=session AND c.environment=env AND c.operation_id=op;
    END IF;
    IF proof.token IS NOT NULL THEN
      IF proof.precision<>precision OR proof.used OR proof.base_revision<>state.current_revision
        THEN RETURN '{"outcome":"conflict"}'; END IF;
      IF proof.issued_at>now_at-interval '90 seconds' THEN
        RETURN jsonb_build_object('outcome','ok','challenge',proof.token,'expiresAt',proof.issued_at+interval '90 seconds');
      END IF;
      IF NOT renewal OR proof.renewed OR proof.issued_at<=now_at-interval '180 seconds'
        THEN RETURN '{"outcome":"challenge_expired"}'; END IF;
    ELSIF renewal THEN
      RETURN '{"outcome":"challenge_expired"}';
    END IF;
    retry_seconds:=ibeseech.location_charge(profile,session,'issue',now_at);
    IF retry_seconds>0 THEN RETURN jsonb_build_object('outcome','rate_limited','retryAfterSeconds',retry_seconds); END IF;
    next_token:=gen_random_uuid();
    INSERT INTO ibeseech.location_challenges AS c(profile_id,session_id,environment,operation_id,token,
      precision,base_revision,issued_at,renewed)
    VALUES(profile,session,env,op,next_token,precision,state.current_revision,now_at,renewal)
    ON CONFLICT (profile_id,session_id,operation_id) DO UPDATE SET token=excluded.token,
      issued_at=excluded.issued_at,renewed=true
    WHERE renewal;
    IF NOT FOUND THEN RETURN '{"outcome":"conflict"}'; END IF;
    RETURN jsonb_build_object('outcome','ok','challenge',next_token,'expiresAt',now_at+interval '90 seconds');
  END IF;
  IF action<>'submit' THEN RETURN '{"outcome":"invalid"}'; END IF;
  IF coalesce(payload->>'challenge','') ~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' THEN
    SELECT * INTO proof FROM ibeseech.location_challenges c
    WHERE c.profile_id=profile AND c.session_id=session AND c.environment=env
      AND c.token=(payload->>'challenge')::uuid
      AND ((protocol=1 AND c.precision='legacy') OR
           (protocol=2 AND c.precision<>'legacy' AND c.operation_id=op));
  END IF;
  digest:=sha256(convert_to(jsonb_build_array(op,payload)::text,'UTF8'));
  IF proof.used AND proof.issued_at>now_at-interval '90 seconds' AND proof.result_digest=digest THEN
    RETURN '{"outcome":"ok","replayed":true}';
  END IF;
  retry_seconds:=ibeseech.location_charge(profile,session,'submit',now_at);
  IF retry_seconds>0 THEN RETURN jsonb_build_object('outcome','rate_limited','retryAfterSeconds',retry_seconds); END IF;
  IF proof.token IS NULL OR proof.issued_at<=now_at-interval '90 seconds'
    THEN RETURN '{"outcome":"challenge_expired"}'; END IF;
  IF proof.used THEN RETURN '{"outcome":"conflict"}'; END IF;
  UPDATE ibeseech.location_challenges c SET used=true WHERE c.token=proof.token;
  IF proof.base_revision<>state.current_revision THEN RETURN '{"outcome":"conflict"}'; END IF;
  IF protocol=1 THEN
    IF (SELECT count(*) FROM jsonb_object_keys(payload))<>4
      OR jsonb_typeof(payload->'capturedAtMs') IS DISTINCT FROM 'number'
      OR coalesce(payload->>'capturedAtMs','') !~ '^[0-9]{1,14}$'
      OR (payload->>'capturedAtMs')::bigint NOT BETWEEN
        extract(epoch FROM now_at-interval '15 minutes')*1000 AND extract(epoch FROM now_at+interval '60 seconds')*1000
      THEN RETURN '{"outcome":"invalid"}'; END IF;
    captured:=least(now_at,to_timestamp((payload->>'capturedAtMs')::double precision/1000));
  ELSE
    IF (SELECT count(*) FROM jsonb_object_keys(payload))<>5
      OR jsonb_typeof(payload->'fixAgeMs') IS DISTINCT FROM 'number'
      OR coalesce(payload->>'fixAgeMs','') !~ '^[0-9]{1,5}$'
      OR (payload->>'fixAgeMs')::integer>=90000
      OR jsonb_typeof(payload->'accuracyMetres') IS DISTINCT FROM 'number'
      OR (payload->>'accuracyMetres')::numeric NOT BETWEEN 0 AND 20000000
      OR (proof.precision='precise')<>(payload ? 'latitudeE5' AND payload ? 'longitudeE5')
      THEN RETURN '{"outcome":"invalid"}'; END IF;
    age_ms:=(payload->>'fixAgeMs')::integer;
    accuracy:=(payload->>'accuracyMetres')::double precision;
    IF proof.precision='precise' AND accuracy>100 THEN RETURN '{"outcome":"invalid"}'; END IF;
    captured:=now_at-make_interval(secs=>age_ms/1000.0);
    IF captured<proof.issued_at THEN RETURN '{"outcome":"challenge_expired"}'; END IF;
  END IF;
  resolution:=ibeseech.location_accept_observation(profile,session,catalog,env,payload,now_at,captured,protocol,accuracy);
  IF resolution='ok' THEN UPDATE ibeseech.location_challenges c SET result_digest=digest WHERE c.token=proof.token; END IF;
  RETURN jsonb_build_object('outcome',resolution);
END
$$;

CREATE FUNCTION ibeseech.location_snapshot(profile uuid, catalog text, env text, base jsonb)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT jsonb_build_object(
    'policy',cfg.settings || jsonb_build_object('revision',cfg.revision),
    'current',ibeseech.location_evidence_view(profile,catalog,env,statement_timestamp())-'code'-'observedAt',
    'home',CASE WHEN s.home_point IS NOT NULL THEN jsonb_build_object(
      'area',coalesce(city.label,s.home_market),'regionCode',s.home_market,'confirmedAt',s.home_confirmed_at) END,
    'homeDeferred',coalesce(s.home_deferred,false),
    'dating',jsonb_build_object('mode',coalesce(s.dating_mode,cfg.settings->>'defaultMode'),
      'explicitMode',s.dating_mode IS NOT NULL,'kind',o.kind,'area',o.label,'regionCode',o.market,
      'reason',o.reason,'savedRemoteSlot',s.remote_slot),
    'trip',CASE WHEN s.trip_open AND s.trip_detection_epoch=cfg.travel_epoch AND
      (cfg.settings->>'travelDetection')::boolean AND o.fresh THEN jsonb_build_object(
        'choice',s.trip_choice,'actions',jsonb_build_array('current','home','relocate')) END,
    'radius',jsonb_build_object('miles',ibeseech.discovery_radius_miles(profile),
      'explicit',coalesce((SELECT dp.answers ? 'radius' FROM ibeseech.dating_preferences dp WHERE dp.profile_id=profile),false),
      'unit',coalesce(base->'preferences'->>'unit','mi'),'policy',base->'policy','revision',base->'revision'),
    'remoteSlots',coalesce((SELECT (ibeseech.discovery_effective_policy(ibeseech.discovery_policy_current())
      #>> ARRAY['location','maxSelected',ibeseech.discovery_tier(p.account_id,env)])::integer
      FROM ibeseech.member_profiles p WHERE p.id=profile),0),
    'revisions',jsonb_build_object('current',coalesce(s.current_revision,0),
      'choice',coalesce(s.choice_revision,0),'trip',coalesce(s.trip_revision,0)))
  FROM ibeseech.location_policy(env) cfg
  LEFT JOIN ibeseech.member_location_state s ON s.profile_id=profile
  LEFT JOIN ibeseech.location_city_reference city ON (city.version,city.geoname_id)=(s.home_version,s.home_city_id)
  LEFT JOIN LATERAL ibeseech.location_origin(profile,env,NULL) o ON true
$$;

CREATE FUNCTION ibeseech.location_choice(
  profile uuid, session uuid, env text, catalog text, op uuid, action text, payload jsonb
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  state ibeseech.member_location_state;
  observation ibeseech.device_dating_location;
  paid record;
  cfg record;
  before_digest bytea;
  digest bytea:=sha256(convert_to(jsonb_build_array(action,payload)::text,'UTF8'));
  market text;
  home_anchor extensions.geography;
  point extensions.geometry;
  mode text:=payload->>'mode';
  wanted_slot integer;
BEGIN
  SELECT o.digest INTO before_digest FROM ibeseech.location_choice_operations o
  WHERE o.profile_id=profile AND o.session_id=session AND o.operation_id=op
    AND o.expires_at>statement_timestamp();
  IF FOUND THEN
    RETURN CASE WHEN before_digest=digest THEN '{"outcome":"ok","replayed":true}'::jsonb
      ELSE '{"outcome":"conflict"}'::jsonb END;
  END IF;
  INSERT INTO ibeseech.member_location_state(profile_id) VALUES(profile) ON CONFLICT DO NOTHING;
  SELECT * INTO state FROM ibeseech.member_location_state s WHERE s.profile_id=profile;
  IF payload->'choiceRevision' IS DISTINCT FROM to_jsonb(state.choice_revision) THEN RETURN '{"outcome":"conflict"}'; END IF;
  IF action IN ('confirmHome','relocateHome','chooseTrip','setRemoteSlot')
    AND payload->'currentRevision' IS DISTINCT FROM to_jsonb(state.current_revision)
    THEN RETURN '{"outcome":"conflict"}'; END IF;
  IF action IN ('confirmHome','relocateHome','clearHome','chooseTrip')
    AND payload->'tripRevision' IS DISTINCT FROM to_jsonb(state.trip_revision)
    THEN RETURN '{"outcome":"conflict"}'; END IF;
  IF action IN ('confirmHome','relocateHome') THEN
    IF (action='confirmHome')<>(state.home_point IS NULL) THEN RETURN '{"outcome":"conflict"}'; END IF;
    SELECT * INTO cfg FROM ibeseech.location_policy(env);
    SELECT * INTO observation FROM ibeseech.device_dating_location l WHERE l.profile_id=profile AND l.version=catalog;
    IF observation.proof_version IS DISTINCT FROM 2 OR observation.evidence_session IS DISTINCT FROM session
      OR NOT ibeseech.location_is_fresh(observation.proof_version,observation.observed_at,observation.expires_at,
      (cfg.settings->>'foregroundMinutes')::integer,statement_timestamp()) THEN RETURN '{"outcome":"unavailable"}'; END IF;
    SELECT c.market_code INTO market FROM ibeseech.location_city_reference c
      WHERE (c.version,c.geoname_id)=(observation.version,observation.city_id);
    market:=coalesce(market,observation.region_code);
    SELECT coalesce(observation.precise_point,observation.approximate_cell_point,observation.coarse_point,c.center)::extensions.geometry INTO point
      FROM (SELECT 1) seed LEFT JOIN ibeseech.location_city_reference c
      ON (c.version,c.geoname_id)=(observation.version,observation.city_id);
    IF point IS NULL THEN RETURN '{"outcome":"unavailable"}'; END IF;
    -- Persist only the representative approximate cell, including when the
    -- qualifying Current observation was precise.
    home_anchor:=extensions.st_setsrid(extensions.st_makepoint(
      (floor(extensions.st_x(point)/0.02)+0.5)*0.02,
      (floor(extensions.st_y(point)/0.02)+0.5)*0.02),4326)::extensions.geography;
    UPDATE ibeseech.member_location_state s SET home_version=observation.version,home_city_id=observation.city_id,
      home_market=market,home_point=home_anchor,home_uncertainty_metres=greatest(3200,observation.accuracy_metres),
      home_confirmed_at=statement_timestamp(),home_evidence_revision=state.current_revision,home_deferred=false,
      choice_revision=s.choice_revision+1,trip_open=false,trip_choice=NULL,trip_detection_epoch=NULL,
      trip_revision=s.trip_revision+1 WHERE s.profile_id=profile;
    PERFORM ibeseech.authorization_append_audit(env,NULL,profile,NULL,'location.'||action,'allowed',
      jsonb_build_object('revision',state.choice_revision),jsonb_build_object('revision',state.choice_revision+1));
  ELSIF action='deferHome' THEN
    IF state.home_point IS NOT NULL THEN RETURN '{"outcome":"conflict"}'; END IF;
    UPDATE ibeseech.member_location_state s SET home_deferred=true,choice_revision=s.choice_revision+1
      WHERE s.profile_id=profile AND NOT s.home_deferred;
  ELSIF action='clearHome' THEN
    UPDATE ibeseech.member_location_state s SET home_version=NULL,home_city_id=NULL,home_market=NULL,
      home_point=NULL,home_uncertainty_metres=NULL,home_confirmed_at=NULL,home_evidence_revision=NULL,home_deferred=false,
      choice_revision=s.choice_revision+1,trip_open=false,trip_choice=NULL,trip_detection_epoch=NULL,
      trip_revision=s.trip_revision+1 WHERE s.profile_id=profile AND (s.home_point IS NOT NULL OR s.home_deferred);
    IF FOUND THEN
      PERFORM ibeseech.authorization_append_audit(env,NULL,profile,NULL,'location.clearHome','allowed',
        jsonb_build_object('revision',state.choice_revision),jsonb_build_object('revision',state.choice_revision+1));
    END IF;
  ELSIF action='setMode' THEN
    IF mode IS NULL OR mode NOT IN ('current','home','ask') THEN RETURN '{"outcome":"invalid"}'; END IF;
    UPDATE ibeseech.member_location_state s SET dating_mode=mode,choice_revision=s.choice_revision+1
      WHERE s.profile_id=profile AND s.dating_mode IS DISTINCT FROM mode;
  ELSIF action='chooseTrip' THEN
    SELECT * INTO cfg FROM ibeseech.location_policy(env);
    IF NOT state.trip_open OR state.trip_detection_epoch IS DISTINCT FROM cfg.travel_epoch
      OR NOT (cfg.settings->>'travelDetection')::boolean OR state.home_version IS DISTINCT FROM catalog
      OR (mode='home' AND NOT ibeseech.discovery_market_active(env,state.home_market))
      OR ibeseech.location_evidence_view(profile,catalog,env,statement_timestamp())->>'state'<>'fresh'
      THEN RETURN '{"outcome":"conflict"}'; END IF;
    IF mode IS NULL OR mode NOT IN ('current','home') THEN RETURN '{"outcome":"invalid"}'; END IF;
    UPDATE ibeseech.member_location_state s SET trip_choice=mode,trip_revision=s.trip_revision+1
      WHERE s.profile_id=profile AND s.trip_choice IS DISTINCT FROM mode;
  ELSIF action='setRemoteSlot' THEN
    IF jsonb_typeof(payload->'slot') IS DISTINCT FROM 'number' OR
      coalesce(payload->>'slot','') !~ '^([1-9]|10)$' THEN RETURN '{"outcome":"invalid"}'; END IF;
    wanted_slot:=(payload->>'slot')::integer;
    SELECT * INTO paid FROM ibeseech.location_paid_origin(profile,env,wanted_slot);
    IF paid.version IS NULL OR ibeseech.location_evidence_view(profile,catalog,env,statement_timestamp())->>'state'='unavailable'
      THEN RETURN '{"outcome":"unavailable"}'; END IF;
    UPDATE ibeseech.member_location_state s SET remote_slot=wanted_slot,remote_version=paid.version,
      remote_city_id=paid.city_id,choice_revision=s.choice_revision+1
      WHERE s.profile_id=profile AND (s.remote_slot,s.remote_version,s.remote_city_id)
        IS DISTINCT FROM (wanted_slot,paid.version,paid.city_id);
  ELSIF action='clearRemoteSlot' THEN
    UPDATE ibeseech.member_location_state s SET remote_slot=NULL,remote_version=NULL,remote_city_id=NULL,
      choice_revision=s.choice_revision+1 WHERE s.profile_id=profile AND s.remote_slot IS NOT NULL;
  ELSE RETURN '{"outcome":"invalid"}'; END IF;

  INSERT INTO ibeseech.location_choice_operations AS o VALUES
    (profile,session,op,digest,statement_timestamp()+interval '90 seconds')
  ON CONFLICT (profile_id,session_id,operation_id) DO UPDATE SET digest=excluded.digest,expires_at=excluded.expires_at;
  RETURN '{"outcome":"ok"}';
END
$$;

CREATE FUNCTION ibeseech.member_location_command(
  owner_id uuid, session_id uuid, verified_digest text, env text, expected_catalog text, op uuid, action text, payload jsonb
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  base jsonb;
  profile uuid;
  catalog text;
  result jsonb:='{"outcome":"ok"}';
BEGIN
  IF action IS NULL OR env IS NULL OR env NOT IN ('local','development') OR
    jsonb_typeof(payload) IS DISTINCT FROM 'object' OR octet_length(payload::text)>1024
    OR (action NOT IN ('state','export') AND op IS NULL) THEN RETURN '{"outcome":"invalid"}'; END IF;
  base:=ibeseech.dating_preference_draft(owner_id,session_id,verified_digest,env,1,NULL,NULL,NULL,NULL);
  IF base->>'outcome'<>'ok' THEN RETURN base; END IF;
  SELECT p.id INTO profile FROM ibeseech.member_profiles p WHERE p.account_id=owner_id;
  IF profile IS NULL THEN RETURN '{"outcome":"unavailable"}'; END IF;
  SELECT c.version INTO catalog FROM ibeseech.location_catalog c WHERE c.active AND c.version=expected_catalog;
  IF action IN ('challenge','submit','cancel','clear') THEN
    IF action='clear' AND coalesce(payload->>'reason','') NOT IN ('permission','member_clear') THEN
      RETURN '{"outcome":"invalid"}'; END IF;
    result:=ibeseech.location_acquisition(profile,session_id,env,catalog,op,action,payload,2::smallint);
  ELSIF action NOT IN ('state','export') THEN
    result:=ibeseech.location_choice(profile,session_id,env,catalog,op,action,payload);
  END IF;
  IF action='export' THEN
    RETURN result || jsonb_build_object('location',(ibeseech.location_snapshot(profile,catalog,env,base)
      -ARRAY['policy','remoteSlots','revisions']) || jsonb_build_object('selectedLocations',coalesce((
        SELECT jsonb_agg(jsonb_build_object('slot',s.slot,'area',c.label,'regionCode',c.market_code) ORDER BY s.slot)
        FROM ibeseech.discovery_selected_locations s JOIN ibeseech.location_city_reference c
          ON (c.version,c.geoname_id)=(s.version,s.city_id) WHERE s.profile_id=profile),'[]'::jsonb)));
  END IF;
  RETURN result || jsonb_build_object('location',ibeseech.location_snapshot(profile,catalog,env,base));
END
$$;

CREATE OR REPLACE FUNCTION ibeseech.dating_preferences_with_location(
  owner_id uuid, session_id uuid, verified_digest text, environment_name text,
  required_version integer, op uuid, expected_revision integer, field_key text, supplied_value jsonb, expected_catalog text
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  base jsonb;
  profile uuid;
  catalog text;
  proof jsonb:='{"outcome":"ok"}';
  evidence jsonb;
  device_city jsonb;
  device_action text;
  usable boolean;
BEGIN
  IF environment_name='local' AND expected_catalog IS NULL THEN
    RETURN ibeseech.dating_preference_draft(owner_id,session_id,verified_digest,environment_name,
      required_version,op,expected_revision,field_key,supplied_value);
  END IF;
  device_action:=CASE field_key WHEN 'deviceChallenge' THEN 'challenge'
    WHEN 'deviceFix' THEN 'submit' WHEN 'clearDevice' THEN 'clear' END;
  IF device_action IS NULL THEN
    base:=ibeseech.dating_preference_draft(owner_id,session_id,verified_digest,environment_name,
      required_version,op,expected_revision,field_key,supplied_value);
  ELSE
    base:=ibeseech.dating_preference_draft(owner_id,session_id,verified_digest,environment_name,
      required_version,NULL,NULL,NULL,NULL);
  END IF;
  IF base->>'outcome'<>'ok' THEN RETURN base; END IF;
  SELECT p.id INTO profile FROM ibeseech.member_profiles p WHERE p.account_id=owner_id;
  SELECT c.version INTO catalog FROM ibeseech.location_catalog c WHERE c.active AND c.version=expected_catalog;
  IF device_action IS NOT NULL THEN
    IF profile IS NULL OR op IS NULL OR expected_revision IS DISTINCT FROM (base->>'revision')::integer
      THEN RETURN '{"outcome":"conflict"}'; END IF;
    IF device_action='challenge' AND coalesce(supplied_value NOT IN ('"automatic"'::jsonb,'"explicit"'::jsonb),true)
      OR device_action='submit' AND jsonb_typeof(supplied_value) IS DISTINCT FROM 'object'
      THEN RETURN '{"outcome":"invalid"}'; END IF;
    proof:=ibeseech.location_acquisition(profile,session_id,environment_name,catalog,op,device_action,supplied_value,1::smallint);
    IF proof->>'outcome' NOT IN ('ok','rate_limited') THEN
      RETURN CASE WHEN proof->>'outcome' IN ('unavailable','challenge_expired')
        THEN '{"outcome":"invalid"}'::jsonb ELSE proof END;
    END IF;
  END IF;
  evidence:=ibeseech.location_evidence_view(profile,catalog,environment_name,statement_timestamp());
  usable:=evidence->>'state'<>'unavailable';
  IF usable THEN
    device_city:=evidence-ARRAY['state','ageSeconds'];
    IF device_city->>'code' NOT LIKE 'region:%' THEN
      device_city:=device_city || '{"regionCode":null}'::jsonb;
    END IF;
    IF evidence->>'state'<>'fresh' THEN
      device_city:=device_city || '{"code":"saved-device","label":"Refresh to update","regionCode":null}'::jsonb;
    END IF;
  END IF;
  RETURN base || jsonb_build_object('syntheticLocation',false,'realLocation',catalog IS NOT NULL,
    'preciseLocation',catalog IS NOT NULL,'location',device_city,'deviceCity',device_city,
    'challenge',proof->'challenge','automaticRefreshAfter',NULL,'usableDatingLocation',usable);
END
$$;

CREATE OR REPLACE FUNCTION ibeseech.cleanup_device_dating_location() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  DELETE FROM ibeseech.device_dating_location WHERE profile_id IN (
    SELECT profile_id FROM ibeseech.device_dating_location WHERE expires_at<=statement_timestamp()
    ORDER BY expires_at LIMIT 100 FOR UPDATE SKIP LOCKED);
  DELETE FROM ibeseech.device_location_challenge WHERE profile_id IN (
    SELECT profile_id FROM ibeseech.device_location_challenge
    WHERE issued_at<=statement_timestamp()-interval '90 seconds'
    ORDER BY issued_at LIMIT 100 FOR UPDATE SKIP LOCKED);
  DELETE FROM ibeseech.location_challenges WHERE token IN (
    SELECT token FROM ibeseech.location_challenges WHERE issued_at<=statement_timestamp()-interval '180 seconds'
    ORDER BY issued_at LIMIT 100 FOR UPDATE SKIP LOCKED);
  DELETE FROM ibeseech.location_request_budget WHERE ctid IN (
    SELECT ctid FROM ibeseech.location_request_budget WHERE charged_at<=statement_timestamp()-interval '60 seconds'
    ORDER BY charged_at LIMIT 200 FOR UPDATE SKIP LOCKED);
  DELETE FROM ibeseech.location_choice_operations WHERE ctid IN (
    SELECT ctid FROM ibeseech.location_choice_operations WHERE expires_at<=statement_timestamp()
    ORDER BY expires_at LIMIT 100 FOR UPDATE SKIP LOCKED);
END
$$;

-- The protected deletion workflow can remove the entire location footprint
-- before removal of the member profile. The runtime has no arbitrary purge grant.
CREATE FUNCTION ibeseech.purge_member_location(owner_id uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
DECLARE profile uuid;
BEGIN
  PERFORM ibeseech.lock_session_account(owner_id);
  SELECT p.id INTO profile FROM ibeseech.member_profiles p WHERE p.account_id=owner_id;
  DELETE FROM ibeseech.discovery_selected_locations s WHERE s.profile_id=profile;
  DELETE FROM ibeseech.discovery_location_writes w WHERE w.profile_id=profile;
  DELETE FROM ibeseech.discovery_location_change_budget b WHERE b.account_id=owner_id;
  DELETE FROM ibeseech.discovery_distance_disclosures b WHERE b.viewer_id=owner_id OR b.subject_id=owner_id;
  DELETE FROM ibeseech.discovery_page_snapshots b WHERE b.viewer_id=owner_id;
  DELETE FROM ibeseech.device_location_challenge l WHERE l.profile_id=profile;
  DELETE FROM ibeseech.device_dating_location l WHERE l.profile_id=profile;
  DELETE FROM ibeseech.location_challenges c WHERE c.profile_id=profile;
  DELETE FROM ibeseech.location_request_budget b WHERE b.profile_id=profile;
  DELETE FROM ibeseech.location_choice_operations o WHERE o.profile_id=profile;
  DELETE FROM ibeseech.member_location_state s WHERE s.profile_id=profile;
END
$$;

CREATE FUNCTION ibeseech.purge_deleted_profile_location() RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  PERFORM ibeseech.purge_member_location(OLD.account_id);
  RETURN OLD;
END
$$;

CREATE TRIGGER member_profile_location_deletion
  BEFORE DELETE ON ibeseech.member_profiles
  FOR EACH ROW EXECUTE FUNCTION ibeseech.purge_deleted_profile_location();

REVOKE ALL ON FUNCTION ibeseech.purge_deleted_profile_location()
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;

CREATE FUNCTION ibeseech.location_policy_valid(cfg jsonb)
RETURNS boolean LANGUAGE plpgsql STABLE SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  footprint extensions.geometry;
  footprint_span double precision;
BEGIN
  IF jsonb_typeof(cfg) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(cfg))<>7 OR
    NOT (cfg ?& ARRAY['foregroundMinutes','travelMiles','coldLaunch','travelDetection',
      'recoverableRetry','defaultMode','backgroundTracking']) OR
    cfg->'backgroundTracking' IS DISTINCT FROM 'false'::jsonb OR
    jsonb_typeof(cfg->'coldLaunch') IS DISTINCT FROM 'boolean' OR
    jsonb_typeof(cfg->'travelDetection') IS DISTINCT FROM 'boolean' OR
    jsonb_typeof(cfg->'recoverableRetry') IS DISTINCT FROM 'boolean' OR
    coalesce(cfg->>'defaultMode','') NOT IN ('ask','current','home') OR
    jsonb_typeof(cfg->'foregroundMinutes') IS DISTINCT FROM 'number' OR
    jsonb_typeof(cfg->'travelMiles') IS DISTINCT FROM 'number' OR
    coalesce(cfg->>'foregroundMinutes','') !~ '^[0-9]{1,2}$' OR
    coalesce(cfg->>'travelMiles','') !~ '^[0-9]{1,5}$'
    THEN RETURN false; END IF;
  IF (cfg->>'foregroundMinutes')::integer NOT BETWEEN 5 AND 60
    OR (cfg->>'travelMiles')::integer<10 THEN RETURN false; END IF;
  -- Validate that at least one supported pair of catalog points can reach
  -- the proposed threshold. Compare hull vertices rather than every city.
  SELECT extensions.st_convexhull(extensions.st_collect(c.center::extensions.geometry))
  INTO footprint FROM ibeseech.location_city_reference c
  JOIN ibeseech.location_catalog cat ON cat.version=c.version AND cat.active;
  IF footprint IS NULL THEN RETURN false; END IF;
  SELECT max(extensions.st_distance(a.geom::extensions.geography,b.geom::extensions.geography))
  INTO footprint_span
  FROM extensions.st_dumppoints(footprint) a CROSS JOIN extensions.st_dumppoints(footprint) b;
  RETURN coalesce((cfg->>'travelMiles')::integer*1609.344<=footprint_span,false);
END
$$;

CREATE FUNCTION ibeseech.staff_location_configuration(
  env text, session_digest text, operation text, input jsonb
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  active_session ibeseech.staff_sessions;
  actor ibeseech.authorization_staff;
  draft ibeseech.location_policy_drafts;
  active record;
  proposed jsonb;
  source_rev integer;
  reason text;
  next_version integer;
  denied constant jsonb:='{"ok":false}';
BEGIN
  IF env NOT IN ('local','development') OR jsonb_typeof(input) IS DISTINCT FROM 'object'
    OR octet_length(input::text)>4096 THEN RETURN denied; END IF;
  PERFORM ibeseech.authorization_lock(env);
  active_session:=ibeseech.staff_live_session(env,session_digest);
  actor:=ibeseech.authorization_actor(env,active_session.context_id);
  IF actor.id IS NULL OR NOT ibeseech.admin_has(actor,'discovery.configuration.view','global',NULL)
    THEN RETURN denied; END IF;
  SELECT * INTO active FROM ibeseech.location_policy(env);
  SELECT * INTO draft FROM ibeseech.location_policy_drafts d WHERE d.environment=env;
  IF operation='location.state' THEN
    RETURN jsonb_build_object('ok',true,'revision',active.revision,'settings',active.settings,'draft',to_jsonb(draft),
      'canEdit',ibeseech.admin_has(actor,'discovery.configuration.edit','global',NULL),
      'canPublish',ibeseech.admin_has(actor,'discovery.configuration.publish','global',NULL));
  ELSIF operation='location.history' THEN
    RETURN jsonb_build_object('ok',true,'versions',coalesce((SELECT jsonb_agg(to_jsonb(v) ORDER BY v.revision DESC)
      FROM (SELECT revision,recorded_at,action,source_revision FROM ibeseech.location_policy_versions
        WHERE environment=env AND revision<coalesce((input->>'before')::integer,2147483647)
        ORDER BY revision DESC LIMIT 50) v),'[]'::jsonb));
  END IF;
  IF input ? 'restore' THEN
    source_rev:=(input->>'restore')::integer;
    SELECT v.settings INTO proposed FROM ibeseech.location_policy_versions v
      WHERE v.environment=env AND v.revision=source_rev;
  ELSE
    proposed:=coalesce(input->'settings',draft.settings);
  END IF;
  IF operation='location.preview' THEN
    RETURN jsonb_build_object('ok',true,'revision',active.revision,'valid',ibeseech.location_policy_valid(proposed),
      'settings',proposed);
  END IF;
  IF input->'baseRevision' IS DISTINCT FROM to_jsonb(active.revision) THEN
    RETURN '{"ok":false,"error":"conflict"}'; END IF;
  IF operation IN ('location.save','location.publish') AND
    coalesce(input->'draftVersion','null'::jsonb) IS DISTINCT FROM coalesce(to_jsonb(draft.version),'null'::jsonb)
    THEN RETURN '{"ok":false,"error":"conflict"}'; END IF;
  IF operation='location.save' THEN
    IF NOT ibeseech.admin_has(actor,'discovery.configuration.edit','global',NULL)
      OR input->'settings' IS NULL OR NOT ibeseech.location_policy_valid(input->'settings') THEN RETURN denied; END IF;
    INSERT INTO ibeseech.location_policy_drafts AS d VALUES(env,active.revision,1,actor.id,input->'settings')
      ON CONFLICT (environment) DO UPDATE SET base_revision=excluded.base_revision,
        version=d.version+1,edited_by=excluded.edited_by,settings=excluded.settings
      RETURNING version INTO next_version;
    RETURN jsonb_build_object('ok',true,'revision',active.revision,'draftVersion',next_version);
  END IF;
  IF operation NOT IN ('location.publish','location.rollback')
    OR NOT ibeseech.admin_has(actor,'discovery.configuration.publish','global',NULL) THEN RETURN denied; END IF;
  IF NOT coalesce(ibeseech.authorization_recent(env,active_session.context_id),false)
    THEN RETURN '{"ok":false,"error":"recent_mfa_required"}'; END IF;
  reason:=btrim(input->>'reason');
  IF reason IS NULL OR char_length(reason) NOT BETWEEN 1 AND 200 OR reason ~ '[[:cntrl:]]' THEN RETURN denied; END IF;
  IF operation='location.publish' THEN
    IF draft.base_revision IS DISTINCT FROM active.revision THEN RETURN '{"ok":false,"error":"conflict"}'; END IF;
    proposed:=draft.settings;
    source_rev:=NULL;
  ELSIF source_rev IS NULL OR source_rev=active.revision THEN RETURN denied;
  END IF;
  IF NOT ibeseech.location_policy_valid(proposed) THEN RETURN denied; END IF;
  INSERT INTO ibeseech.location_policy_versions(environment,revision,settings,actor_id,action,source_revision)
  VALUES(env,active.revision+1,proposed,actor.id,split_part(operation,'.',2),source_rev);
  DELETE FROM ibeseech.location_policy_drafts d WHERE d.environment=env;
  PERFORM ibeseech.authorization_append_audit(env,actor.id,gen_random_uuid(),active_session.context_id,
    operation,'allowed',jsonb_build_object('revision',active.revision),
    jsonb_build_object('revision',active.revision+1,'restoredFrom',source_rev,'reason',reason));
  RETURN jsonb_build_object('ok',true,'revision',active.revision+1);
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
  RETURN denied;
END
$$;

ALTER FUNCTION ibeseech.staff_discovery_configuration_api(text,text,text,jsonb)
  RENAME TO staff_discovery_configuration_core;
CREATE FUNCTION ibeseech.staff_discovery_configuration_api(env text, session_digest text, operation text, input jsonb)
RETURNS jsonb LANGUAGE sql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE WHEN operation IN ('location.state','location.history','location.preview','location.save','location.publish','location.rollback')
    THEN ibeseech.staff_location_configuration(env,session_digest,operation,input)
    ELSE ibeseech.staff_discovery_configuration_core(env,session_digest,operation,input) END
$$;

REVOKE ALL ON FUNCTION ibeseech.location_policy_default(),ibeseech.location_policy(text),
  ibeseech.location_is_fresh(smallint,timestamptz,timestamptz,integer,timestamptz),
  ibeseech.location_trip_transition(boolean,double precision,double precision,integer),
  ibeseech.location_paid_origin(uuid,text,integer),ibeseech.location_origin(uuid,text,integer),
  ibeseech.location_charge(uuid,uuid,text,timestamptz),ibeseech.location_evidence_view(uuid,text,text,timestamptz),
  ibeseech.location_accept_observation(uuid,uuid,text,text,jsonb,timestamptz,timestamptz,smallint,double precision),
  ibeseech.location_acquisition(uuid,uuid,text,text,uuid,text,jsonb,smallint),
  ibeseech.location_snapshot(uuid,text,text,jsonb),ibeseech.location_choice(uuid,uuid,text,text,uuid,text,jsonb),
  ibeseech.location_policy_valid(jsonb),ibeseech.staff_location_configuration(text,text,text,jsonb),
  ibeseech.staff_discovery_configuration_api(text,text,text,jsonb),ibeseech.purge_member_location(uuid)
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;
REVOKE ALL ON FUNCTION ibeseech.member_location_command(uuid,uuid,text,text,text,uuid,text,jsonb)
  FROM PUBLIC,ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.member_location_command(uuid,uuid,text,text,text,uuid,text,jsonb)
  TO ibeseech_runtime;

CREATE FUNCTION ibeseech.location_review_context(profile uuid, env text, catalog text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT jsonb_build_array(
    ibeseech.location_evidence_view(profile,catalog,env,statement_timestamp())->>'code',
    (SELECT jsonb_build_array(kind,label,market) FROM ibeseech.location_origin(profile,env,NULL)),
    (SELECT jsonb_build_array(choice_revision,trip_revision) FROM ibeseech.member_location_state WHERE profile_id=profile))
$$;

REVOKE ALL ON FUNCTION ibeseech.location_review_context(uuid,text,text)
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;

CREATE OR REPLACE FUNCTION ibeseech.profile_completion_full(
  owner_id uuid, session_id uuid, verified_digest text, environment_name text,
  expected_catalog text, reviewed_token text
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  base jsonb;
  location_state jsonb;
  profile uuid;
  completed_at timestamptz;
  photo_ids jsonb;
  policy jsonb;
  minimum_photos integer;
  minimum_videos integer;
  video_ids jsonb;
  missing text[];
  birthday date;
  today date := (statement_timestamp() AT TIME ZONE 'UTC')::date;
  review_token text;
  ready boolean;
  location_ready boolean;
BEGIN
  -- The shared owner path holds the transaction-scoped account lock and checks
  -- active session custody, current legal receipts and restrictions.
  base := ibeseech.onboarding_draft(owner_id,session_id,verified_digest,environment_name,1,NULL,NULL,NULL);
  IF base->>'outcome'<>'ok' THEN RETURN base; END IF;
  policy := ibeseech.onboarding_configuration((base->>'configurationRevision')::integer)->'media';
  minimum_photos := (policy->>'minPhotos')::integer;
  minimum_videos := (policy->>'minVideos')::integer;
  IF reviewed_token IS NOT NULL AND reviewed_token !~ '^[0-9a-f]{64}$' THEN
    RETURN '{"outcome":"invalid"}';
  END IF;

  SELECT a.onboarding_completed_at,p.id INTO completed_at,profile
  FROM ibeseech.accounts a LEFT JOIN ibeseech.member_profiles p ON p.account_id=a.id WHERE a.id=owner_id;
  SELECT coalesce(jsonb_agg(m.id ORDER BY m.position,m.id),'[]'::jsonb) INTO photo_ids
  FROM ibeseech.profile_media m WHERE m.profile_id=profile AND m.kind='photo' AND m.state='review';
  SELECT coalesce(jsonb_agg(m.id ORDER BY m.position,m.id),'[]'::jsonb) INTO video_ids
  FROM ibeseech.profile_media m WHERE m.profile_id=profile AND m.kind='video' AND m.state='review';
  SELECT array_agg(f->>'key' ORDER BY ordinal) INTO missing
  FROM jsonb_array_elements(base->'fields') WITH ORDINALITY AS fields(f,ordinal)
  WHERE (f->>'required')::boolean AND (f->>'key'<>'school' OR
    coalesce(base->'answers'->>'educationLevel'=ANY(ibeseech.onboarding_school_levels()),false)) AND (
    jsonb_typeof(base->'answers'->(f->>'key')) IS DISTINCT FROM 'string' OR
    base->'answers'->>(f->>'key') !~ '[^[:space:]]' OR
    char_length(base->'answers'->>(f->>'key'))>(f->>'max')::integer
  );
  missing := coalesce(missing,ARRAY[]::text[]);
  IF NOT ('birthDate'=ANY(missing)) THEN
    BEGIN
      IF base->'answers'->>'birthDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
        birthday := (base->'answers'->>'birthDate')::date;
      END IF;
    EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN
      birthday := NULL;
    END;
    IF birthday IS NULL OR birthday>today OR extract(year FROM today)-extract(year FROM birthday)
      - (to_char(today,'MM-DD') < to_char(birthday,'MM-DD'))::integer < 18 THEN
      missing := array_append(missing,'birthDate');
    END IF;
  END IF;

  location_state := ibeseech.dating_preferences_with_location(
    owner_id,session_id,verified_digest,environment_name,1,NULL,NULL,NULL,NULL,expected_catalog);
  IF location_state->>'outcome'<>'ok' THEN RETURN location_state; END IF;
  location_ready := coalesce((location_state->>'realLocation')::boolean,false)
    AND jsonb_typeof(location_state->'deviceCity')='object'
    AND coalesce((location_state->>'usableDatingLocation')::boolean,false);
  ready := cardinality(missing)=0 AND location_ready AND jsonb_array_length(photo_ids)>=minimum_photos
    AND jsonb_array_length(video_ids)>=minimum_videos;
  review_token := encode(sha256(convert_to(jsonb_build_array(
    owner_id,base->'revision',location_state->'revision',ibeseech.location_review_context(profile,environment_name,expected_catalog),
    base->'configurationRevision',photo_ids,minimum_photos,video_ids,minimum_videos,missing
  )::text,'UTF8')),'hex');

  IF reviewed_token IS NOT NULL AND completed_at IS NULL THEN
    IF NOT ready OR reviewed_token IS DISTINCT FROM review_token THEN
      RETURN '{"outcome":"conflict"}';
    END IF;
    UPDATE ibeseech.accounts SET onboarding_completed_at=statement_timestamp()
    WHERE id=owner_id AND onboarding_completed_at IS NULL
    RETURNING onboarding_completed_at INTO completed_at;
  END IF;
  RETURN base || jsonb_build_object(
    'missingRequired',to_jsonb(missing),'photoCount',jsonb_array_length(photo_ids),'minPhotos',minimum_photos,
    'videoCount',jsonb_array_length(video_ids),'minVideos',minimum_videos,
    'datingCity',location_state->'deviceCity'->>'label',
    'datingCityNeedsRefresh',location_state->'deviceCity'->>'code'='saved-device',
    'datingRegionCode',location_state->'deviceCity'->>'regionCode','locationReady',location_ready,'ready',ready,
    'completed',completed_at IS NOT NULL AND completed_at<=statement_timestamp(),'reviewToken',review_token,
    'locationManagement',ibeseech.location_snapshot(profile,expected_catalog,environment_name,location_state)
  );
END
$$;

CREATE OR REPLACE FUNCTION ibeseech.discovery_delivery(
  viewer_id uuid, session_id uuid, verified_digest text, request_environment text,
  filters jsonb, selected_slot integer, detail_id uuid, page_size integer, snapshot_id uuid, after_key bigint,
  expected_policy_revision integer, charge_query boolean
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  policy jsonb := ibeseech.discovery_effective_policy(ibeseech.discovery_policy_current());
  policy_revision integer := ibeseech.discovery_policy_current();
  tier text;
  window_seconds integer;
  max_requests integer;
  window_time timestamptz;
  viewer_profile uuid;
  viewer_answers jsonb;
  viewer_shown text[];
  item record;
  items jsonb := '[]'::jsonb;
  delivered integer := 0;
  more boolean := false;
  band integer;
  photo_ids jsonb;
  traversal uuid := snapshot_id;
  query_scope jsonb;
  origin jsonb;
  last_key bigint;
  viewer_state jsonb;
  viewer_level integer;
  viewer_test_assurance boolean;
  viewer_results_identity_only boolean;
BEGIN
  IF request_environment IS NULL OR request_environment NOT IN ('local','development') OR filters IS NULL
    OR charge_query IS NULL OR (NOT charge_query AND detail_id IS NULL)
    OR selected_slot IS NOT NULL AND selected_slot NOT BETWEEN 1 AND 10
    OR page_size NOT BETWEEN 1 AND 20
    OR (snapshot_id IS NULL) <> (after_key IS NULL)
    OR after_key < 1 OR (detail_id IS NOT NULL AND snapshot_id IS NOT NULL)
    THEN RETURN '{"outcome":"invalid"}'; END IF;
  IF expected_policy_revision IS NOT NULL AND expected_policy_revision<>policy_revision
    THEN RETURN '{"outcome":"conflict"}'; END IF;
  IF policy->>'status' IS DISTINCT FROM 'enabled'
    THEN RETURN '{"outcome":"unavailable"}'; END IF;
  PERFORM ibeseech.lock_session_account(viewer_id);
  IF NOT EXISTS (
    SELECT FROM ibeseech.account_sessions s
    JOIN ibeseech.provider_identities i ON i.id=s.identity_id AND i.account_id=s.account_id
    CROSS JOIN LATERAL ibeseech.password_account_routing(request_environment,i.issuer,i.subject) r
    WHERE s.id=session_id AND s.account_id=viewer_id AND r.account_id=viewer_id
      AND r.routing IN ('dashboard_ready','member_eligible') AND s.environment=request_environment
      AND s.state='ACTIVE' AND s.access_digest=verified_digest
      AND least(s.expires_at,s.idle_deadline,s.absolute_deadline)>statement_timestamp()
      AND (s.refresh_until IS NULL OR s.refresh_until>statement_timestamp())
  ) OR NOT ibeseech.discovery_member_eligible(viewer_id,request_environment)
    THEN RETURN '{"outcome":"unavailable"}'; END IF;
  viewer_level:=ibeseech.verification_genuine_level(request_environment,viewer_id,statement_timestamp());
  IF viewer_level IS NULL THEN RETURN '{"outcome":"unavailable"}'; END IF;
  -- A current staff attestation opts an otherwise Level 0 member into isolated
  -- verified-cohort testing. Genuine assurance and badge projection stay independent.
  viewer_test_assurance:=viewer_level=0
    AND ibeseech.verification_development_evidence(request_environment,viewer_id);
  tier := ibeseech.discovery_tier(viewer_id,request_environment);
  IF NOT ibeseech.discovery_filters_valid(filters,tier,policy)
    OR page_size>(policy #>> '{paging,maxSize}')::integer
    THEN RETURN '{"outcome":"invalid"}'; END IF;
  IF selected_slot IS NOT NULL THEN
    SELECT jsonb_build_array(x.version,x.city_id) INTO origin
      FROM ibeseech.discovery_selected_locations x
      JOIN ibeseech.member_profiles p ON p.id=x.profile_id
      JOIN ibeseech.location_catalog c ON c.version=x.version AND c.active
      JOIN ibeseech.location_city_reference city ON (city.version,city.geoname_id)=(x.version,x.city_id)
      WHERE p.account_id=viewer_id AND x.slot=selected_slot AND tier<>'free'
        AND x.slot <= (policy #>> ARRAY['location','maxSelected',tier])::integer
        AND ibeseech.discovery_market_active(request_environment,city.market_code);
    IF origin IS NULL THEN
      RETURN CASE WHEN snapshot_id IS NULL THEN '{"outcome":"invalid"}' ELSE '{"outcome":"conflict"}' END;
    END IF;
  END IF;
  IF charge_query THEN
    window_seconds := (policy #>> '{queryBudget,windowSeconds}')::integer;
    max_requests := (policy #>> '{queryBudget,maxRequests}')::integer;
    IF window_seconds NOT BETWEEN 30 AND 3600 OR max_requests NOT BETWEEN 1 AND 1000
      THEN RETURN '{"outcome":"unavailable"}'; END IF;
    window_time := to_timestamp(floor(extract(epoch FROM statement_timestamp())/window_seconds)*window_seconds);
    INSERT INTO ibeseech.discovery_query_budget(account_id,window_start,requests)
      VALUES(viewer_id,window_time,1) ON CONFLICT (account_id,window_start)
      DO UPDATE SET requests=discovery_query_budget.requests+1
      WHERE discovery_query_budget.requests<max_requests;
    IF NOT FOUND THEN RETURN '{"outcome":"rate_limited"}'; END IF;
  END IF;
  -- Preserve the existing session idle bookkeeping. Presence never uses this value.
  IF detail_id IS NULL AND snapshot_id IS NULL THEN
    UPDATE ibeseech.account_sessions s SET last_seen_at=statement_timestamp(),
      idle_deadline=statement_timestamp()+interval '720 hours'
    WHERE s.id=session_id AND s.account_id=viewer_id
      AND s.last_seen_at < date_trunc('day',statement_timestamp(),'UTC');
  END IF;
  SELECT p.id,ibeseech.discovery_profile_answers(d.answers,
      ibeseech.onboarding_configuration_fields(ibeseech.onboarding_configuration_effective(viewer_id))),coalesce(v.shown,ibeseech.discovery_default_shown())
    INTO viewer_profile,viewer_answers,viewer_shown
    FROM ibeseech.member_profiles p JOIN ibeseech.onboarding_drafts d ON d.profile_id=p.id
    LEFT JOIN ibeseech.member_profile_privacy v ON v.profile_id=p.id
    WHERE p.account_id=viewer_id;

  SELECT coalesce(v.results_identity_only,false) INTO viewer_results_identity_only
    FROM ibeseech.member_profiles p LEFT JOIN ibeseech.member_profile_privacy v ON v.profile_id=p.id
    WHERE p.id=viewer_profile;
  IF NOT EXISTS (SELECT FROM ibeseech.location_origin(viewer_profile,request_environment,selected_slot))
    THEN RETURN CASE WHEN snapshot_id IS NULL THEN '{"outcome":"unavailable"}'::jsonb
      ELSE '{"outcome":"conflict"}'::jsonb END; END IF;
  IF detail_id IS NULL THEN
    SELECT jsonb_build_array(pref.revision,geo.scope,v.revision,d.revision)
      INTO viewer_state FROM ibeseech.member_profiles p
      LEFT JOIN ibeseech.dating_preferences pref ON pref.profile_id=p.id
      CROSS JOIN LATERAL ibeseech.location_origin(p.id,request_environment,selected_slot) geo
      JOIN ibeseech.onboarding_drafts d ON d.profile_id=p.id
      LEFT JOIN ibeseech.member_profile_privacy v ON v.profile_id=p.id
      WHERE p.id=viewer_profile;
    query_scope := jsonb_build_array(request_environment,policy_revision,
      ibeseech.onboarding_configuration_current(),tier,origin,filters,page_size,viewer_state,viewer_level,viewer_test_assurance,viewer_results_identity_only);
    DELETE FROM ibeseech.discovery_page_snapshots WHERE expires_at<=statement_timestamp();
    IF traversal IS NULL THEN
      traversal := gen_random_uuid();
      INSERT INTO ibeseech.discovery_page_snapshots VALUES
        (traversal,viewer_id,session_id,query_scope,statement_timestamp()+interval '5 minutes');
    ELSIF NOT EXISTS (SELECT FROM ibeseech.discovery_page_snapshots p
      WHERE p.id=traversal AND p.viewer_id=discovery_delivery.viewer_id
        AND p.session_id=discovery_delivery.session_id AND p.scope=query_scope)
    THEN RETURN '{"outcome":"conflict"}'; END IF;
  END IF;

  FOR item IN
    WITH eligible AS MATERIALIZED (
      SELECT a.id AS member_id,p.id AS profile_id,
        ibeseech.discovery_profile_answers(d.answers,
          ibeseech.onboarding_configuration_fields(ibeseech.onboarding_configuration_effective(a.id))) AS answers,
        coalesce(v.shown,ibeseech.discovery_default_shown()) AS shown,
        geo.distance_metres,geo.remote_origin,
        ibeseech.discovery_age(d.answers->>'birthDate') AS age_years,
        (SELECT count(*)::integer FROM ibeseech.profile_media m
          WHERE m.profile_id=p.id AND m.kind='photo' AND m.state='review') AS photo_count,
        assurance.level>=1 AS photo_verified,
        assurance.level=2 AS identity_verified,
        CASE WHEN coalesce(v.shown @> ARRAY['online'],false) AND presence.online THEN 'online'
          WHEN coalesce(v.shown @> ARRAY['recentlyActive'],false) AND NOT presence.online AND presence.recent
            THEN 'recently_active' END AS activity_status
      FROM ibeseech.accounts a
      JOIN ibeseech.member_profiles p ON p.account_id=a.id
      JOIN ibeseech.onboarding_drafts d ON d.profile_id=p.id
      LEFT JOIN ibeseech.member_profile_privacy v ON v.profile_id=p.id
      LEFT JOIN ibeseech.dating_preferences pref ON pref.profile_id=p.id
      LEFT JOIN ibeseech.dating_preferences viewer_pref ON viewer_pref.profile_id=viewer_profile
      CROSS JOIN LATERAL (SELECT ibeseech.verification_genuine_level(request_environment,a.id,statement_timestamp()) AS level) assurance
      CROSS JOIN LATERAL (SELECT assurance.level=0
        AND ibeseech.verification_development_evidence(request_environment,a.id) AS active) test_assurance
      CROSS JOIN LATERAL ibeseech.discovery_proximity(viewer_profile,p.id,request_environment,selected_slot) geo
      CROSS JOIN LATERAL ibeseech.member_presence_state(a.id,request_environment,
        (policy #>> '{presence,onlineTimeoutSeconds}')::integer,
        (policy #>> '{presence,recentlyActiveSeconds}')::integer) presence
      WHERE a.id<>viewer_id AND (detail_id IS NULL OR a.id=detail_id)
        AND ibeseech.discovery_member_eligible(a.id,request_environment)
        AND coalesce(v.mode,'standard')='standard' AND NOT coalesce(v.paused,false)
        AND (NOT viewer_results_identity_only OR assurance.level=2)
        AND viewer_test_assurance=test_assurance.active
        AND ibeseech.discovery_verification_pair(
          CASE WHEN viewer_test_assurance THEN 1 ELSE viewer_level END,
          CASE WHEN test_assurance.active THEN 1 ELSE assurance.level END,
          coalesce(v.verified_only,false))
        AND NOT EXISTS (SELECT FROM ibeseech.discovery_blocks b
          WHERE (b.blocker_id=viewer_id AND b.blocked_id=a.id)
             OR (b.blocker_id=a.id AND b.blocked_id=viewer_id))
        AND geo.within_radius
        AND (NOT geo.remote_origin OR (viewer_shown @> ARRAY['city']
          AND coalesce(v.shown,ibeseech.discovery_default_shown()) @> ARRAY['city']))
        AND (discovery_delivery.snapshot_id IS NULL OR EXISTS (SELECT FROM ibeseech.discovery_page_keys k
          WHERE k.snapshot_id=traversal AND k.subject_id=a.id AND k.key>after_key))
        AND ibeseech.discovery_preference_accepts(viewer_answers->>'datingPreference',d.answers->>'sex')
        AND ibeseech.discovery_preference_accepts(d.answers->>'datingPreference',viewer_answers->>'sex')
        AND (coalesce(viewer_pref.answers #>> '{modes,relationshipIntentions}','flexible')<>'required'
          OR cardinality(ARRAY(SELECT unnest(ibeseech.discovery_csv(viewer_answers->>'relationshipIntentions'))
            INTERSECT SELECT unnest(ibeseech.discovery_csv(d.answers->>'relationshipIntentions'))))>0)
        AND (coalesce(pref.answers #>> '{modes,relationshipIntentions}','flexible')<>'required'
          OR cardinality(ARRAY(SELECT unnest(ibeseech.discovery_csv(viewer_answers->>'relationshipIntentions'))
            INTERSECT SELECT unnest(ibeseech.discovery_csv(d.answers->>'relationshipIntentions'))))>0)
    ), disclosed AS MATERIALIZED (
      SELECT e.*,ibeseech.discovery_disclosed_band(viewer_id,e.member_id,e.distance_metres,
        viewer_shown @> ARRAY['city','approximateDistance']
          AND e.shown @> ARRAY['city','approximateDistance'] AND e.distance_metres IS NOT NULL,e.remote_origin) AS disclosed_band
      FROM eligible e
    ), filtered AS MATERIALIZED (
      SELECT * FROM disclosed e WHERE NOT EXISTS (
        SELECT FROM jsonb_each(filters) f(id,selection)
        WHERE NOT ibeseech.discovery_filter_match(f.id,f.selection,e.answers,e.shown,
          e.age_years,e.disclosed_band,e.photo_count,e.identity_verified,coalesce(e.activity_status = 'recently_active',false)))
    ), scored AS (
      SELECT e.*,
        (policy #>> '{ranking,weights,distance}')::double precision *
          CASE WHEN e.disclosed_band IS NULL THEN 0.5 ELSE greatest(0,1-e.disclosed_band::double precision / greatest(1,least(200,
            (SELECT ibeseech.discovery_radius_miles(viewer_profile))))) END +
        (policy #>> '{ranking,weights,intentions}')::double precision *
          CASE WHEN viewer_shown @> ARRAY['relationshipIntentions'] AND e.shown @> ARRAY['relationshipIntentions']
            THEN ibeseech.discovery_jaccard(ibeseech.discovery_csv(viewer_answers->>'relationshipIntentions'),
              ibeseech.discovery_csv(e.answers->>'relationshipIntentions')) ELSE 0.5 END +
        (policy #>> '{ranking,weights,interests}')::double precision *
          CASE WHEN viewer_shown @> ARRAY['interests'] AND e.shown @> ARRAY['interests']
            THEN ibeseech.discovery_jaccard(ibeseech.discovery_csv(viewer_answers->>'interests'),
              ibeseech.discovery_csv(e.answers->>'interests')) ELSE 0.5 END +
        (policy #>> '{ranking,weights,lifestyle}')::double precision *
          coalesce((SELECT avg(CASE WHEN viewer_answers->>field=e.answers->>field THEN 1.0 ELSE 0.0 END)
            FROM unnest(ARRAY['smoking','drinking','relationshipStructure']) field
            WHERE viewer_shown @> ARRAY[field] AND e.shown @> ARRAY[field]
              AND viewer_answers->>field IS NOT NULL AND e.answers->>field IS NOT NULL),0.5) +
        (policy #>> '{ranking,weights,fairExposure}')::double precision *
          (1.0/(1+least((policy #>> '{fairExposure,perCandidateCap}')::integer,
            (SELECT count(*) FROM ibeseech.discovery_exposure x
            WHERE x.subject_id=e.member_id AND x.shown_at > statement_timestamp() -
              make_interval(hours=>(policy #>> '{fairExposure,windowHours}')::integer))))) AS score
      FROM filtered e WHERE detail_id IS NULL AND discovery_delivery.snapshot_id IS NULL
    ), new_keys AS (
      INSERT INTO ibeseech.discovery_page_keys(snapshot_id,key,subject_id)
      SELECT traversal,row_number() OVER (ORDER BY score DESC,
        sha256(convert_to(traversal::text||member_id::text,'UTF8')),member_id),member_id FROM scored
      RETURNING key,subject_id
    ), page_keys AS (
      SELECT * FROM new_keys
      UNION ALL
      SELECT k.key,k.subject_id FROM ibeseech.discovery_page_keys k
        WHERE k.snapshot_id=traversal AND k.key>after_key
    )
    SELECT e.*,k.key AS page_key FROM filtered e LEFT JOIN page_keys k ON k.subject_id=e.member_id
    WHERE detail_id IS NOT NULL OR k.key IS NOT NULL
    ORDER BY k.key LIMIT page_size+1
  LOOP
    IF delivered>=page_size THEN more:=true; EXIT; END IF;
    band := item.disclosed_band;
    SELECT coalesce(jsonb_agg(jsonb_build_object('id',m.id,'kind',m.kind)
      ORDER BY m.position,m.created_at),'[]'::jsonb) INTO photo_ids
      FROM ibeseech.profile_media m WHERE m.profile_id=item.profile_id AND m.state='review';
    items := items || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'id',item.member_id,'firstName',item.answers->>'firstName','age',item.age_years,
      'media',photo_ids,
      'location',CASE WHEN item.shown @> ARRAY['city'] THEN
        (SELECT o.current_label FROM ibeseech.location_origin(item.profile_id,request_environment,NULL) o
          WHERE o.fresh AND o.kind='current') END,
      'distanceWithinMiles',band,
      'lookingFor',CASE WHEN item.shown @> ARRAY['relationshipIntentions'] THEN item.answers->>'relationshipIntentions' END,
      'activityStatus',item.activity_status,
      'recentlyActive',CASE WHEN item.activity_status='recently_active' THEN true END,
      'commonGround',jsonb_strip_nulls(jsonb_build_object(
        'interests',CASE WHEN item.shown @> ARRAY['interests']
          AND viewer_shown @> ARRAY['interests']
          AND EXISTS (SELECT FROM jsonb_array_elements(policy->'highlights') h
            WHERE h->>'templateId'='sharedInterests')
          THEN to_jsonb(ARRAY(SELECT unnest(ibeseech.discovery_csv(viewer_answers->>'interests'))
            INTERSECT SELECT unnest(ibeseech.discovery_csv(item.answers->>'interests')))) END,
        'intentions',CASE WHEN item.shown @> ARRAY['relationshipIntentions']
          AND viewer_shown @> ARRAY['relationshipIntentions'] AND EXISTS (SELECT FROM jsonb_array_elements(policy->'highlights') h
            WHERE h->>'templateId'='sharedIntentions')
          THEN to_jsonb(ARRAY(SELECT unnest(ibeseech.discovery_csv(viewer_answers->>'relationshipIntentions'))
            INTERSECT SELECT unnest(ibeseech.discovery_csv(item.answers->>'relationshipIntentions')))) END)),
      'aboutMe',CASE WHEN item.shown @> ARRAY['biography'] THEN item.answers->>'biography' END,
      'interests',CASE WHEN item.shown @> ARRAY['interests'] THEN item.answers->>'interests' END,
      'lifestyle',ibeseech.profile_visible_fields(item.answers,item.shown) -
        ARRAY['firstName','interests','biography','relationshipIntentions','sex',
          'prompt1','prompt2','prompt3','prompt4','prompt5'],
      'photoVerified',item.photo_verified,
      'identityVerified',item.identity_verified)));
    IF detail_id IS NULL THEN
      last_key := item.page_key;
      UPDATE ibeseech.discovery_page_keys k SET impressed=true
        WHERE k.snapshot_id=traversal AND k.key=last_key AND NOT k.impressed;
      IF FOUND THEN
        INSERT INTO ibeseech.discovery_exposure(viewer_id,subject_id,shown_at)
          VALUES(viewer_id,item.member_id,statement_timestamp());
      END IF;
    END IF;
    delivered:=delivered+1;
  END LOOP;
  RETURN jsonb_build_object('outcome','ok','revision',policy_revision,'items',items,
    'hasMore',more,'snapshotId',CASE WHEN more THEN traversal END,
    'nextKey',CASE WHEN more THEN last_key END);
END
$$;

CREATE OR REPLACE FUNCTION ibeseech.discovery_capabilities(owner_id uuid, session_id uuid, verified_digest text, request_environment text
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  policy jsonb;
  current_tier text;
  own_locations jsonb;
BEGIN
  IF request_environment NOT IN ('local','development') OR NOT EXISTS (
    SELECT FROM ibeseech.account_sessions s
    JOIN ibeseech.provider_identities i ON i.id=s.identity_id AND i.account_id=s.account_id
    CROSS JOIN LATERAL ibeseech.password_account_routing(request_environment,i.issuer,i.subject) r
    WHERE s.id=session_id AND s.account_id=owner_id AND r.account_id=owner_id
      AND r.routing IN ('dashboard_ready','member_eligible') AND s.environment=request_environment
      AND s.state='ACTIVE' AND s.access_digest=verified_digest
      AND least(s.expires_at,s.idle_deadline,s.absolute_deadline)>statement_timestamp()
      AND (s.refresh_until IS NULL OR s.refresh_until>statement_timestamp())
  ) THEN RETURN '{"outcome":"denied"}'; END IF;
  policy := ibeseech.discovery_effective_policy(ibeseech.discovery_policy_current());
  current_tier := ibeseech.discovery_tier(owner_id,request_environment);
  SELECT coalesce(jsonb_agg(jsonb_build_object('slot',s.slot,'cityId',s.city_id,
    'label',c.label,'marketCode',c.market_code) ORDER BY s.slot),'[]'::jsonb)
    INTO own_locations FROM ibeseech.discovery_selected_locations s
    JOIN ibeseech.member_profiles p ON p.id=s.profile_id
    JOIN ibeseech.location_catalog active ON active.version=s.version AND active.active
    JOIN ibeseech.location_city_reference c ON (c.version,c.geoname_id)=(s.version,s.city_id)
    WHERE p.account_id=owner_id AND current_tier<>'free'
      AND s.slot <= (policy #>> ARRAY['location','maxSelected',current_tier])::integer
      AND ibeseech.discovery_market_active(request_environment,c.market_code);
  RETURN jsonb_build_object('outcome','ok','revision',ibeseech.discovery_policy_current(),
    'policy',policy,'tier',current_tier,'selectedLocations',own_locations,
    'distanceUnit',coalesce((SELECT pref.answers->>'unit' FROM ibeseech.dating_preferences pref
      JOIN ibeseech.member_profiles p ON p.id=pref.profile_id WHERE p.account_id=owner_id),'mi'),
    'locationReady',ibeseech.discovery_member_eligible(owner_id,request_environment)
      AND EXISTS (SELECT FROM ibeseech.member_profiles p
        CROSS JOIN LATERAL ibeseech.location_origin(p.id,request_environment,NULL)
        WHERE p.account_id=owner_id),
    'resultsIdentityOnly',coalesce((SELECT v.results_identity_only FROM ibeseech.member_profile_privacy v
      JOIN ibeseech.member_profiles p ON p.id=v.profile_id WHERE p.account_id=owner_id),false),
    'verificationLevel',ibeseech.verification_genuine_level(request_environment,owner_id,statement_timestamp()));
END
$$;

COMMIT;
