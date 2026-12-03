BEGIN;

-- Resolve a market only when a single reference intersects the uncertainty
-- area. The five-kilometre tolerance preserves coastal catalog recovery.
CREATE FUNCTION ibeseech.location_coarse_market(
  catalog text, point extensions.geography, accuracy_metres double precision
) RETURNS text LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE WHEN count(*)=1 THEN min(b.market_code) END
  FROM ibeseech.location_market_reference b
  WHERE b.version=catalog
    AND extensions.st_dwithin(b.boundary::extensions.geography,point,greatest(5000,accuracy_metres))
$$;

REVOKE ALL ON FUNCTION ibeseech.location_coarse_market(text,extensions.geography,double precision)
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;


CREATE OR REPLACE FUNCTION ibeseech.location_accept_observation(
  profile uuid, evidence_session uuid, catalog text, env text, payload jsonb,
  at_time timestamptz, capture_time timestamptz, protocol smallint, accuracy_metres double precision
) RETURNS text LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  selected_city integer;
  market text;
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
  point := extensions.st_setsrid(extensions.st_makepoint((lon+0.5)*0.02,(lat+0.5)*0.02),4326)::extensions.geography;
  market := ibeseech.location_coarse_market(catalog,point,accuracy_metres);
  IF market IS NULL THEN RETURN 'unavailable'; END IF;
  -- Use a city label only if the nearest reference is distinguishable from
  -- the next nearest city. The country is the label for an ambiguous area.
  SELECT CASE WHEN nearest.next_metres IS NULL OR nearest.next_metres-nearest.metres>2*greatest(3200,accuracy_metres)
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
  IF protocol=2 AND state.home_point IS NOT NULL AND state.home_version=catalog
    AND (cfg.settings->>'travelDetection')::boolean
    AND (cfg.travel_resumed_at IS NULL OR capture_time>=cfg.travel_resumed_at)
    AND ibeseech.location_is_fresh(protocol,capture_time,capture_time+interval '24 hours',
      (cfg.settings->>'foregroundMinutes')::integer,at_time) THEN
    distance_metres:=extensions.st_distance(state.home_point,point);
    uncertainty:=state.home_uncertainty_metres+greatest(accuracy_metres,3200);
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
    AND prior.proof_version=protocol AND prior.accuracy_metres=greatest(accuracy_metres,3200)
    AND extensions.st_dwithin(coalesce(prior.approximate_cell_point,prior.coarse_point,(
      SELECT c.center FROM ibeseech.location_city_reference c WHERE (c.version,c.geoname_id)=(prior.version,prior.city_id))),
      point,3200);
  IF same_area AND prior.observed_at>at_time-make_interval(mins=>(cfg.settings->>'foregroundMinutes')::integer)
    AND NOT trip_changed
  THEN RETURN 'ok'; END IF;

  INSERT INTO ibeseech.device_dating_location AS location(
    profile_id,version,city_id,region_code,observed_at,expires_at,precise_point,coarse_point,
    evidence_session,accepted_at,proof_version,accuracy_metres,approximate_cell_point
  ) VALUES (
    profile,catalog,selected_city,CASE WHEN selected_city IS NULL THEN market END,
    capture_time,capture_time+interval '24 hours',
    NULL,
    CASE WHEN selected_city IS NULL THEN
      CASE WHEN same_area THEN coalesce(prior.coarse_point,point) ELSE point END END,
    evidence_session,at_time,protocol,greatest(accuracy_metres,3200),
    CASE WHEN same_area THEN coalesce(prior.approximate_cell_point,point) ELSE point END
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

-- Retain the evidence row, timestamp, expiry and session. Only the prior
-- derived market survives until a new coarse observation can label the city.
UPDATE ibeseech.device_dating_location l
SET precise_point=NULL,accuracy_metres=greatest(l.accuracy_metres,3200),
  region_code=coalesce(l.region_code,(
    SELECT c.market_code FROM ibeseech.location_city_reference c
    WHERE (c.version,c.geoname_id)=(l.version,l.city_id)
  )),
  city_id=NULL,
  approximate_cell_point=extensions.st_setsrid(extensions.st_makepoint(
    (floor(extensions.st_x(l.precise_point::extensions.geometry)/0.02)+0.5)*0.02,
    (floor(extensions.st_y(l.precise_point::extensions.geometry)/0.02)+0.5)*0.02),4326)::extensions.geography
WHERE l.precise_point IS NOT NULL;

ALTER TABLE ibeseech.device_dating_location
  ADD CONSTRAINT device_dating_location_coarse_only CHECK (precise_point IS NULL);


CREATE OR REPLACE FUNCTION ibeseech.location_origin(profile uuid, env text, legacy_slot integer)
RETURNS TABLE(
  kind text,point extensions.geography, label text, market text,
  fresh boolean, current_label text, current_market text, scope jsonb, reason text
)
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  WITH evaluated AS (
    SELECT l.version,l.city_id,l.accuracy_metres,coalesce(city.market_code,l.region_code) AS device_market,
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
  ), qualified AS (
    SELECT e.* FROM evaluated e
    WHERE e.device_point IS NOT NULL AND (e.device_market=ibeseech.location_coarse_market(
      e.version,e.device_point,e.accuracy_metres)) IS TRUE
  ), chosen AS (
    SELECT e.*,CASE WHEN paid_point IS NOT NULL THEN 'remote'
      WHEN legacy_slot IS NOT NULL THEN NULL
      WHEN wants_home AND home_point IS NOT NULL AND home_version=version
        AND ibeseech.discovery_market_active(env,home_market) THEN 'home'
      WHEN device_point IS NOT NULL AND ibeseech.discovery_market_active(env,device_market) THEN 'current'
      END AS kind
    FROM qualified e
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

CREATE OR REPLACE FUNCTION ibeseech.location_choice(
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
    IF point IS NULL OR market IS DISTINCT FROM ibeseech.location_coarse_market(
      observation.version,point::extensions.geography,observation.accuracy_metres)
      THEN RETURN '{"outcome":"unavailable"}'; END IF;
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

CREATE OR REPLACE FUNCTION ibeseech.discovery_proximity(
  viewer_profile uuid, subject_profile uuid, request_environment text, selected_slot integer
) RETURNS TABLE(within_radius boolean, distance_metres double precision, remote_origin boolean)
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce(extensions.st_dwithin(v.point,s.point,
      least(ibeseech.discovery_radius_miles(viewer_profile),ibeseech.discovery_radius_miles(subject_profile))*1609.344)
      AND ibeseech.discovery_radius_miles(viewer_profile) IS NOT NULL
      AND ibeseech.discovery_radius_miles(subject_profile) IS NOT NULL,false),
    CASE WHEN v.kind='current' AND s.kind='current' AND v.fresh AND s.fresh
      THEN extensions.st_distance(v.point,s.point)
        + greatest(3200,(SELECT l.accuracy_metres FROM ibeseech.device_dating_location l WHERE l.profile_id=viewer_profile))
        + greatest(3200,(SELECT l.accuracy_metres FROM ibeseech.device_dating_location l WHERE l.profile_id=subject_profile))
      END,
    v.kind='remote' OR s.kind='remote'
  FROM ibeseech.location_origin(viewer_profile,request_environment,selected_slot) v
  CROSS JOIN ibeseech.location_origin(subject_profile,request_environment,NULL) s
$$;

CREATE OR REPLACE FUNCTION ibeseech.location_evidence_view(profile uuid, catalog text, env text, at_time timestamptz)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce((
    SELECT jsonb_build_object(
      'state',CASE WHEN ibeseech.location_is_fresh(l.proof_version,l.observed_at,l.expires_at,
        (p.settings->>'foregroundMinutes')::integer,at_time) THEN 'fresh' ELSE 'saved' END,
      'code',coalesce(c.geoname_id::text,'region:'||l.region_code),'label',coalesce(c.label,l.region_code),
      'regionCode',coalesce(c.market_code,l.region_code),'source','foreground',
      'ageSeconds',greatest(0,floor(extract(epoch FROM at_time-l.observed_at))),
      'observedAt',l.observed_at,'expiresAt',l.expires_at,
      'precision','approximate')
    FROM ibeseech.device_dating_location l
    LEFT JOIN ibeseech.location_city_reference c ON (c.version,c.geoname_id)=(l.version,l.city_id)
    CROSS JOIN ibeseech.location_policy(env) p
    WHERE l.profile_id=profile AND l.version=catalog AND l.expires_at>at_time
      AND coalesce(c.market_code,l.region_code)=ibeseech.location_coarse_market(l.version,
        coalesce(l.approximate_cell_point,l.coarse_point,c.center),l.accuracy_metres)
  ),'{"state":"unavailable"}'::jsonb)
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
    'preciseLocation',false,'location',device_city,'deviceCity',device_city,
    'challenge',proof->'challenge','automaticRefreshAfter',NULL,'usableDatingLocation',usable);
END
$$;

COMMIT;
