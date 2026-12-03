BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_catalog.pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'D317 requires the dedicated migration role' USING ERRCODE='42501';
  END IF;
END
$owner$;

ALTER TABLE ibeseech.member_location_state
  ADD COLUMN last_automatic_refresh_at timestamptz,
  ADD COLUMN last_manual_refresh_at timestamptz,
  ADD COLUMN legacy_accepted_at timestamptz;

-- Older rows without a server receipt can supply observation age only.
INSERT INTO ibeseech.member_location_state AS state(profile_id,legacy_accepted_at)
SELECT profile_id,accepted_at FROM ibeseech.device_dating_location WHERE accepted_at IS NOT NULL
ON CONFLICT(profile_id) DO UPDATE SET legacy_accepted_at=excluded.legacy_accepted_at;

ALTER TABLE ibeseech.location_challenges
  ADD COLUMN refresh_intent text CHECK (refresh_intent IN ('automatic','manual')),
  ADD COLUMN observation_protocol smallint NOT NULL DEFAULT 2 CHECK (observation_protocol IN (1,2,3));

ALTER TABLE ibeseech.device_dating_location
  DROP CONSTRAINT device_dating_location_coarse_only,
  ADD CONSTRAINT device_dating_location_scoped_precision CHECK (
    precise_point IS NULL OR (evidence_session IS NOT NULL AND approximate_cell_point IS NOT NULL
      AND accepted_at IS NOT NULL AND coalesce(proof_version=2,false))
  );

-- Normalize historical policy revisions on read. A historical rollback preserves
-- the prior global cold-launch choice and picks up the new defaults.
CREATE FUNCTION ibeseech.location_policy_refresh_defaults(cfg jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT jsonb_build_object(
    'acquisitionSeconds',30,'recoveryRetries',2,
    'recentEvidenceMinutes',2*coalesce((cfg->>'foregroundMinutes')::integer,15),
    'membershipRefresh',(
      SELECT jsonb_object_agg(tier,jsonb_build_object(
        'automatic',coalesce(cfg->'coldLaunch','true'::jsonb),'manual',true,
        'unlimited',tier<>'free','shared',tier='free',
        'automaticMinutes',60,'manualMinutes',60))
      FROM unnest(ARRAY['free','gold','platinum']) AS t(tier)
    )) || (cfg-'foregroundMinutes')
$$;

CREATE FUNCTION ibeseech.location_refresh_gate(
  profile uuid, env text, catalog text, intent text, at_time timestamptz
) RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  WITH inputs AS (
    SELECT cfg.settings #> ARRAY['membershipRefresh',coalesce(ibeseech.discovery_tier(p.account_id,env),'free')] AS rule,
      s.last_automatic_refresh_at AS automatic_at, s.last_manual_refresh_at AS manual_at,
      ibeseech.location_evidence_view(profile,catalog,env,at_time)->>'state'='unavailable' AS recovery
    FROM ibeseech.member_profiles p CROSS JOIN ibeseech.location_policy(env) cfg
    LEFT JOIN ibeseech.member_location_state s ON s.profile_id=p.id
    WHERE p.id=profile
  ), limits AS (
    SELECT recovery, (rule->>intent)::boolean AS enabled, (rule->>'unlimited')::boolean AS unlimited,
      CASE WHEN (rule->>'shared')::boolean THEN greatest(automatic_at,manual_at)
        WHEN intent='automatic' THEN automatic_at ELSE manual_at END
        +make_interval(mins=>(rule->>(intent||'Minutes'))::integer) AS due_at
    FROM inputs
  )
  SELECT CASE
    WHEN recovery THEN '{"outcome":"ok","recovery":true}'::jsonb
    WHEN NOT enabled THEN '{"outcome":"refresh_disabled"}'::jsonb
    WHEN NOT unlimited AND due_at>at_time THEN jsonb_build_object(
      'outcome','refresh_limited','nextAvailableAt',due_at,
      'retryAfterSeconds',ceil(extract(epoch FROM due_at-at_time))::integer)
    ELSE '{"outcome":"ok"}'::jsonb END
  FROM limits
$$;

-- Fine input is reduced in the request to a 0.001-degree grid before storage.
-- A permanent coarser representative supports expiry and permission changes.
CREATE FUNCTION ibeseech.location_precision_deadline(
  evidence_expires_at timestamptz, evidence_session uuid, at_time timestamptz
) RETURNS timestamptz LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT deadline.value
  FROM ibeseech.account_sessions s
  CROSS JOIN LATERAL (SELECT least(evidence_expires_at,s.idle_deadline,s.absolute_deadline) AS value) deadline
  WHERE s.id=evidence_session AND s.state='ACTIVE' AND s.revoked_at IS NULL AND deadline.value>at_time
$$;

-- The existing recency policy limits GPS-derived confirmation and public
-- distance claims. It does not control usable evidence or refresh schedules.
CREATE FUNCTION ibeseech.location_is_recent(
  proof_version smallint, observed_at timestamptz, expires_at timestamptz,
  minutes integer, at_time timestamptz
) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce(proof_version IN (1,2) AND observed_at<=at_time AND
    least(expires_at,observed_at+make_interval(mins=>minutes))>at_time,false)
$$;

CREATE OR REPLACE FUNCTION ibeseech.location_policy_default() RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT ibeseech.location_policy_refresh_defaults('{"foregroundMinutes":15,"travelMiles":50,"coldLaunch":true,
    "travelDetection":true,"recoverableRetry":true,"defaultMode":"ask","backgroundTracking":false}'::jsonb)
$$;

CREATE OR REPLACE FUNCTION ibeseech.location_policy(request_environment text)
RETURNS TABLE(revision integer,settings jsonb,travel_epoch integer,travel_resumed_at timestamptz)
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce(p.revision,1),ibeseech.location_policy_refresh_defaults(coalesce(p.settings,ibeseech.location_policy_default())),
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
  prior ibeseech.device_dating_location;
  state ibeseech.member_location_state;
  cfg record;
  distance_metres double precision;
  uncertainty double precision;
  open_next boolean;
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
      DELETE FROM ibeseech.device_dating_location l WHERE l.profile_id=profile
        AND (l.evidence_session=session OR payload->>'reason'='member_clear');
    END IF;
    IF FOUND THEN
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

CREATE OR REPLACE FUNCTION ibeseech.location_snapshot(profile uuid, catalog text, env text, base jsonb)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT jsonb_build_object(
    'policy',cfg.settings || jsonb_build_object('revision',cfg.revision,
      'foregroundMinutes',(cfg.settings->>'recentEvidenceMinutes')::integer/2),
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
    CASE WHEN EXISTS(SELECT 1 FROM ibeseech.device_dating_location l WHERE l.profile_id=profile
      AND observation->>'regionCode'=ibeseech.location_coarse_market(l.version,l.approximate_cell_point,3200))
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
        FROM ibeseech.device_dating_location l WHERE l.profile_id=profile),'{}'::jsonb)));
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
    IF proof->>'outcome' IN ('refresh_limited','refresh_disabled') THEN
      proof:=jsonb_build_object('outcome','rate_limited','retryAfterSeconds',proof->'retryAfterSeconds');
    END IF;
    IF proof->>'outcome' NOT IN ('ok','rate_limited') THEN
      RETURN CASE WHEN proof->>'outcome' IN ('unavailable','challenge_expired')
        THEN '{"outcome":"invalid"}'::jsonb ELSE proof END;
    END IF;
  END IF;
  evidence:=ibeseech.location_evidence_view(profile,catalog,environment_name,statement_timestamp());
  usable:=evidence->>'state'<>'unavailable';
  IF usable THEN
    device_city:=evidence-ARRAY['state','ageSeconds'];
    IF evidence->>'precision'='precise' THEN
      device_city:=device_city||jsonb_build_object('precision','approximate','accuracyMetres',3200,
        'label',evidence->>'regionCode','code','region:'||(evidence->>'regionCode'));
    END IF;
    IF device_city->>'code' NOT LIKE 'region:%' THEN
      device_city:=device_city || '{"regionCode":null}'::jsonb;
    END IF;
    IF evidence->>'state'<>'fresh' THEN
      device_city:=device_city || '{"code":"saved-device","label":"Refresh to update","regionCode":null}'::jsonb;
    END IF;
  END IF;
  RETURN base || jsonb_build_object('syntheticLocation',false,'realLocation',catalog IS NOT NULL,
    'preciseLocation',false,'location',device_city,'deviceCity',device_city,
    'challenge',proof->'challenge','automaticRefreshAfter',proof->'retryAfterSeconds','usableDatingLocation',usable);
END
$$;


CREATE FUNCTION ibeseech.location_effective_observation(profile uuid, at_time timestamptz)
RETURNS TABLE(point extensions.geography, accuracy double precision, market text, label text, city_id integer, precise boolean)
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce(CASE WHEN q.active THEN l.precise_point END,l.approximate_cell_point,l.coarse_point,c.center),
    CASE WHEN q.active THEN l.accuracy_metres ELSE greatest(l.accuracy_metres,3200) END,
    coalesce(c.market_code,l.region_code),
    CASE WHEN l.precise_point IS NOT NULL AND NOT q.active THEN coalesce(c.market_code,l.region_code)
      ELSE coalesce(c.label,l.region_code) END,
    CASE WHEN l.precise_point IS NULL OR q.active THEN l.city_id END,
    q.active
  FROM ibeseech.device_dating_location l
  LEFT JOIN ibeseech.location_city_reference c ON (c.version,c.geoname_id)=(l.version,l.city_id)
  CROSS JOIN LATERAL (SELECT l.precise_point IS NOT NULL AND
    ibeseech.location_precision_deadline(l.expires_at,l.evidence_session,at_time) IS NOT NULL AS active) q
  WHERE l.profile_id=profile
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
    FROM ibeseech.device_dating_location l
    JOIN ibeseech.location_catalog cat ON cat.version=l.version AND cat.active
    CROSS JOIN LATERAL ibeseech.location_effective_observation(l.profile_id,statement_timestamp()) fix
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
      'recentUntil',CASE WHEN l.proof_version IN (1,2) THEN least(l.expires_at,
        l.observed_at+make_interval(mins=>(p.settings->>'recentEvidenceMinutes')::integer)) END,
      'precision',CASE WHEN fix.precise THEN 'precise' ELSE 'approximate' END,
      'accuracyMetres',ceil(fix.accuracy))
    FROM ibeseech.device_dating_location l
    CROSS JOIN LATERAL ibeseech.location_effective_observation(l.profile_id,at_time) fix
    CROSS JOIN ibeseech.location_policy(env) p
    WHERE l.profile_id=profile AND l.version=catalog AND l.expires_at>at_time
      AND fix.market=ibeseech.location_coarse_market(l.version,fix.point,fix.accuracy)
  ),'{"state":"unavailable"}'::jsonb)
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
  effective record;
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
      OR NOT ibeseech.location_is_recent(observation.proof_version,observation.observed_at,observation.expires_at,
      (cfg.settings->>'recentEvidenceMinutes')::integer,statement_timestamp()) THEN RETURN '{"outcome":"unavailable"}'; END IF;
    SELECT * INTO effective FROM ibeseech.location_effective_observation(profile,statement_timestamp());
    market:=effective.market;
    point:=effective.point::extensions.geometry;
    IF point IS NULL OR market IS DISTINCT FROM ibeseech.location_coarse_market(
      observation.version,point::extensions.geography,effective.accuracy)
      THEN RETURN '{"outcome":"unavailable"}'; END IF;
    -- Persist only the representative approximate cell, including when the
    -- qualifying Current observation was precise.
    home_anchor:=extensions.st_setsrid(extensions.st_makepoint(
      (floor(extensions.st_x(point)/0.02)+0.5)*0.02,
      (floor(extensions.st_y(point)/0.02)+0.5)*0.02),4326)::extensions.geography;
    UPDATE ibeseech.member_location_state s SET home_version=observation.version,home_city_id=CASE WHEN observation.precise_point IS NULL THEN effective.city_id END,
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

CREATE OR REPLACE FUNCTION ibeseech.location_policy_valid(cfg jsonb)
RETURNS boolean LANGUAGE plpgsql STABLE SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  footprint extensions.geometry;
  tier text;
  rule jsonb;
  footprint_span double precision;
BEGIN
  IF jsonb_typeof(cfg) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(cfg))<>10 OR
    jsonb_typeof(cfg->'acquisitionSeconds') IS DISTINCT FROM 'number' OR
    coalesce(cfg->>'acquisitionSeconds','') !~ '^(1[0-9]|2[0-9]|30)$' OR
    jsonb_typeof(cfg->'recoveryRetries') IS DISTINCT FROM 'number' OR
    coalesce(cfg->>'recoveryRetries','') !~ '^[0-2]$' OR
    jsonb_typeof(cfg->'membershipRefresh') IS DISTINCT FROM 'object' OR
    NOT (cfg ?& ARRAY['recentEvidenceMinutes','travelMiles','coldLaunch','travelDetection',
      'recoverableRetry','defaultMode','backgroundTracking']) OR
    cfg->'backgroundTracking' IS DISTINCT FROM 'false'::jsonb OR
    jsonb_typeof(cfg->'coldLaunch') IS DISTINCT FROM 'boolean' OR
    jsonb_typeof(cfg->'travelDetection') IS DISTINCT FROM 'boolean' OR
    jsonb_typeof(cfg->'recoverableRetry') IS DISTINCT FROM 'boolean' OR
    coalesce(cfg->>'defaultMode','') NOT IN ('ask','current','home') OR
    jsonb_typeof(cfg->'recentEvidenceMinutes') IS DISTINCT FROM 'number' OR
    jsonb_typeof(cfg->'travelMiles') IS DISTINCT FROM 'number' OR
    coalesce(cfg->>'recentEvidenceMinutes','') !~ '^[0-9]{1,3}$' OR
    coalesce(cfg->>'travelMiles','') !~ '^[0-9]{1,5}$'
    THEN RETURN false; END IF;
  IF (cfg->>'recentEvidenceMinutes')::integer NOT BETWEEN 10 AND 120
    OR (cfg->>'travelMiles')::integer<10 THEN RETURN false; END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(cfg->'membershipRefresh'))<>3 THEN RETURN false; END IF;
  FOREACH tier IN ARRAY ARRAY['free','gold','platinum'] LOOP
    rule:=cfg->'membershipRefresh'->tier;
    IF jsonb_typeof(rule) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
    IF (SELECT count(*) FROM jsonb_object_keys(rule))<>6 OR
      jsonb_typeof(rule->'automatic') IS DISTINCT FROM 'boolean' OR
      jsonb_typeof(rule->'manual') IS DISTINCT FROM 'boolean' OR
      jsonb_typeof(rule->'shared') IS DISTINCT FROM 'boolean' OR
      jsonb_typeof(rule->'unlimited') IS DISTINCT FROM 'boolean' OR
      jsonb_typeof(rule->'automaticMinutes') IS DISTINCT FROM 'number' OR
      jsonb_typeof(rule->'manualMinutes') IS DISTINCT FROM 'number' OR
      coalesce(rule->>'automaticMinutes','') !~ '^[0-9]{1,4}$' OR
      coalesce(rule->>'manualMinutes','') !~ '^[0-9]{1,4}$'
    THEN RETURN false; END IF;
    IF (rule->>'automaticMinutes')::integer NOT BETWEEN 1 AND 1440
      OR (rule->>'manualMinutes')::integer NOT BETWEEN 1 AND 1440 THEN RETURN false; END IF;
  END LOOP;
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

CREATE OR REPLACE FUNCTION ibeseech.staff_location_configuration(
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
    RETURN jsonb_build_object('ok',true,'revision',active.revision,'settings',active.settings, 'draft',CASE WHEN draft.environment IS NOT NULL THEN
        to_jsonb(draft)||jsonb_build_object('settings',ibeseech.location_policy_refresh_defaults(draft.settings)) END,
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
    SELECT ibeseech.location_policy_refresh_defaults(v.settings) INTO proposed FROM ibeseech.location_policy_versions v
      WHERE v.environment=env AND v.revision=source_rev;
  ELSE
    proposed:=coalesce(input->'settings',ibeseech.location_policy_refresh_defaults(draft.settings));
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
    proposed:=ibeseech.location_policy_refresh_defaults(draft.settings);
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


REVOKE ALL ON FUNCTION ibeseech.location_policy_refresh_defaults(jsonb),
  ibeseech.location_refresh_gate(uuid,text,text,text,timestamptz),
  ibeseech.location_precision_deadline(timestamptz,uuid,timestamptz),
  ibeseech.location_is_recent(smallint,timestamptz,timestamptz,integer,timestamptz),
  ibeseech.location_effective_observation(uuid,timestamptz)
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;

COMMIT;
