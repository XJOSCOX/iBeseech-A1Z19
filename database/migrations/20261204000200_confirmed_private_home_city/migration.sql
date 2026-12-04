BEGIN;

-- The member's confirmed city is private display metadata.
-- Keep the existing coarse Home anchor and Discovery city reference separate.
ALTER TABLE ibeseech.member_location_state
  ADD COLUMN home_confirmed_city_label text CHECK (
    home_confirmed_city_label IS NULL OR
    (home_point IS NOT NULL AND home_confirmed_at IS NOT NULL AND
      char_length(home_confirmed_city_label) BETWEEN 1 AND 160)
  );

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
      home_confirmed_city_label=CASE WHEN effective.city_id IS NOT NULL THEN effective.label END,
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
      home_confirmed_city_label=NULL,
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

CREATE OR REPLACE FUNCTION ibeseech.location_snapshot(profile uuid, catalog text, env text, base jsonb)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT jsonb_build_object(
    'policy',cfg.settings || jsonb_build_object('revision',cfg.revision,
      'foregroundMinutes',(cfg.settings->>'recentEvidenceMinutes')::integer/2),
    'current',ibeseech.location_evidence_view(profile,catalog,env,statement_timestamp())-'code'-'observedAt',
    'home',CASE WHEN s.home_point IS NOT NULL THEN jsonb_build_object(
      'area',coalesce(s.home_confirmed_city_label,city.label,
        ibeseech.location_home_area_label(s.home_version,s.home_market,s.home_point,s.home_uncertainty_metres),
        s.home_market),'regionCode',s.home_market,'confirmedAt',s.home_confirmed_at) END,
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

COMMIT;
