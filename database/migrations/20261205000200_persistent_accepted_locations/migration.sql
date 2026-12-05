BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_catalog.pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'Persistent accepted locations require the dedicated migration role' USING ERRCODE='42501';
  END IF;
END
$owner$;

-- Accepted Current is logged, unlike the temporary precise evidence row.
-- It is one coarse record per member and cannot keep acquisition secrets.
CREATE TABLE ibeseech.member_accepted_current (
  profile_id uuid PRIMARY KEY REFERENCES ibeseech.member_profiles(id) ON DELETE CASCADE,
  version text NOT NULL REFERENCES ibeseech.location_catalog(version),
  city_id integer,
  market text NOT NULL,
  coarse_cell extensions.geography(Point,4326) NOT NULL,
  coarse_accuracy double precision NOT NULL CHECK (coarse_accuracy>=3200),
  observed_at timestamptz NOT NULL,
  accepted_at timestamptz NOT NULL,
  evidence_expires_at timestamptz NOT NULL,
  source_session uuid,
  proof_version smallint NOT NULL CHECK (proof_version IN (1,2)),
  FOREIGN KEY (version,market) REFERENCES ibeseech.location_market_reference(version,market_code),
  FOREIGN KEY (version,city_id) REFERENCES ibeseech.location_city_reference(version,geoname_id)
);
ALTER TABLE ibeseech.member_accepted_current ENABLE ROW LEVEL SECURITY;
ALTER TABLE ibeseech.member_accepted_current FORCE ROW LEVEL SECURITY;
CREATE POLICY accepted_current_owner ON ibeseech.member_accepted_current TO ibeseech_migrator
  USING (true) WITH CHECK (true);
REVOKE ALL ON TABLE ibeseech.member_accepted_current FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;

-- Use only server-accepted records with a coarse point and catalog provenance.
-- A fine-derived city is temporary and is not copied to the logged table.
CREATE FUNCTION ibeseech.location_accepted_projection(evidence ibeseech.device_dating_location)
RETURNS SETOF ibeseech.member_accepted_current LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT evidence.profile_id,evidence.version,
    CASE WHEN evidence.precise_point IS NULL THEN evidence.city_id END,
    m.market_code,coalesce(evidence.approximate_cell_point,evidence.coarse_point),
    greatest(evidence.accuracy_metres,3200),evidence.observed_at,evidence.accepted_at,
    evidence.expires_at,evidence.evidence_session,evidence.proof_version
  FROM ibeseech.location_market_reference m
  LEFT JOIN ibeseech.location_city_reference c ON (c.version,c.geoname_id)=(evidence.version,evidence.city_id)
  WHERE (m.version,m.market_code)=(evidence.version,coalesce(c.market_code,evidence.region_code))
    AND evidence.proof_version IN (1,2) AND evidence.accepted_at IS NOT NULL
    AND coalesce(evidence.approximate_cell_point,evidence.coarse_point) IS NOT NULL
    AND evidence.observed_at<=statement_timestamp()
$$;

-- Freeze concurrent scratch writes between the backfill snapshot and trigger
-- installation. The release rehearsal drains pre-migration location writers.
LOCK TABLE ibeseech.device_dating_location IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO ibeseech.member_accepted_current
  SELECT accepted.* FROM ibeseech.device_dating_location l
    CROSS JOIN LATERAL ibeseech.location_accepted_projection(l) accepted;

CREATE FUNCTION ibeseech.record_member_accepted_current() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  INSERT INTO ibeseech.member_accepted_current AS current_location
    SELECT * FROM ibeseech.location_accepted_projection(NEW)
  ON CONFLICT (profile_id) DO UPDATE SET
    version=excluded.version,city_id=excluded.city_id,market=excluded.market,
    coarse_cell=excluded.coarse_cell,coarse_accuracy=excluded.coarse_accuracy,
    observed_at=excluded.observed_at,accepted_at=excluded.accepted_at,
    evidence_expires_at=excluded.evidence_expires_at,source_session=excluded.source_session,proof_version=excluded.proof_version
  WHERE excluded.observed_at>=current_location.observed_at;
  RETURN NEW;
END
$$;
CREATE TRIGGER remember_member_accepted_current
  AFTER INSERT OR UPDATE OF accepted_at ON ibeseech.device_dating_location
  FOR EACH ROW EXECUTE FUNCTION ibeseech.record_member_accepted_current();

-- Active temporary evidence can add session-scoped precise detail. A missing
-- or expired evidence row cannot impersonate fresh GPS on the durable path.
CREATE VIEW ibeseech.location_resolution_input AS
  SELECT l.profile_id,l.version,l.city_id,l.region_code,l.precise_point,l.coarse_point,
    l.approximate_cell_point,l.accuracy_metres,l.proof_version,l.observed_at,l.expires_at,l.evidence_session,
    a.profile_id IS NOT NULL AS accepted_location
  FROM ibeseech.device_dating_location l
  LEFT JOIN ibeseech.member_accepted_current a ON a.profile_id=l.profile_id
  WHERE l.expires_at>statement_timestamp()
  UNION ALL
  SELECT a.profile_id,a.version,a.city_id,a.market,NULL,a.coarse_cell,a.coarse_cell,
    a.coarse_accuracy,NULL,a.observed_at,a.evidence_expires_at,a.source_session,true
  FROM ibeseech.member_accepted_current a
  WHERE NOT EXISTS (SELECT FROM ibeseech.device_dating_location l
    WHERE l.profile_id=a.profile_id AND l.expires_at>statement_timestamp());
REVOKE ALL ON ibeseech.location_resolution_input FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;
REVOKE ALL ON FUNCTION ibeseech.location_accepted_projection(ibeseech.device_dating_location),
  ibeseech.record_member_accepted_current() FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;

-- A protected writer already resolved the country from the accepted fix.
-- When reducing it to a persistent coarse cell, keep that country if its
-- reference still covers the cell's uncertainty. Do not derive an alternate
-- market from the cell or trust a country supplied by the member.
CREATE FUNCTION ibeseech.location_accepted_market(
  catalog text, cell extensions.geography, accuracy double precision, proven_market text
) RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT EXISTS (
    SELECT FROM ibeseech.location_market_reference m
    WHERE m.version=catalog AND m.market_code=proven_market
      AND extensions.st_dwithin(m.boundary::extensions.geography,cell,greatest(5000,accuracy))
  )
$$;

REVOKE ALL ON FUNCTION ibeseech.location_accepted_market(text,extensions.geography,double precision,text)
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;

CREATE OR REPLACE FUNCTION ibeseech.location_effective_observation(profile uuid, at_time timestamptz)
RETURNS TABLE(point extensions.geography, accuracy double precision, market text, label text, city_id integer, precise boolean)
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT resolved.point,resolved.accuracy,src.market,
    CASE WHEN l.precise_point IS NOT NULL AND NOT src.fine THEN src.market
      ELSE coalesce(c.label,src.market) END,
    CASE WHEN l.precise_point IS NULL OR src.fine THEN l.city_id END,
    src.fine
  FROM ibeseech.location_resolution_input l
  LEFT JOIN ibeseech.location_city_reference c ON (c.version,c.geoname_id)=(l.version,l.city_id)
  CROSS JOIN LATERAL (
    SELECT coalesce(l.approximate_cell_point,l.coarse_point) AS cell,
      coalesce(c.market_code,l.region_code) AS market,
      l.precise_point IS NOT NULL AND
        ibeseech.location_precision_deadline(l.expires_at,l.evidence_session,at_time) IS NOT NULL AS fine
  ) src
  CROSS JOIN LATERAL (
    SELECT coalesce(CASE WHEN src.fine THEN l.precise_point END,src.cell,c.center) AS point,
      CASE WHEN src.fine THEN l.accuracy_metres ELSE greatest(l.accuracy_metres,3200) END AS accuracy,
      l.accepted_location AS durable
  ) resolved
  WHERE l.profile_id=profile AND l.observed_at<=at_time
    AND (resolved.durable OR l.expires_at>at_time)
    AND CASE WHEN resolved.durable AND NOT src.fine
      THEN ibeseech.location_accepted_market(l.version,resolved.point,resolved.accuracy,src.market)
      ELSE src.market=ibeseech.location_coarse_market(l.version,resolved.point,resolved.accuracy) END
$$;

CREATE OR REPLACE FUNCTION ibeseech.location_origin(profile uuid, env text, legacy_slot integer)
RETURNS TABLE(
  kind text,point extensions.geography, label text, market text,
  fresh boolean, current_label text, current_market text, scope jsonb, reason text
)
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  WITH evaluated AS (
    SELECT l.version,fix.city_id,fix.accuracy AS accuracy_metres,fix.market AS device_market,
      fix.label AS device_label,fix.precise AS is_precise,fix.point AS device_point,
      coalesce(l.approximate_cell_point,l.coarse_point) AS device_cell,
      ibeseech.location_is_recent(l.proof_version,l.observed_at,l.expires_at,
        (cfg.settings->>'recentEvidenceMinutes')::integer,statement_timestamp()) AS fresh,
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
    FROM ibeseech.location_resolution_input l
    JOIN ibeseech.location_catalog cat ON cat.version=l.version AND cat.active
    CROSS JOIN LATERAL ibeseech.location_effective_observation(l.profile_id,statement_timestamp()) fix
    LEFT JOIN ibeseech.member_location_state state ON state.profile_id=l.profile_id
    LEFT JOIN ibeseech.location_city_reference home_city ON (home_city.version,home_city.geoname_id)=(state.home_version,state.home_city_id)
    CROSS JOIN ibeseech.location_policy(env) cfg
    LEFT JOIN LATERAL ibeseech.location_paid_origin(l.profile_id,coalesce(env,''),coalesce(legacy_slot,state.remote_slot)) paid
      ON legacy_slot IS NOT NULL OR (paid.version,paid.city_id)=(state.remote_version,state.remote_city_id)
    WHERE l.profile_id=profile
  ), chosen AS (
    SELECT e.*,CASE WHEN paid_point IS NOT NULL THEN 'remote'
      WHEN legacy_slot IS NOT NULL THEN NULL
      WHEN wants_home AND home_point IS NOT NULL AND home_version=version
        AND ibeseech.discovery_market_active(env,home_market) THEN 'home'
      WHEN device_point IS NOT NULL AND ibeseech.discovery_market_active(env,device_market) THEN 'current'
      END AS kind
    FROM evaluated e
  )
  SELECT c.kind,CASE c.kind WHEN 'remote' THEN paid_point WHEN 'home' THEN home_point ELSE device_point END,
    CASE c.kind WHEN 'remote' THEN paid_label WHEN 'home' THEN home_label ELSE device_label END,
    CASE c.kind WHEN 'remote' THEN paid_market WHEN 'home' THEN home_market ELSE device_market END,
    c.fresh,device_label,device_market,
    jsonb_build_array(c.kind,fresh,is_precise,
      CASE c.kind WHEN 'remote' THEN jsonb_build_array(paid_version,paid_city)
        WHEN 'home' THEN jsonb_build_array(home_version,home_city_id,home_market,sha256(extensions.st_asbinary(home_point::extensions.geometry)))
        ELSE jsonb_build_array(version,city_id,device_market,sha256(extensions.st_asbinary(coalesce(device_cell,device_point)::extensions.geometry))) END),
    CASE c.kind WHEN 'remote' THEN 'selected_remote' WHEN 'home' THEN 'confirmed_home'
      ELSE CASE WHEN wants_home THEN 'home_unavailable'
        WHEN fresh THEN 'current_observation' ELSE 'saved_observation' END END
  FROM chosen c WHERE c.kind IS NOT NULL
$$;

CREATE OR REPLACE FUNCTION ibeseech.location_evidence_view(profile uuid, catalog text, env text, at_time timestamptz)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce((
    SELECT jsonb_build_object(
      'state',CASE WHEN ibeseech.location_is_recent(l.proof_version,l.observed_at,l.expires_at,
        (p.settings->>'recentEvidenceMinutes')::integer,at_time) THEN 'fresh' ELSE 'saved' END,
      'code',coalesce(fix.city_id::text,'region:'||fix.market),'label',fix.label,
      'regionCode',fix.market,'source','foreground',
      'ageSeconds',greatest(0,floor(extract(epoch FROM at_time-l.observed_at))),
      'observedAt',l.observed_at,'expiresAt',l.expires_at,
      'acceptedLocation',l.accepted_location,
      'recentUntil',CASE WHEN l.proof_version IN (1,2) THEN least(l.expires_at,
        l.observed_at+make_interval(mins=>(p.settings->>'recentEvidenceMinutes')::integer)) END,
      'precision',CASE WHEN fix.precise THEN 'precise' ELSE 'approximate' END,
      'accuracyMetres',ceil(fix.accuracy))
    FROM ibeseech.location_resolution_input l
    CROSS JOIN LATERAL ibeseech.location_effective_observation(l.profile_id,at_time) fix
    CROSS JOIN ibeseech.location_policy(env) p
    WHERE l.profile_id=profile AND l.version=catalog
  ),'{"state":"unavailable"}'::jsonb)
$$;

CREATE OR REPLACE FUNCTION ibeseech.member_location_command(
  owner_id uuid, session_id uuid, verified_digest text, env text, expected_catalog text, op uuid, action text, payload jsonb
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  base jsonb;
  profile uuid;
  catalog text;
  snapshot jsonb;
  observation jsonb;
  legacy_current jsonb;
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
  IF action IN ('challenge','submit','cancel','clear','challengeObservation','submitObservation','downgrade') THEN
    IF action='clear' AND coalesce(payload->>'reason','') NOT IN ('permission','member_clear') THEN
      RETURN '{"outcome":"invalid"}'; END IF;
    IF action IN ('challengeObservation','submitObservation','downgrade') THEN
      result:=ibeseech.location_acquisition(profile,session_id,env,catalog,op,
        CASE action WHEN 'challengeObservation' THEN 'challenge' WHEN 'submitObservation' THEN 'submit' ELSE action END,
        payload,3::smallint);
    ELSE
      result:=ibeseech.location_acquisition(profile,session_id,env,catalog,op,action,payload,2::smallint);
    END IF;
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
  snapshot:=ibeseech.location_snapshot(profile,catalog,env,base);
  observation:=snapshot->'current';
  legacy_current:=CASE WHEN observation->>'precision'='precise' THEN
    CASE WHEN EXISTS(SELECT 1 FROM ibeseech.location_resolution_input l WHERE l.profile_id=profile
      AND (ibeseech.location_accepted_market(l.version,l.approximate_cell_point,
        greatest(l.accuracy_metres,3200),observation->>'regionCode')))
      THEN observation || jsonb_build_object('precision','approximate','accuracyMetres',3200,
        'label',observation->>'regionCode')
      ELSE '{"state":"unavailable"}'::jsonb END
    ELSE observation END;
  IF action IN ('challenge','submit') AND result->>'outcome' IN ('refresh_limited','refresh_disabled') THEN
    result:=result||'{"outcome":"rate_limited"}'::jsonb;
  END IF;
  RETURN result || jsonb_build_object('location',snapshot
    || jsonb_build_object('lastSuccessfulAt',(SELECT greatest(s.last_automatic_refresh_at,s.last_manual_refresh_at,s.legacy_accepted_at)
      FROM ibeseech.member_location_state s WHERE s.profile_id=profile),
      'refresh',jsonb_build_object(
      'automatic',ibeseech.location_refresh_gate(profile,env,catalog,'automatic',clock_timestamp()),
      'manual',ibeseech.location_refresh_gate(profile,env,catalog,'manual',clock_timestamp())))
    || jsonb_build_object('current',legacy_current,'observation',observation
      || coalesce((SELECT jsonb_build_object('belongsToSession',coalesce(l.evidence_session=session_id,false),
          'precisionExpiresAt',CASE WHEN observation->>'precision'='precise' THEN
            ibeseech.location_precision_deadline(l.expires_at,l.evidence_session,statement_timestamp()) END)
        FROM ibeseech.location_resolution_input l WHERE l.profile_id=profile),'{}'::jsonb)));
END
$$;

CREATE OR REPLACE FUNCTION ibeseech.cleanup_device_dating_location() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  UPDATE ibeseech.device_dating_location l SET precise_point=NULL,
    accuracy_metres=greatest(l.accuracy_metres,3200),city_id=NULL,
    region_code=coalesce(l.region_code,(SELECT r.market_code FROM ibeseech.location_city_reference r
      WHERE (r.version,r.geoname_id)=(l.version,l.city_id))),coarse_point=l.approximate_cell_point
  WHERE l.profile_id IN (SELECT e.profile_id FROM ibeseech.device_dating_location e
    WHERE e.precise_point IS NOT NULL
      AND ibeseech.location_precision_deadline(e.expires_at,e.evidence_session,statement_timestamp()) IS NULL
    LIMIT 100 FOR UPDATE SKIP LOCKED);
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

CREATE OR REPLACE FUNCTION ibeseech.location_accept_observation(
  profile uuid, evidence_session uuid, catalog text, env text, payload jsonb,
  at_time timestamptz, capture_time timestamptz, protocol smallint, accuracy_metres double precision
) RETURNS text LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  selected_city integer;
  market text;
  point extensions.geography;
  coarse_cell extensions.geography;
  fine_cell extensions.geography;
  lat integer;
  lon integer;
  precise boolean := payload ? 'latitudeE5' OR payload ? 'longitudeE5';
  fine_allowed boolean := protocol=3 AND precise;
  evidence_version smallint := least(protocol,2);
  accuracy_floor double precision := CASE WHEN fine_allowed THEN 160 ELSE 3200 END;
  prior_observation timestamptz;
  state ibeseech.member_location_state;
  cfg record;
  distance_metres double precision;
  uncertainty double precision;
  open_next boolean;
BEGIN
  SELECT greatest(
    (SELECT l.observed_at FROM ibeseech.device_dating_location l WHERE l.profile_id=profile),
    (SELECT a.observed_at FROM ibeseech.member_accepted_current a WHERE a.profile_id=profile))
  INTO prior_observation;
  IF prior_observation>=capture_time THEN RETURN 'conflict'; END IF;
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
    IF fine_allowed THEN
      IF abs(lat%100)<>50 OR abs(lon%100)<>50 THEN RETURN 'invalid'; END IF;
      fine_cell := extensions.st_setsrid(extensions.st_makepoint(
        (floor(lon/100.0)+0.5)*0.001,(floor(lat/100.0)+0.5)*0.001),4326)::extensions.geography;
    END IF;
    lat := floor(lat/2000.0)::integer;
    lon := floor(lon/2000.0)::integer;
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
  END IF;
  coarse_cell := extensions.st_setsrid(extensions.st_makepoint((lon+0.5)*0.02,(lat+0.5)*0.02),4326)::extensions.geography;
  point:=coalesce(fine_cell,coarse_cell);
  market := ibeseech.location_coarse_market(catalog,point,greatest(accuracy_metres,accuracy_floor));
  IF market IS NULL THEN RETURN 'unavailable'; END IF;
  -- Use a city label only if the nearest reference is distinguishable from
  -- the next nearest city. The country is the label for an ambiguous area.
  SELECT CASE WHEN nearest.next_metres IS NULL OR nearest.next_metres-nearest.metres>2*greatest(accuracy_floor,accuracy_metres)
    THEN nearest.geoname_id END INTO selected_city
  FROM (
    SELECT c.geoname_id,extensions.st_distance(c.center,point) AS metres,
      lead(extensions.st_distance(c.center,point)) OVER (ORDER BY extensions.st_distance(c.center,point),c.geoname_id) AS next_metres
    FROM ibeseech.location_city_reference c
    JOIN ibeseech.location_market_reference b USING (version,market_code)
    WHERE c.version=catalog AND c.market_code=market AND extensions.st_dwithin(c.center,point,50000)
      AND extensions.st_covers(b.boundary,c.center::extensions.geometry)
  ) nearest
  ORDER BY nearest.metres,nearest.geoname_id LIMIT 1;

  SELECT * INTO cfg FROM ibeseech.location_policy(env);
  SELECT * INTO state FROM ibeseech.member_location_state s WHERE s.profile_id=profile;
  IF evidence_version=2 AND state.home_point IS NOT NULL AND state.home_version=catalog
    AND (cfg.settings->>'travelDetection')::boolean
    AND (cfg.travel_resumed_at IS NULL OR capture_time>=cfg.travel_resumed_at)
    AND ibeseech.location_is_recent(evidence_version,capture_time,capture_time+interval '24 hours',
      (cfg.settings->>'recentEvidenceMinutes')::integer,at_time) THEN
    distance_metres:=extensions.st_distance(state.home_point,point);
    uncertainty:=state.home_uncertainty_metres+greatest(accuracy_metres,accuracy_floor);
    open_next:=ibeseech.location_trip_transition(state.trip_open,
      greatest(0,distance_metres-uncertainty),distance_metres+uncertainty,(cfg.settings->>'travelMiles')::integer);
    IF open_next IS DISTINCT FROM state.trip_open
      OR (open_next AND state.trip_detection_epoch IS DISTINCT FROM cfg.travel_epoch) THEN
      UPDATE ibeseech.member_location_state s SET trip_open=open_next,
        trip_detection_epoch=CASE WHEN open_next THEN cfg.travel_epoch END,
        trip_choice=CASE WHEN open_next AND state.trip_open THEN state.trip_choice END,
        trip_revision=s.trip_revision+1 WHERE s.profile_id=profile;
    END IF;
  ELSIF evidence_version=2 AND state.trip_open AND state.home_version IS DISTINCT FROM catalog THEN
    UPDATE ibeseech.member_location_state s SET trip_open=false,trip_choice=NULL,trip_detection_epoch=NULL,
      trip_revision=s.trip_revision+1 WHERE s.profile_id=profile;
  END IF;

  INSERT INTO ibeseech.device_dating_location AS location(
    profile_id,version,city_id,region_code,observed_at,expires_at,precise_point,coarse_point,
    evidence_session,accepted_at,proof_version,accuracy_metres,approximate_cell_point
  ) VALUES (
    profile,catalog,selected_city,CASE WHEN selected_city IS NULL THEN market END,
    capture_time,capture_time+interval '24 hours',
    fine_cell,
    CASE WHEN selected_city IS NULL AND NOT fine_allowed THEN coarse_cell END,
    evidence_session,at_time,evidence_version,greatest(accuracy_metres,accuracy_floor),
    coarse_cell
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

CREATE OR REPLACE FUNCTION ibeseech.location_acquisition(
  profile uuid, session uuid, env text, catalog text, op uuid, action text, payload jsonb, protocol smallint
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  now_at timestamptz:=clock_timestamp();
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
  intent text;
  gate jsonb;
  accepted_removed integer:=0;
BEGIN
  INSERT INTO ibeseech.member_location_state(profile_id) VALUES(profile) ON CONFLICT DO NOTHING;
  SELECT * INTO state FROM ibeseech.member_location_state s WHERE s.profile_id=profile;
  IF action IN ('clear','downgrade') THEN
    IF action='downgrade' THEN
      UPDATE ibeseech.device_dating_location l SET precise_point=NULL,
        accuracy_metres=greatest(l.accuracy_metres,3200),city_id=NULL,
        region_code=coalesce(l.region_code,(SELECT r.market_code FROM ibeseech.location_city_reference r
          WHERE (r.version,r.geoname_id)=(l.version,l.city_id))),
        coarse_point=l.approximate_cell_point
      WHERE l.profile_id=profile AND l.evidence_session=session AND l.precise_point IS NOT NULL;
    ELSE
      DELETE FROM ibeseech.member_accepted_current a WHERE a.profile_id=profile
        AND (a.source_session=session OR payload->>'reason'='member_clear');
      GET DIAGNOSTICS accepted_removed=ROW_COUNT;
      DELETE FROM ibeseech.device_dating_location l WHERE l.profile_id=profile
        AND (l.evidence_session=session OR payload->>'reason'='member_clear');
    END IF;
    IF FOUND OR accepted_removed>0 THEN
      UPDATE ibeseech.member_location_state s SET current_revision=s.current_revision+1 WHERE s.profile_id=profile;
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
    intent:=CASE WHEN protocol=3 THEN payload->>'intent'
      WHEN protocol=1 AND payload='"automatic"'::jsonb THEN 'automatic' ELSE 'manual' END;
    IF intent IS NULL OR intent NOT IN ('automatic','manual') THEN RETURN '{"outcome":"invalid"}'; END IF;
    gate:=ibeseech.location_refresh_gate(profile,env,catalog,intent,now_at);
    IF gate->>'outcome'<>'ok' THEN RETURN gate; END IF;
    renewal:=coalesce(payload->'renew'='true'::jsonb,false);
    IF precision IS NULL OR precision NOT IN ('legacy','approximate','precise')
      OR (protocol<>1 AND precision='legacy') THEN RETURN '{"outcome":"invalid"}'; END IF;
    IF protocol=1 THEN
      SELECT * INTO proof FROM ibeseech.location_challenges c
      WHERE c.profile_id=profile AND c.session_id=session AND c.environment=env AND c.precision='legacy'
        AND coalesce(c.refresh_intent,'manual')=intent AND NOT c.used AND c.issued_at>now_at-interval '90 seconds'
        AND c.base_revision=state.current_revision ORDER BY c.issued_at DESC LIMIT 1;
    ELSE
      SELECT * INTO proof FROM ibeseech.location_challenges c
      WHERE c.profile_id=profile AND c.session_id=session AND c.environment=env AND c.operation_id=op;
    END IF;
    IF proof.token IS NOT NULL THEN
      IF proof.precision<>precision OR proof.observation_protocol<>protocol
        OR coalesce(proof.refresh_intent,'manual')<>intent OR proof.used OR proof.base_revision<>state.current_revision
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
      precision,base_revision,issued_at,renewed,refresh_intent,observation_protocol)
    VALUES(profile,session,env,op,next_token,precision,state.current_revision,now_at,renewal,intent,protocol)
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
           (protocol IN (2,3) AND c.precision<>'legacy' AND c.operation_id=op
             AND c.observation_protocol=protocol));
  END IF;
  -- Keep old authenticated request shapes, but omit their fine coordinates
  -- from the stored replay digest. Raw values are used only within the request.
  IF jsonb_typeof(payload->'latitudeE5')='number' AND jsonb_typeof(payload->'longitudeE5')='number'
    AND coalesce(payload->>'latitudeE5','') ~ '^-?[0-9]{1,8}$'
    AND coalesce(payload->>'longitudeE5','') ~ '^-?[0-9]{1,8}$' THEN
    digest:=sha256(convert_to(jsonb_build_array(op,(payload-'latitudeE5'-'longitudeE5') ||
      jsonb_build_object('latitudeCell',floor((payload->>'latitudeE5')::numeric/2000),
        'longitudeCell',floor((payload->>'longitudeE5')::numeric/2000)))::text,'UTF8'));
  ELSE
    digest:=sha256(convert_to(jsonb_build_array(op,payload)::text,'UTF8'));
  END IF;
  IF proof.used AND proof.issued_at>now_at-interval '90 seconds' AND proof.result_digest=digest THEN
    RETURN '{"outcome":"ok","replayed":true}';
  END IF;
  retry_seconds:=ibeseech.location_charge(profile,session,'submit',now_at);
  IF retry_seconds>0 THEN RETURN jsonb_build_object('outcome','rate_limited','retryAfterSeconds',retry_seconds); END IF;
  IF proof.token IS NULL OR proof.issued_at<=now_at-interval '90 seconds'
    THEN RETURN '{"outcome":"challenge_expired"}'; END IF;
  IF proof.used THEN RETURN '{"outcome":"conflict"}'; END IF;
  intent:=coalesce(proof.refresh_intent,'manual');
  gate:=ibeseech.location_refresh_gate(profile,env,catalog,intent,now_at);
  IF gate->>'outcome'<>'ok' THEN RETURN gate; END IF;
  UPDATE ibeseech.location_challenges c SET used=true WHERE c.token=proof.token;
  IF proof.base_revision<>state.current_revision THEN RETURN '{"outcome":"conflict"}'; END IF;
  IF protocol=1 THEN
    IF (SELECT count(*) FROM jsonb_object_keys(payload))<>4
      OR jsonb_typeof(payload->'capturedAtMs') IS DISTINCT FROM 'number'
      OR coalesce(payload->>'capturedAtMs','') !~ '^[0-9]{1,14}$'
      OR (payload->>'capturedAtMs')::bigint NOT BETWEEN
        extract(epoch FROM now_at-interval '15 minutes')*1000 AND extract(epoch FROM now_at+interval '60 seconds')*1000
      THEN RETURN '{"outcome":"invalid"}'; END IF;
    captured:=least(statement_timestamp(),to_timestamp((payload->>'capturedAtMs')::double precision/1000));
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
    captured:=least(statement_timestamp(),now_at-make_interval(secs=>age_ms/1000.0));
    IF captured < proof.issued_at - (CASE WHEN protocol=3 THEN interval '60 seconds' ELSE interval '0' END) THEN RETURN '{"outcome":"challenge_expired"}'; END IF;
  END IF;
  resolution:=ibeseech.location_accept_observation(profile,session,catalog,env,payload,now_at,captured,protocol,accuracy);
  IF resolution='ok' THEN
    UPDATE ibeseech.location_challenges c SET result_digest=digest WHERE c.token=proof.token;
    UPDATE ibeseech.member_location_state s SET
      last_automatic_refresh_at=CASE WHEN intent='automatic' THEN now_at ELSE s.last_automatic_refresh_at END,
      last_manual_refresh_at=CASE WHEN intent='manual' THEN now_at ELSE s.last_manual_refresh_at END
    WHERE s.profile_id=profile;
  END IF;
  RETURN jsonb_build_object('outcome',resolution);
END
$$;

CREATE OR REPLACE FUNCTION ibeseech.purge_member_location(owner_id uuid) RETURNS void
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
  DELETE FROM ibeseech.member_accepted_current a WHERE a.profile_id=profile;
  DELETE FROM ibeseech.location_challenges c WHERE c.profile_id=profile;
  DELETE FROM ibeseech.location_request_budget b WHERE b.profile_id=profile;
  DELETE FROM ibeseech.location_choice_operations o WHERE o.profile_id=profile;
  DELETE FROM ibeseech.member_location_state s WHERE s.profile_id=profile;
END
$$;

CREATE OR REPLACE FUNCTION ibeseech.discovery_proximity_resolved(
  viewer_point extensions.geography, viewer_kind text, viewer_fresh boolean,
  viewer_radius integer, viewer_accuracy double precision, subject_profile uuid, request_environment text
) RETURNS TABLE(within_radius boolean, distance_metres double precision, remote_origin boolean)
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  WITH subject AS MATERIALIZED (
    SELECT s.point,s.kind,s.fresh,ibeseech.discovery_radius_miles(subject_profile) AS radius,l.accuracy_metres
    FROM ibeseech.location_origin(subject_profile,request_environment,NULL) s
    JOIN ibeseech.location_resolution_input l ON l.profile_id=subject_profile
  )
  SELECT coalesce(extensions.st_dwithin(viewer_point,s.point,least(viewer_radius,s.radius)*1609.344)
    AND viewer_radius IS NOT NULL AND s.radius IS NOT NULL,false),
    CASE WHEN viewer_kind='current' AND s.kind='current' AND viewer_fresh AND s.fresh
      THEN extensions.st_distance(viewer_point,s.point)
        + greatest(3200,viewer_accuracy) + greatest(3200,s.accuracy_metres) END,
    viewer_kind='remote' OR s.kind='remote'
  FROM subject s
$$;

CREATE OR REPLACE FUNCTION ibeseech.discovery_proximity(
  viewer_profile uuid, subject_profile uuid, request_environment text, selected_slot integer
) RETURNS TABLE(within_radius boolean, distance_metres double precision, remote_origin boolean)
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT g.* FROM ibeseech.location_origin(viewer_profile,request_environment,selected_slot) v
  JOIN ibeseech.location_resolution_input l ON l.profile_id=viewer_profile
  CROSS JOIN LATERAL ibeseech.discovery_proximity_resolved(
    v.point,v.kind,v.fresh,ibeseech.discovery_radius_miles(viewer_profile),l.accuracy_metres,
    subject_profile,request_environment) g
$$;

CREATE OR REPLACE FUNCTION ibeseech.discovery_member_eligible(member_id uuid, env text)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce(ibeseech.verification_account_in_environment(env,member_id) AND EXISTS (
    SELECT FROM ibeseech.accounts a
    JOIN ibeseech.member_profiles p ON p.account_id=a.id
    JOIN ibeseech.onboarding_drafts d ON d.profile_id=p.id
    JOIN ibeseech.location_resolution_input l ON l.profile_id=p.id
    JOIN ibeseech.location_catalog c ON c.version=l.version AND c.active
    WHERE a.id=member_id AND a.lifecycle='ACTIVE'
      AND a.onboarding_completed_at IS NOT NULL
      AND a.onboarding_completed_at<=statement_timestamp()
      AND ibeseech.discovery_adult(d.answers->>'birthDate')
      AND EXISTS (SELECT FROM ibeseech.provider_identities i
        CROSS JOIN LATERAL ibeseech.password_account_routing(env,i.issuer,i.subject) r
        WHERE i.account_id=a.id AND r.account_id=a.id
          AND r.routing IN ('dashboard_ready','member_eligible'))
      AND (SELECT count(*) FROM ibeseech.profile_media m
        WHERE m.profile_id=p.id AND m.kind='photo' AND m.state='review') >=
          (ibeseech.onboarding_configuration(ibeseech.onboarding_configuration_effective(member_id)) #>> '{media,minPhotos}')::integer
      AND NOT EXISTS (SELECT FROM ibeseech.member_profile_privacy v
        WHERE v.profile_id=p.id AND (v.paused OR v.mode<>'standard'))
  ),false)
$$;

CREATE OR REPLACE FUNCTION ibeseech.dating_radius_contains(
  viewer_profile uuid, subject_profile uuid, expected_catalog text
) RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  WITH policy AS (
    SELECT ibeseech.onboarding_configuration(ibeseech.onboarding_configuration_effective(p.account_id))->'dating' AS limits
    FROM ibeseech.member_profiles p WHERE p.id=viewer_profile
  ),
  active AS (SELECT version FROM ibeseech.location_catalog WHERE active AND version=expected_catalog),
  origins AS (
    SELECT p.id, d.point
    FROM active
    JOIN ibeseech.member_profiles p ON p.id IN (viewer_profile,subject_profile)
    JOIN ibeseech.location_resolution_input l ON l.profile_id=p.id AND l.version=active.version
    CROSS JOIN LATERAL ibeseech.location_effective_observation(p.id,statement_timestamp()) d
  )
  SELECT coalesce((
    SELECT extensions.st_dwithin(v.point,s.point,
      coalesce((pref.answers->>'radius')::integer,(policy.limits->>'defaultMiles')::integer)*1609.344)
    FROM policy CROSS JOIN origins v CROSS JOIN origins s
    LEFT JOIN ibeseech.dating_preferences pref ON pref.profile_id=viewer_profile
    WHERE v.id=viewer_profile AND s.id=subject_profile AND v.id<>s.id
      AND v.point IS NOT NULL AND s.point IS NOT NULL
  ),false)
$$;

CREATE OR REPLACE FUNCTION ibeseech.profile_media_command_internal(
  owner_id uuid, session_id uuid, verified_digest text, environment_name text,
  action text, media_id uuid, params jsonb, expected_catalog text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  base jsonb;
  policy jsonb;
  selected_policy jsonb;
  configuration_revision integer;
  eligible_videos integer;
  profile uuid;
  media ibeseech.profile_media;
  lease ibeseech.profile_media_attempts;
  replacement ibeseech.profile_media;
  replace_target uuid;
  item_kind text;
  mime text;
  quota integer;
  original_bytes integer;
  output_bytes integer;
  output_width integer;
  output_height integer;
  output_duration integer;
  max_side integer;
  short_side integer;
  asset_count integer;
  positions jsonb;
  stored_order jsonb;
  eligible_photos integer;
  usable_location boolean;
BEGIN
  base := ibeseech.onboarding_draft(owner_id,session_id,verified_digest,environment_name,1,NULL,NULL,NULL);
  IF base->>'outcome'<>'ok' THEN RETURN '{"outcome":"denied"}'; END IF;
  configuration_revision := (base->>'configurationRevision')::integer;
  policy := ibeseech.onboarding_configuration(configuration_revision)->'media';
  SELECT id INTO profile FROM ibeseech.member_profiles WHERE account_id=owner_id;
  IF profile IS NULL OR (NOT EXISTS (SELECT FROM ibeseech.accounts a
    WHERE a.id=owner_id AND a.onboarding_completed_at IS NOT NULL)
    AND EXISTS (SELECT FROM unnest(ARRAY['firstName','sex','birthDate','datingPreference','relationshipIntentions']) AS core(key)
      WHERE base->'answers'->>core.key IS NULL)) THEN RETURN '{"outcome":"conflict"}'; END IF;
  IF action NOT IN ('list','init','grant','claim','complete','reject','release','preview','reorder','delete')
    OR action IS NULL OR jsonb_typeof(params) IS DISTINCT FROM 'object' OR octet_length(params::text)>4096
    THEN RETURN '{"outcome":"invalid"}'; END IF;

  SELECT m.* INTO media FROM ibeseech.profile_media m WHERE m.id=media_id AND m.profile_id=profile;
  selected_policy := CASE WHEN media.id IS NULL THEN policy
    ELSE ibeseech.onboarding_configuration(media.configuration_revision)->'media' END;
  IF action='init' THEN
    item_kind := params->>'kind';
    mime := params->>'mime';
    IF media_id IS NULL OR item_kind IS NULL OR item_kind NOT IN ('photo','video') OR mime IS NULL
      OR NOT ((selected_policy->(item_kind||'Types')) ? mime)
      OR jsonb_typeof(params->'bytes') IS DISTINCT FROM 'number'
      OR params->>'bytes' !~ '^[1-9][0-9]{0,7}$' THEN RETURN '{"outcome":"invalid"}'; END IF;
    original_bytes := (params->>'bytes')::integer;
    IF original_bytes > (selected_policy->>(item_kind||'OriginalMax'))::integer THEN RETURN '{"outcome":"invalid"}'; END IF;
    IF params->>'replaceId' IS NOT NULL THEN
      IF params->>'replaceId' !~ '^[0-9a-fA-F-]{36}$' THEN RETURN '{"outcome":"invalid"}'; END IF;
      BEGIN
        replace_target := (params->>'replaceId')::uuid;
      EXCEPTION WHEN invalid_text_representation THEN RETURN '{"outcome":"invalid"}';
      END;
    END IF;
    IF media.id IS NOT NULL THEN
      IF (item_kind,mime,original_bytes,replace_target) IS DISTINCT FROM
        (media.kind,media.original_mime,media.declared_bytes,media.replace_id) THEN RETURN '{"outcome":"conflict"}'; END IF;
    ELSE
      IF EXISTS (SELECT FROM ibeseech.profile_media m WHERE m.id=media_id) THEN RETURN '{"outcome":"conflict"}'; END IF;
      IF item_kind='video' AND (policy->>'maxVideos')::integer=0 THEN RETURN '{"outcome":"conflict"}'; END IF;
      SELECT count(*) INTO asset_count FROM ibeseech.profile_media m WHERE m.profile_id=profile AND m.kind=item_kind AND
        (m.state='review' OR (m.state IN ('pending','processing') AND m.expires_at>statement_timestamp()));
      IF replace_target IS NULL THEN
        IF asset_count>=(CASE item_kind WHEN 'photo' THEN (policy->>'maxPhotos')::integer ELSE (policy->>'maxVideos')::integer END)
          THEN RETURN '{"outcome":"conflict"}';
        END IF;
      ELSE
        SELECT m.* INTO replacement FROM ibeseech.profile_media m WHERE m.id=replace_target AND m.profile_id=profile AND m.kind=item_kind AND m.state='review';
        IF replacement.id IS NULL OR EXISTS (SELECT FROM ibeseech.profile_media m
          WHERE m.profile_id=profile AND m.replace_id=replace_target AND m.state IN ('pending','processing')
            AND m.expires_at>statement_timestamp()) THEN RETURN '{"outcome":"conflict"}'; END IF;
      END IF;
      IF (SELECT count(*) FROM ibeseech.profile_media m WHERE m.profile_id=profile AND m.created_at>statement_timestamp()-interval '1 day')
        >= (policy->>'dailyIntents')::integer THEN RETURN '{"outcome":"conflict"}'; END IF;
      SELECT coalesce(sum(CASE WHEN NOT m.original_cleaned THEN m.declared_bytes ELSE 0 END +
        coalesce(m.processed_bytes,CASE WHEN m.attempt_id IS NOT NULL OR
          (m.state IN ('pending','processing') AND m.expires_at>statement_timestamp())
          THEN (ibeseech.onboarding_configuration(m.configuration_revision)->'media'->>(m.kind||'TargetMax'))::integer ELSE 0 END)),0)
        INTO quota FROM ibeseech.profile_media m WHERE m.profile_id=profile;
      IF quota + original_bytes + (policy->>(item_kind||'TargetMax'))::integer > (policy->>'quotaBytes')::integer
        THEN RETURN '{"outcome":"conflict"}'; END IF;
      INSERT INTO ibeseech.profile_media(id,profile_id,kind,original_mime,declared_bytes,replace_id,state,expires_at,configuration_revision)
        VALUES(media_id,profile,item_kind,mime,original_bytes,replace_target,'pending',
          statement_timestamp()+make_interval(secs=>(policy->>'uploadSeconds')::integer),configuration_revision)
        RETURNING * INTO media;
    END IF;
  ELSIF action='reorder' THEN
    positions := params->'order';
    IF jsonb_typeof(positions) IS DISTINCT FROM 'array' OR jsonb_typeof(params->'expectedOrder') IS DISTINCT FROM 'array'
      THEN RETURN '{"outcome":"invalid"}'; END IF;
    SELECT coalesce(jsonb_agg(m.id ORDER BY m.position,m.id),'[]'::jsonb) INTO stored_order
      FROM ibeseech.profile_media m WHERE m.profile_id=profile AND m.kind='photo' AND m.state='review';
    IF stored_order<>positions AND stored_order IS DISTINCT FROM params->'expectedOrder'
      THEN RETURN '{"outcome":"conflict"}'; END IF;
    IF jsonb_array_length(positions)<>(SELECT count(*) FROM ibeseech.profile_media m WHERE m.profile_id=profile AND m.kind='photo' AND m.state='review')
      OR jsonb_array_length(positions)<>(SELECT count(DISTINCT value) FROM jsonb_array_elements_text(positions))
      OR EXISTS (SELECT FROM jsonb_array_elements_text(positions) e(value) WHERE NOT EXISTS (
        SELECT FROM ibeseech.profile_media m WHERE m.id::text=e.value AND m.profile_id=profile AND m.kind='photo' AND m.state='review'))
      THEN RETURN '{"outcome":"conflict"}'; END IF;
    UPDATE ibeseech.profile_media m SET position=e.ordinality-1
      FROM jsonb_array_elements_text(positions) WITH ORDINALITY AS e(value,ordinality)
      WHERE m.id::text=e.value AND m.profile_id=profile;
  ELSIF action<>'list' THEN
    IF media.id IS NULL THEN RETURN '{"outcome":"denied"}'; END IF;
    IF action='delete' THEN
      UPDATE ibeseech.profile_media m SET state='deleted' WHERE m.id=media.id RETURNING * INTO media;
    ELSIF action='preview' THEN
      IF media.state<>'review' THEN RETURN '{"outcome":"denied"}'; END IF;
    ELSIF action='grant' THEN
      IF media.state<>'pending' OR media.expires_at<=statement_timestamp() THEN RETURN '{"outcome":"conflict"}'; END IF;
    ELSIF action='claim' THEN
      IF media.state<>'review' THEN
        SELECT a.* INTO lease FROM ibeseech.profile_media_attempts a WHERE a.id=media.attempt_id;
        IF media.state NOT IN ('pending','processing') OR media.expires_at<=statement_timestamp()
          OR (media.state='processing' AND lease.deadline>statement_timestamp()) THEN RETURN '{"outcome":"conflict"}'; END IF;
        INSERT INTO ibeseech.profile_media_attempts VALUES(gen_random_uuid(),media.id,
          statement_timestamp()+make_interval(secs=>(selected_policy->>'attemptSeconds')::integer),false) RETURNING * INTO lease;
        UPDATE ibeseech.profile_media m SET state='processing',attempt_id=lease.id WHERE m.id=media.id RETURNING * INTO media;
      END IF;
    ELSE
      SELECT a.* INTO lease FROM ibeseech.profile_media_attempts a WHERE a.id=media.attempt_id;
      IF media.state<>'processing' OR params->>'attemptId' IS DISTINCT FROM lease.id::text
        OR lease.deadline<=statement_timestamp() THEN RETURN '{"outcome":"conflict"}'; END IF;
      IF action='complete' THEN
        IF EXISTS (SELECT FROM jsonb_each_text(params) p(k,v)
          WHERE p.k IN ('width','height','durationMs','bytes') AND p.v !~ '^[1-9][0-9]{0,7}$')
          THEN RETURN '{"outcome":"invalid"}'; END IF;
        output_bytes := (params->>'bytes')::integer;
        output_width := (params->>'width')::integer;
        output_height := (params->>'height')::integer;
        output_duration := (params->>'durationMs')::integer;
        max_side := (selected_policy->>(media.kind||'MaxSide'))::integer;
        short_side := (selected_policy->>(media.kind||'ShortSide'))::integer;
        IF output_bytes IS NULL OR output_bytes>(selected_policy->>(media.kind||'TargetMax'))::integer OR
          output_width IS NULL OR output_height IS NULL OR greatest(output_width,output_height)>max_side OR
          least(output_width,output_height)>short_side OR
          (media.kind='video' AND (output_duration IS NULL OR output_duration NOT BETWEEN (selected_policy->>'minDurationMs')::integer AND (selected_policy->>'maxDurationMs')::integer))
          OR (media.kind='photo' AND output_duration IS NOT NULL) THEN RETURN '{"outcome":"invalid"}'; END IF;
        IF media.replace_id IS NOT NULL THEN
          UPDATE ibeseech.profile_media m SET state='deleted' WHERE m.id=media.replace_id AND m.profile_id=profile AND m.state='review'
            RETURNING * INTO replacement;
        END IF;
        IF replacement.id IS NULL AND (SELECT count(*) FROM ibeseech.profile_media m
          WHERE m.profile_id=profile AND m.kind=media.kind AND m.state='review')>=
          (CASE media.kind WHEN 'photo' THEN (selected_policy->>'maxPhotos')::integer ELSE (selected_policy->>'maxVideos')::integer END)
          THEN RETURN '{"outcome":"conflict"}'; END IF;
        UPDATE ibeseech.profile_media m SET state='review',width=output_width,height=output_height,duration_ms=output_duration,
          processed_bytes=output_bytes,position=coalesce(replacement.position,(
            SELECT coalesce(max(p.position)+1,0) FROM ibeseech.profile_media p WHERE p.profile_id=profile AND p.kind=media.kind AND p.state='review'
          )) WHERE m.id=media.id RETURNING * INTO media;
      ELSE
        UPDATE ibeseech.profile_media m SET state=CASE action WHEN 'reject' THEN 'rejected' ELSE 'pending' END,attempt_id=NULL
          WHERE m.id=media.id RETURNING * INTO media;
      END IF;
    END IF;
  END IF;

  SELECT count(*) INTO eligible_photos FROM ibeseech.profile_media m WHERE m.profile_id=profile AND m.kind='photo' AND m.state='review';
  SELECT count(*) INTO eligible_videos FROM ibeseech.profile_media m WHERE m.profile_id=profile AND m.kind='video' AND m.state='review';
  SELECT EXISTS (SELECT FROM ibeseech.location_catalog c
    WHERE c.active AND c.version=expected_catalog
      AND ibeseech.location_evidence_view(profile,c.version,environment_name,statement_timestamp())->>'state'<>'unavailable')
    INTO usable_location;
  RETURN jsonb_build_object('outcome','ok','policy',policy,'reservationPolicy',selected_policy,'selected',to_jsonb(media),'photoCount',eligible_photos,
    'mediaComplete',eligible_photos>=(policy->>'minPhotos')::integer
      AND eligible_videos>=(policy->>'minVideos')::integer,'discoveryEligible',false,
    'eligibility',jsonb_build_object('ageEligible',true,'requiredProfileFieldsComplete',true,'currentLegalAcceptance',true,
      'usableDatingLocation',usable_location,'levelOneVerification','pending','finalProfileReview','pending'),
    'items',coalesce((SELECT jsonb_agg(jsonb_build_object('id',m.id,'kind',m.kind,'state',m.state,'position',m.position,
      'expiresAt',m.expires_at,'mime',m.original_mime,'bytes',m.declared_bytes) ORDER BY m.position NULLS LAST,m.created_at,m.id)
      FROM ibeseech.profile_media m WHERE m.profile_id=profile AND m.state<>'deleted'
      AND (m.state='review' OR m.expires_at>statement_timestamp())), '[]'::jsonb));
END
$$;

-- Keep the selective per-origin prefilter. Elapsed observation age is no longer an eligibility predicate.
CREATE OR REPLACE FUNCTION ibeseech.discovery_delivery(
  viewer_id uuid, session_id uuid, verified_digest text, request_environment text,
  filters jsonb, selected_slot integer, detail_id uuid, page_size integer, snapshot_id uuid, after_key bigint,
  expected_policy_revision integer, charge_query boolean
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  policy_revision integer := ibeseech.discovery_policy_current();
  policy jsonb := ibeseech.discovery_effective_policy(policy_revision);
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
  viewer_intentions text[];
  viewer_interests text[];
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
  IF NOT ibeseech.discovery_retention_request_ready() THEN
    RETURN CASE WHEN snapshot_id IS NULL THEN '{"outcome":"unavailable"}'::jsonb
      ELSE '{"outcome":"conflict"}'::jsonb END;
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
      ibeseech.onboarding_configuration_fields(ibeseech.onboarding_configuration_effective(viewer_id))),
      coalesce(v.shown,ibeseech.discovery_default_shown()),coalesce(v.results_identity_only,false),
      jsonb_build_array(pref.revision,geo.scope,v.revision,d.revision)
    INTO viewer_profile,viewer_answers,viewer_shown,viewer_results_identity_only,viewer_state
    FROM ibeseech.member_profiles p JOIN ibeseech.onboarding_drafts d ON d.profile_id=p.id
    LEFT JOIN ibeseech.member_profile_privacy v ON v.profile_id=p.id
    LEFT JOIN ibeseech.dating_preferences pref ON pref.profile_id=p.id
    CROSS JOIN LATERAL ibeseech.location_origin(p.id,request_environment,selected_slot) geo
    WHERE p.account_id=viewer_id;
  IF NOT FOUND THEN
    RETURN CASE WHEN snapshot_id IS NULL THEN '{"outcome":"unavailable"}'::jsonb
      ELSE '{"outcome":"conflict"}'::jsonb END;
  END IF;
  viewer_intentions := ibeseech.discovery_csv(viewer_answers->>'relationshipIntentions');
  viewer_interests := ibeseech.discovery_csv(viewer_answers->>'interests');
  IF detail_id IS NULL THEN
    query_scope := jsonb_build_array(request_environment,policy_revision,
      ibeseech.onboarding_configuration_current(),tier,origin,filters,page_size,viewer_state,viewer_level,viewer_test_assurance,viewer_results_identity_only);
    IF traversal IS NULL THEN
      traversal := gen_random_uuid();
      INSERT INTO ibeseech.discovery_page_snapshots VALUES
        (traversal,viewer_id,session_id,query_scope,statement_timestamp()+interval '5 minutes');
    ELSIF NOT EXISTS (SELECT FROM ibeseech.discovery_page_snapshots p
      WHERE p.id=traversal AND p.viewer_id=discovery_delivery.viewer_id
        AND p.session_id=discovery_delivery.session_id AND p.scope=query_scope
        AND p.expires_at>statement_timestamp())
    THEN RETURN '{"outcome":"conflict"}'; END IF;
  END IF;

  FOR item IN
    WITH viewer_geo AS MATERIALIZED (
      -- Resolve again in the candidate statement so a concurrently committed
      -- location or market change cannot be hidden by the earlier scope read.
      SELECT v.point,v.kind,v.fresh,ibeseech.discovery_radius_miles(viewer_profile) AS radius,
        l.accuracy_metres
      FROM ibeseech.location_origin(viewer_profile,request_environment,selected_slot) v
      JOIN ibeseech.location_resolution_input l ON l.profile_id=viewer_profile
    ), candidates AS MATERIALIZED (
      SELECT a.id AS member_id,p.id AS profile_id,d.answers,
        coalesce(v.shown,ibeseech.discovery_default_shown()) AS shown,
        coalesce(v.shown && ARRAY['online','recentlyActive'],false) AS shares_activity,
        coalesce(v.verified_only,false) AS verified_only,
        ibeseech.discovery_age(d.answers->>'birthDate') AS age_years
      FROM ibeseech.accounts a
      JOIN ibeseech.member_profiles p ON p.account_id=a.id
      JOIN ibeseech.onboarding_drafts d ON d.profile_id=p.id
      LEFT JOIN ibeseech.member_profile_privacy v ON v.profile_id=p.id
      LEFT JOIN ibeseech.dating_preferences pref ON pref.profile_id=p.id
      LEFT JOIN ibeseech.dating_preferences viewer_pref ON viewer_pref.profile_id=viewer_profile
      WHERE a.id<>viewer_id AND (detail_id IS NULL OR a.id=detail_id)
        AND a.lifecycle='ACTIVE' AND a.onboarding_completed_at<=statement_timestamp()
        AND coalesce(v.mode,'standard')='standard' AND NOT coalesce(v.paused,false)
        AND NOT EXISTS (SELECT FROM ibeseech.discovery_blocks b
          WHERE (b.blocker_id=viewer_id AND b.blocked_id=a.id)
             OR (b.blocker_id=a.id AND b.blocked_id=viewer_id))
        AND (discovery_delivery.snapshot_id IS NULL OR EXISTS (SELECT FROM ibeseech.discovery_page_keys k
          WHERE k.snapshot_id=traversal AND k.subject_id=a.id AND k.key>after_key))
        AND ibeseech.discovery_preference_accepts(viewer_answers->>'datingPreference',d.answers->>'sex')
        AND ibeseech.discovery_preference_accepts(d.answers->>'datingPreference',viewer_answers->>'sex')
        AND ((coalesce(viewer_pref.answers #>> '{modes,relationshipIntentions}','flexible')<>'required'
          AND coalesce(pref.answers #>> '{modes,relationshipIntentions}','flexible')<>'required')
          OR viewer_intentions && ibeseech.discovery_csv(d.answers->>'relationshipIntentions'))
        AND (NOT filters ? 'age' OR ibeseech.discovery_age(d.answers->>'birthDate')
          BETWEEN (filters->'age'->>0)::integer AND (filters->'age'->>1)::integer)
    ), nearby AS MATERIALIZED (
      -- Every effective subject origin must come from one of these points.
      -- A possible match still needs full live origin resolution and both radii.
      SELECT c.*
      FROM candidates c CROSS JOIN viewer_geo v
      JOIN ibeseech.location_resolution_input l ON l.profile_id=c.profile_id
      LEFT JOIN ibeseech.location_city_reference city ON (city.version,city.geoname_id)=(l.version,l.city_id)
      LEFT JOIN ibeseech.member_location_state state ON state.profile_id=c.profile_id
      WHERE v.radius IS NOT NULL
        AND (extensions.st_dwithin(v.point,l.precise_point,v.radius*1609.344)
          OR extensions.st_dwithin(v.point,coalesce(l.approximate_cell_point,l.coarse_point,city.center),v.radius*1609.344)
          OR extensions.st_dwithin(v.point,state.home_point,v.radius*1609.344)
          OR EXISTS (SELECT FROM ibeseech.discovery_selected_locations remote
            JOIN ibeseech.location_city_reference anchor
              ON (anchor.version,anchor.geoname_id)=(remote.version,remote.city_id)
            WHERE remote.profile_id=c.profile_id AND remote.slot=state.remote_slot
              AND extensions.st_dwithin(v.point,anchor.center,v.radius*1609.344)))
    ), geographic AS MATERIALIZED (
      SELECT c.*,geo.distance_metres,geo.remote_origin,v.radius AS viewer_radius
      FROM nearby c CROSS JOIN viewer_geo v
      CROSS JOIN LATERAL ibeseech.discovery_proximity_resolved(
        v.point,v.kind,v.fresh,v.radius,v.accuracy_metres,c.profile_id,request_environment) geo
      WHERE geo.within_radius
        AND (NOT geo.remote_origin OR (viewer_shown @> ARRAY['city'] AND c.shown @> ARRAY['city']))
    ), assured AS MATERIALIZED (
      SELECT g.*,ibeseech.verification_genuine_level(request_environment,g.member_id,statement_timestamp()) AS level
      FROM geographic g WHERE ibeseech.discovery_member_eligible(g.member_id,request_environment)
    ), cohort AS MATERIALIZED (
      SELECT a.*,a.level=0 AND ibeseech.verification_development_evidence(request_environment,a.member_id) AS test_active
      FROM assured a WHERE NOT viewer_results_identity_only OR a.level=2
    ), eligible AS MATERIALIZED (
      SELECT c.member_id,c.profile_id,
        -- Completed accounts always use the published onboarding revision.
        ibeseech.discovery_profile_answers(c.answers,
          (SELECT ibeseech.onboarding_configuration_fields(ibeseech.onboarding_configuration_current()))) AS answers,
        c.shown,c.distance_metres,c.remote_origin,c.viewer_radius,c.age_years,
        CASE WHEN filters ? 'minimumPhotos' THEN (SELECT count(*)::integer FROM ibeseech.profile_media m
          WHERE m.profile_id=c.profile_id AND m.kind='photo' AND m.state='review') END AS photo_count,
        c.level>=1 AS photo_verified,c.level=2 AS identity_verified,
        CASE WHEN c.shown @> ARRAY['online'] AND presence.online THEN 'online'
          WHEN c.shown @> ARRAY['recentlyActive'] AND NOT presence.online AND presence.recent
            THEN 'recently_active' END AS activity_status
      FROM cohort c
      LEFT JOIN LATERAL (
        SELECT * FROM ibeseech.member_presence_state(c.member_id,request_environment,
          (policy #>> '{presence,onlineTimeoutSeconds}')::integer,
          (policy #>> '{presence,recentlyActiveSeconds}')::integer)
        WHERE c.shares_activity
      ) presence ON true
      WHERE viewer_test_assurance=c.test_active
        AND ibeseech.discovery_verification_pair(
          CASE WHEN viewer_test_assurance THEN 1 ELSE viewer_level END,
          CASE WHEN c.test_active THEN 1 ELSE c.level END,c.verified_only)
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
            e.viewer_radius))) END +
        (policy #>> '{ranking,weights,intentions}')::double precision *
          CASE WHEN viewer_shown @> ARRAY['relationshipIntentions'] AND e.shown @> ARRAY['relationshipIntentions']
            THEN ibeseech.discovery_jaccard(viewer_intentions,
              ibeseech.discovery_csv(e.answers->>'relationshipIntentions')) ELSE 0.5 END +
        (policy #>> '{ranking,weights,interests}')::double precision *
          CASE WHEN viewer_shown @> ARRAY['interests'] AND e.shown @> ARRAY['interests']
            THEN ibeseech.discovery_jaccard(viewer_interests,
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
          THEN to_jsonb(ARRAY(SELECT unnest(viewer_interests)
            INTERSECT SELECT unnest(ibeseech.discovery_csv(item.answers->>'interests')))) END,
        'intentions',CASE WHEN item.shown @> ARRAY['relationshipIntentions']
          AND viewer_shown @> ARRAY['relationshipIntentions'] AND EXISTS (SELECT FROM jsonb_array_elements(policy->'highlights') h
            WHERE h->>'templateId'='sharedIntentions')
          THEN to_jsonb(ARRAY(SELECT unnest(viewer_intentions)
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

-- RT.4 may compare this protected key before and after a location mutation
-- inside the same account-serialized transaction. Read-time precision expiry,
-- market and entitlement changes will have their own reconciliation points.
-- This migration installs no event producer and writes no outbox record.
CREATE FUNCTION ibeseech.location_dating_transition_key(profile uuid, env text) RETURNS bytea
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT sha256(convert_to(jsonb_build_array(o.kind,o.market,
    encode(extensions.st_asbinary(o.point::extensions.geometry),'hex'))::text,'UTF8'))
  FROM ibeseech.location_origin(profile,env,NULL) o
$$;

REVOKE ALL ON FUNCTION ibeseech.location_dating_transition_key(uuid,text)
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;

COMMIT;
