BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'Discovery startup requires the dedicated migrator' USING ERRCODE = '42501';
  END IF;
END
$owner$;

CREATE TABLE ibeseech.discovery_startup_receipt (
  session_id uuid PRIMARY KEY REFERENCES ibeseech.account_sessions(id) ON DELETE CASCADE,
  ordinal integer NOT NULL CHECK (ordinal > 0),
  operation_id uuid,
  intent_digest bytea CHECK (octet_length(intent_digest) = 32),
  outcome text NOT NULL CHECK (outcome IN ('pending','page','empty','fallback_allowed','floor')),
  pending_xid xid8,
  query_started boolean NOT NULL DEFAULT false,
  resolve_only boolean NOT NULL DEFAULT false,
  snapshot_id uuid,
  first_key bigint CHECK (first_key > 0),
  selected_slot smallint CHECK (selected_slot BETWEEN 1 AND 10),
  has_more boolean NOT NULL DEFAULT false,
  policy_revision integer CHECK (policy_revision > 0),
  lease_id uuid,
  recover_until timestamptz CHECK (isfinite(recover_until)),
  CHECK ((outcome = 'pending') = (pending_xid IS NOT NULL)),
  CHECK ((outcome = 'floor') = (operation_id IS NULL AND intent_digest IS NULL)),
  CHECK ((operation_id IS NULL) = (intent_digest IS NULL)),
  CHECK (NOT resolve_only OR outcome = 'pending'),
  CHECK (NOT query_started OR outcome IN ('pending','page','empty')),
  CHECK (outcome NOT IN ('page','empty') OR (query_started AND snapshot_id IS NOT NULL AND policy_revision IS NOT NULL)),
  CHECK ((outcome IN ('page','empty','fallback_allowed')) = (recover_until IS NOT NULL)),
  CHECK (outcome IN ('pending','page','empty') OR (snapshot_id IS NULL AND first_key IS NULL AND policy_revision IS NULL AND lease_id IS NULL AND selected_slot IS NULL AND NOT has_more)),
  CHECK (outcome <> 'page' OR first_key IS NOT NULL),
  CHECK (outcome <> 'empty' OR (first_key IS NULL AND lease_id IS NULL AND NOT has_more)),
  CHECK (NOT has_more OR first_key IS NOT NULL)
);
CREATE INDEX discovery_startup_recovery_expiry ON ibeseech.discovery_startup_receipt(recover_until,session_id)
  WHERE recover_until IS NOT NULL;
ALTER TABLE ibeseech.discovery_startup_receipt ENABLE ROW LEVEL SECURITY;
ALTER TABLE ibeseech.discovery_startup_receipt FORCE ROW LEVEL SECURITY;
CREATE POLICY discovery_startup_owner ON ibeseech.discovery_startup_receipt TO ibeseech_migrator USING (true) WITH CHECK (true);
REVOKE ALL ON ibeseech.discovery_startup_receipt FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;

CREATE FUNCTION ibeseech.check_startup_finalized() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  IF EXISTS (SELECT FROM ibeseech.discovery_startup_receipt s
             WHERE s.session_id=NEW.session_id AND s.outcome='pending') THEN
    RAISE EXCEPTION 'Discovery startup claim did not reach a durable outcome' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END
$$;
CREATE CONSTRAINT TRIGGER discovery_startup_commit_guard AFTER INSERT OR UPDATE ON ibeseech.discovery_startup_receipt
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ibeseech.check_startup_finalized();

CREATE FUNCTION ibeseech.lock_startup_authority(viewer uuid, sid uuid, digest text, env text)
RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  IF viewer IS NULL OR sid IS NULL OR digest IS NULL OR env IS NULL OR env NOT IN ('local','development') THEN
    RETURN false;
  END IF;
  PERFORM ibeseech.lock_session_account(viewer);
  RETURN coalesce(ibeseech.rt_actor(sid,viewer,digest,env)>clock_timestamp(),false);
END
$$;

CREATE FUNCTION ibeseech.begin_discovery_startup(
  viewer uuid, sid uuid, digest text, env text, seq integer, operation uuid, intent bytea, mode text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE current ibeseech.discovery_startup_receipt; floor integer;
BEGIN
  IF NOT ibeseech.lock_startup_authority(viewer,sid,digest,env) THEN RETURN '{"outcome":"denied"}'; END IF;
  IF seq IS NULL OR seq<1 OR operation IS NULL OR octet_length(intent) IS DISTINCT FROM 32
    OR mode IS NULL OR mode NOT IN ('claim','inspect','abandon','fallback')
    THEN RETURN '{"outcome":"invalid"}'; END IF;
  SELECT * INTO current FROM ibeseech.discovery_startup_receipt s WHERE s.session_id=sid;
  floor := coalesce(current.ordinal,0);
  IF seq<floor OR (seq=floor AND current.outcome='floor') THEN
    RETURN jsonb_build_object('outcome','history_unavailable','ordinal',floor);
  ELSIF seq=floor THEN
    IF current.operation_id IS DISTINCT FROM operation OR current.intent_digest IS DISTINCT FROM intent THEN
      RETURN jsonb_build_object('outcome','sequence_conflict','ordinal',floor);
    END IF;
    IF current.outcome='pending' THEN
      RETURN jsonb_build_object('outcome','sequence_conflict','ordinal',floor);
    END IF;
    IF current.recover_until<=clock_timestamp() THEN
      RETURN jsonb_build_object('outcome','history_unavailable','ordinal',floor);
    END IF;
    RETURN jsonb_build_object('outcome',current.outcome,'ordinal',floor);
  ELSIF seq::bigint<>floor::bigint+1 THEN
    RETURN jsonb_build_object('outcome','sequence_conflict','ordinal',floor);
  ELSIF mode='inspect' THEN
    RETURN jsonb_build_object('outcome','uncommitted','ordinal',floor);
  END IF;
  INSERT INTO ibeseech.discovery_startup_receipt
    (session_id,ordinal,operation_id,intent_digest,outcome,pending_xid,resolve_only)
  VALUES (sid,seq,CASE WHEN mode<>'abandon' THEN operation END,CASE WHEN mode<>'abandon' THEN intent END,
    CASE WHEN mode='abandon' THEN 'floor' ELSE 'pending' END,
    CASE WHEN mode<>'abandon' THEN pg_current_xact_id() END,mode='fallback')
  ON CONFLICT (session_id) DO UPDATE SET
    ordinal=excluded.ordinal,operation_id=excluded.operation_id,intent_digest=excluded.intent_digest,
    outcome=excluded.outcome,pending_xid=excluded.pending_xid,resolve_only=excluded.resolve_only,query_started=false,
    snapshot_id=NULL,first_key=NULL,selected_slot=NULL,has_more=false,policy_revision=NULL,lease_id=NULL,recover_until=NULL;
  RETURN jsonb_build_object('outcome',CASE WHEN mode='abandon' THEN 'history_unavailable' ELSE 'claimed' END,'ordinal',seq);
END
$$;

CREATE FUNCTION ibeseech.discovery_delivery_internal(
  viewer_id uuid, session_id uuid, verified_digest text, request_environment text,
  filters jsonb, selected_slot integer, detail_id uuid, page_size integer, snapshot_id uuid, after_key bigint,
  expected_policy_revision integer, charge_query boolean, capture_receipt boolean, recovery_snapshot uuid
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
  already_delivered jsonb:=coalesce(nullif(current_setting('ibeseech.discovery_live_omit',true),''),'[]')::jsonb;
BEGIN
  IF request_environment IS NULL OR request_environment NOT IN ('local','development') OR filters IS NULL
    OR charge_query IS NULL OR (NOT charge_query AND detail_id IS NULL AND recovery_snapshot IS NULL)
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
    IF current_setting('ibeseech.discovery_live_read',true)='true' THEN
      RETURN '{"outcome":"retryable"}'::jsonb;
    END IF;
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
    IF NOT FOUND THEN RETURN jsonb_build_object('outcome','rate_limited','retryAfterSeconds',
      greatest(1,ceil(extract(epoch FROM window_time+make_interval(secs=>window_seconds)-statement_timestamp()))::integer)); END IF;
  END IF;
  -- Preserve the existing session idle bookkeeping. Presence never uses this value.
  IF detail_id IS NULL AND snapshot_id IS NULL
    AND current_setting('ibeseech.discovery_live_read',true) IS DISTINCT FROM 'true' THEN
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
  IF detail_id IS NULL OR recovery_snapshot IS NOT NULL THEN
    query_scope := jsonb_build_array(request_environment,policy_revision,
      ibeseech.onboarding_configuration_current(),tier,origin,filters,page_size,viewer_state,viewer_level,viewer_test_assurance,viewer_results_identity_only);
    IF already_delivered<>'[]'::jsonb THEN query_scope:=query_scope||jsonb_build_array(already_delivered); END IF;
  END IF;
  IF recovery_snapshot IS NOT NULL THEN
    IF NOT EXISTS (SELECT FROM ibeseech.discovery_page_snapshots p
      WHERE p.id=recovery_snapshot AND p.viewer_id=discovery_delivery_internal.viewer_id
        AND p.session_id=discovery_delivery_internal.session_id AND p.scope=query_scope
        AND p.expires_at>clock_timestamp())
      THEN RETURN '{"outcome":"conflict"}'; END IF;
    IF detail_id IS NULL THEN
      RETURN jsonb_build_object('outcome','ok','revision',policy_revision,'items','[]'::jsonb);
    END IF;
  END IF;
  IF detail_id IS NULL THEN
    IF traversal IS NULL THEN
      traversal := gen_random_uuid();
      INSERT INTO ibeseech.discovery_page_snapshots VALUES
        (traversal,viewer_id,session_id,query_scope,statement_timestamp()+interval '5 minutes');
    ELSIF NOT EXISTS (SELECT FROM ibeseech.discovery_page_snapshots p
      WHERE p.id=traversal AND p.viewer_id=discovery_delivery_internal.viewer_id
        AND p.session_id=discovery_delivery_internal.session_id AND p.scope=query_scope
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
        AND NOT (already_delivered ? a.id::text AND EXISTS (SELECT FROM ibeseech.discovery_exposure exposure
          WHERE exposure.viewer_id=discovery_delivery_internal.viewer_id AND exposure.subject_id=a.id
            AND exposure.shown_at>statement_timestamp()-interval '5 minutes'))
        AND coalesce(v.mode,'standard')='standard' AND NOT coalesce(v.paused,false)
        AND NOT EXISTS (SELECT FROM ibeseech.discovery_blocks b
          WHERE (b.blocker_id=viewer_id AND b.blocked_id=a.id)
             OR (b.blocker_id=a.id AND b.blocked_id=viewer_id))
        AND (discovery_delivery_internal.snapshot_id IS NULL OR EXISTS (SELECT FROM ibeseech.discovery_page_keys k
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
      FROM filtered e WHERE detail_id IS NULL AND discovery_delivery_internal.snapshot_id IS NULL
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
  IF snapshot_id IS NULL AND (detail_id IS NULL OR current_setting('ibeseech.discovery_live_read',true)='true') THEN
    UPDATE ibeseech.rt_connection c
    SET discovery_slot=selected_slot,discovery_scope_generation=c.generation
    WHERE c.session_id=discovery_delivery_internal.session_id AND c.environment=request_environment
      AND c.generation IS NOT NULL AND c.lease_until>statement_timestamp()
      AND (c.discovery_slot IS DISTINCT FROM selected_slot OR c.discovery_scope_generation IS DISTINCT FROM c.generation);
  END IF;
  RETURN jsonb_build_object('outcome','ok','revision',policy_revision,'items',items,
    'hasMore',more,'snapshotId',CASE WHEN more THEN traversal END,
    'nextKey',CASE WHEN more THEN last_key END) || CASE WHEN capture_receipt THEN jsonb_build_object('receiptSnapshot',traversal,'receiptKey',last_key) ELSE '{}'::jsonb END;
END
$$;

-- Existing entry points continue through the original signature and response.
CREATE OR REPLACE FUNCTION ibeseech.discovery_delivery(
  viewer_id uuid, session_id uuid, verified_digest text, request_environment text,
  filters jsonb, selected_slot integer, detail_id uuid, page_size integer, snapshot_id uuid, after_key bigint,
  expected_policy_revision integer, charge_query boolean
) RETURNS jsonb LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT ibeseech.discovery_delivery_internal(viewer_id,session_id,verified_digest,request_environment,
    filters,selected_slot,detail_id,page_size,snapshot_id,after_key,expected_policy_revision,charge_query,false,NULL)
$$;

CREATE FUNCTION ibeseech.query_discovery_startup_page(
  viewer uuid, sid uuid, digest text, env text, seq integer, operation uuid, intent bytea,
  filters jsonb, slot integer, expected_revision integer
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE page jsonb; issued jsonb; first_photo uuid; final_outcome text;
BEGIN
  -- The xid-bound claim already owns the account lock. The protected page and
  -- grant routines independently recheck live authorization.
  UPDATE ibeseech.discovery_startup_receipt s SET query_started=true
    WHERE s.session_id=sid AND s.ordinal=seq AND s.operation_id=operation AND s.intent_digest=intent
      AND s.outcome='pending' AND s.pending_xid=pg_current_xact_id() AND NOT s.query_started AND NOT s.resolve_only;
  IF NOT FOUND THEN RETURN '{"outcome":"conflict"}'; END IF;

  page:=ibeseech.discovery_delivery_internal(viewer,sid,digest,env,filters,slot,NULL,1,NULL,NULL,expected_revision,true,true,NULL);
  IF page->>'outcome' IS DISTINCT FROM 'ok' THEN RETURN page; END IF;
  SELECT (item->>'id')::uuid INTO first_photo
    FROM jsonb_array_elements(coalesce(page#>'{items,0,media}','[]'::jsonb)) WITH ORDINALITY photos(item,position)
    WHERE item->>'kind'='photo' ORDER BY position LIMIT 1;
  IF first_photo IS NOT NULL THEN
    issued:=ibeseech.discovery_media_issue(viewer,sid,digest,env,(page#>>'{items,0,id}')::uuid,first_photo,slot);
    IF issued->>'outcome' IS DISTINCT FROM 'ok' THEN RETURN '{"outcome":"conflict"}'; END IF;
  END IF;
  UPDATE ibeseech.discovery_startup_receipt s SET snapshot_id=(page->>'receiptSnapshot')::uuid,
    first_key=(page->>'receiptKey')::bigint,selected_slot=slot,has_more=(page->>'hasMore')::boolean,
    policy_revision=(page->>'revision')::integer,lease_id=(issued->>'leaseId')::uuid
    WHERE s.session_id=sid;
  final_outcome:=ibeseech.finish_discovery_startup(viewer,sid,digest,env,seq,operation,intent);
  IF final_outcome NOT IN ('page','empty') THEN RETURN jsonb_build_object('outcome',final_outcome); END IF;
  RETURN page - ARRAY['receiptSnapshot','receiptKey'] ||
    jsonb_build_object('receiptOutcome',final_outcome,'snapshotExpiresAt',(
      SELECT expires_at FROM ibeseech.discovery_page_snapshots WHERE id=(page->>'receiptSnapshot')::uuid
    ),'grant',(
      SELECT jsonb_build_object('id',l.media_id,'leaseId',l.id,'expiresAt',l.expires_at)
      FROM ibeseech.discovery_media_leases l WHERE l.id=(issued->>'leaseId')::uuid
    ));
END
$$;

CREATE FUNCTION ibeseech.finish_discovery_startup(
  viewer uuid, sid uuid, digest text, env text, seq integer, operation uuid, intent bytea
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE claim ibeseech.discovery_startup_receipt; expiry timestamptz; result text;
BEGIN
  IF NOT ibeseech.lock_startup_authority(viewer,sid,digest,env) THEN RETURN 'denied'; END IF;
  SELECT * INTO claim FROM ibeseech.discovery_startup_receipt s
    WHERE s.session_id=sid AND s.ordinal=seq AND s.operation_id=operation AND s.intent_digest=intent
      AND s.outcome='pending' AND s.pending_xid=pg_current_xact_id();
  IF NOT FOUND THEN RETURN 'conflict'; END IF;

  IF claim.resolve_only AND NOT claim.query_started THEN
    result:='fallback_allowed';
    expiry:=clock_timestamp()+interval '5 minutes';
  ELSIF claim.query_started AND claim.policy_revision=ibeseech.discovery_policy_current() THEN
    SELECT s.expires_at INTO expiry FROM ibeseech.discovery_page_snapshots s
      WHERE s.id=claim.snapshot_id AND s.viewer_id=viewer AND s.session_id=sid AND s.expires_at>clock_timestamp();
    IF expiry IS NULL THEN RETURN 'conflict'; END IF;
    IF claim.first_key IS NULL THEN
      IF EXISTS (SELECT FROM ibeseech.discovery_page_keys k WHERE k.snapshot_id=claim.snapshot_id AND k.impressed)
        THEN RETURN 'conflict'; END IF;
      result:='empty';
    ELSE
      IF NOT EXISTS (
        SELECT FROM ibeseech.discovery_page_keys k WHERE k.snapshot_id=claim.snapshot_id
          AND k.key=claim.first_key AND k.impressed
          AND (claim.lease_id IS NULL OR EXISTS (
            SELECT FROM ibeseech.discovery_media_leases l
            WHERE l.id=claim.lease_id AND l.viewer_id=viewer AND l.session_id=sid AND l.environment=env
              AND l.subject_id=k.subject_id AND l.selected_slot IS NOT DISTINCT FROM claim.selected_slot
          ))
      ) THEN RETURN 'conflict'; END IF;
      result:='page';
    END IF;
  ELSE RETURN 'conflict';
  END IF;

  UPDATE ibeseech.discovery_startup_receipt s SET outcome=result,
    recover_until=least(expiry,clock_timestamp()+interval '5 minutes'),pending_xid=NULL,resolve_only=false
    WHERE s.session_id=sid;
  RETURN result;
END
$$;

CREATE FUNCTION ibeseech.recover_discovery_startup(
  viewer uuid, sid uuid, digest text, env text, seq integer, operation uuid, intent bytea,
  filters jsonb, slot integer, expected_revision integer
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE claim ibeseech.discovery_startup_receipt; subject uuid; page jsonb; lease ibeseech.discovery_media_leases;
DECLARE expiry timestamptz; result_grant jsonb;
BEGIN
  IF NOT ibeseech.lock_startup_authority(viewer,sid,digest,env) THEN RETURN '{"outcome":"denied"}'; END IF;
  SELECT * INTO claim FROM ibeseech.discovery_startup_receipt s
    WHERE s.session_id=sid AND s.ordinal=seq AND s.operation_id=operation AND s.intent_digest=intent
      AND s.outcome IN ('page','empty') AND s.recover_until>clock_timestamp();
  IF NOT FOUND OR claim.policy_revision IS DISTINCT FROM expected_revision OR claim.selected_slot IS DISTINCT FROM slot
    THEN RETURN '{"outcome":"history_unavailable"}'; END IF;

  IF claim.first_key IS NOT NULL THEN
    SELECT k.subject_id INTO subject FROM ibeseech.discovery_page_keys k
      WHERE k.snapshot_id=claim.snapshot_id AND k.key=claim.first_key AND k.impressed;
    IF subject IS NULL THEN RETURN '{"outcome":"history_unavailable"}'; END IF;
  END IF;
  page:=ibeseech.discovery_delivery_internal(viewer,sid,digest,env,filters,slot,subject,1,NULL,NULL,
    expected_revision,false,false,claim.snapshot_id);
  IF page->>'outcome' IS DISTINCT FROM 'ok'
    OR (claim.outcome='page' AND jsonb_array_length(page->'items')<>1)
    THEN RETURN '{"outcome":"history_unavailable"}'; END IF;
  SELECT s.expires_at INTO expiry FROM ibeseech.discovery_page_snapshots s
    WHERE s.id=claim.snapshot_id AND s.expires_at>clock_timestamp();
  IF expiry IS NULL THEN RETURN '{"outcome":"history_unavailable"}'; END IF;
  IF claim.lease_id IS NOT NULL THEN
    SELECT * INTO lease FROM ibeseech.discovery_media_leases l WHERE l.id=claim.lease_id;
    IF lease.expires_at>clock_timestamp()
      AND EXISTS (SELECT FROM jsonb_array_elements(page#>'{items,0,media}') item WHERE item->>'id'=lease.media_id::text)
      AND ibeseech.discovery_media_redeem(viewer,sid,digest,env,claim.lease_id)->>'outcome'='ok'
    THEN
      result_grant:=jsonb_build_object('id',lease.media_id,'leaseId',lease.id,'expiresAt',lease.expires_at);
    END IF;
  END IF;
  RETURN page || jsonb_build_object('hasMore',claim.has_more,'snapshotId',CASE WHEN claim.has_more THEN claim.snapshot_id END,
    'nextKey',CASE WHEN claim.has_more THEN claim.first_key END,'snapshotExpiresAt',expiry,'grant',result_grant);
END
$$;

CREATE FUNCTION ibeseech.prune_discovery_startup_recovery()
RETURNS TABLE(outcome text,oldest_eligible_age_seconds integer,batch_saturated boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE cleared integer; cutoff timestamptz:=clock_timestamp();
BEGIN
  WITH due AS (
    SELECT s.session_id FROM ibeseech.discovery_startup_receipt s WHERE s.recover_until<=cutoff
    ORDER BY s.recover_until,s.session_id LIMIT 50 FOR UPDATE SKIP LOCKED
  )
  UPDATE ibeseech.discovery_startup_receipt s SET outcome='floor',operation_id=NULL,intent_digest=NULL,query_started=false,
    snapshot_id=NULL,first_key=NULL,selected_slot=NULL,has_more=false,policy_revision=NULL,lease_id=NULL,recover_until=NULL
  FROM due WHERE s.session_id=due.session_id;
  GET DIAGNOSTICS cleared=ROW_COUNT;
  RETURN QUERY SELECT 'ok'::text,(SELECT greatest(0,extract(epoch FROM cutoff-min(s.recover_until)))::integer
    FROM ibeseech.discovery_startup_receipt s WHERE s.recover_until<=cutoff),cleared=50;
END
$$;

REVOKE ALL ON FUNCTION ibeseech.check_startup_finalized(),ibeseech.lock_startup_authority(uuid,uuid,text,text),
  ibeseech.discovery_delivery_internal(uuid,uuid,text,text,jsonb,integer,uuid,integer,uuid,bigint,integer,boolean,boolean,uuid),
  ibeseech.begin_discovery_startup(uuid,uuid,text,text,integer,uuid,bytea,text),
  ibeseech.query_discovery_startup_page(uuid,uuid,text,text,integer,uuid,bytea,jsonb,integer,integer),
  ibeseech.finish_discovery_startup(uuid,uuid,text,text,integer,uuid,bytea),
  ibeseech.recover_discovery_startup(uuid,uuid,text,text,integer,uuid,bytea,jsonb,integer,integer),
  ibeseech.prune_discovery_startup_recovery() FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.begin_discovery_startup(uuid,uuid,text,text,integer,uuid,bytea,text),
  ibeseech.query_discovery_startup_page(uuid,uuid,text,text,integer,uuid,bytea,jsonb,integer,integer),
  ibeseech.finish_discovery_startup(uuid,uuid,text,text,integer,uuid,bytea),
  ibeseech.recover_discovery_startup(uuid,uuid,text,text,integer,uuid,bytea,jsonb,integer,integer),
  ibeseech.prune_discovery_startup_recovery() TO ibeseech_runtime;

COMMIT;
