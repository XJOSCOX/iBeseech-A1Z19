BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_catalog.pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'Reciprocal Discovery requires the dedicated migration role' USING ERRCODE='42501';
  END IF;
END
$owner$;

-- Base eligibility. Assurance is resolved separately for each direction at delivery.

CREATE OR REPLACE FUNCTION ibeseech.discovery_member_eligible(member_id uuid, env text)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce(ibeseech.verification_account_in_environment(env,member_id) AND EXISTS (
    SELECT FROM ibeseech.accounts a
    JOIN ibeseech.member_profiles p ON p.account_id=a.id
    JOIN ibeseech.onboarding_drafts d ON d.profile_id=p.id
    JOIN ibeseech.device_dating_location l ON l.profile_id=p.id
    JOIN ibeseech.location_catalog c ON c.version=l.version AND c.active
    WHERE a.id=member_id AND a.lifecycle='ACTIVE'
      AND a.onboarding_completed_at IS NOT NULL
      AND a.onboarding_completed_at<=statement_timestamp()
      AND l.expires_at>statement_timestamp()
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

-- The incoming privacy switch is directional. The request's identityVerified
-- result filter is applied independently in the existing filter evaluator.
CREATE FUNCTION ibeseech.discovery_verification_pair(viewer_level integer, subject_level integer, subject_level_two_only boolean)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce(viewer_level IN (0,1,2) AND subject_level IN (0,1,2)
    AND (viewer_level=0)=(subject_level=0)
    AND (NOT subject_level_two_only OR viewer_level=2),false)
$$;

CREATE FUNCTION ibeseech.discovery_delivery(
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

  IF detail_id IS NULL THEN
    SELECT jsonb_build_array(pref.revision,l.version,l.observed_at,v.revision,d.revision)
      INTO viewer_state FROM ibeseech.member_profiles p
      JOIN ibeseech.dating_preferences pref ON pref.profile_id=p.id
      JOIN ibeseech.device_dating_location l ON l.profile_id=p.id
      JOIN ibeseech.onboarding_drafts d ON d.profile_id=p.id
      LEFT JOIN ibeseech.member_profile_privacy v ON v.profile_id=p.id
      WHERE p.id=viewer_profile;
    query_scope := jsonb_build_array(request_environment,policy_revision,
      ibeseech.onboarding_configuration_current(),tier,origin,filters,page_size,viewer_state,viewer_level,viewer_test_assurance);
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
      JOIN ibeseech.dating_preferences pref ON pref.profile_id=p.id
      JOIN ibeseech.dating_preferences viewer_pref ON viewer_pref.profile_id=viewer_profile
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
        AND viewer_test_assurance=test_assurance.active
        AND ibeseech.discovery_verification_pair(
          CASE WHEN viewer_test_assurance THEN 1 ELSE viewer_level END,
          CASE WHEN test_assurance.active THEN 1 ELSE assurance.level END,
          coalesce(v.verified_only,false))
        AND NOT EXISTS (SELECT FROM ibeseech.discovery_blocks b
          WHERE (b.blocker_id=viewer_id AND b.blocked_id=a.id)
             OR (b.blocker_id=a.id AND b.blocked_id=viewer_id))
        AND geo.within_radius
        AND (NOT geo.remote_origin OR coalesce(v.shown,ibeseech.discovery_default_shown()) @> ARRAY['city'])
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
        e.shown @> ARRAY['city','approximateDistance'],e.remote_origin) AS disclosed_band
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
            coalesce((SELECT (answers->>'radius')::integer FROM ibeseech.dating_preferences
              WHERE profile_id=viewer_profile),25)))) END +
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
        (SELECT c.label FROM ibeseech.device_dating_location l
          JOIN ibeseech.location_city_reference c ON (c.version,c.geoname_id)=(l.version,l.city_id)
          WHERE l.profile_id=item.profile_id AND l.expires_at>statement_timestamp()) END,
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

CREATE OR REPLACE FUNCTION ibeseech.discovery_query(
  viewer_id uuid, session_id uuid, verified_digest text, request_environment text,
  filters jsonb, selected_slot integer, detail_id uuid, page_size integer, snapshot_id uuid, after_key bigint,
  expected_policy_revision integer
) RETURNS jsonb LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT ibeseech.discovery_delivery(viewer_id,session_id,verified_digest,request_environment,
    filters,selected_slot,detail_id,page_size,snapshot_id,after_key,expected_policy_revision,true)
$$;

CREATE OR REPLACE FUNCTION ibeseech.discovery_capabilities(
  owner_id uuid, session_id uuid, verified_digest text, request_environment text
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
    'locationReady',ibeseech.discovery_member_eligible(owner_id,request_environment),
    'verificationLevel',ibeseech.verification_genuine_level(request_environment,owner_id,statement_timestamp()));
END
$$;

CREATE FUNCTION ibeseech.discovery_media_asset(
  viewer_id uuid, session_id uuid, verified_digest text, request_environment text,
  subject_id uuid, media_id uuid, selected_slot integer, charge_query boolean
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  result jsonb;
  asset ibeseech.profile_media;
BEGIN
  IF subject_id IS NULL OR media_id IS NULL THEN RETURN '{"outcome":"invalid"}'; END IF;
  result := ibeseech.discovery_delivery(viewer_id,session_id,verified_digest,request_environment,
    '{}'::jsonb,selected_slot,subject_id,1,NULL,NULL,NULL,charge_query);
  IF result->>'outcome'<>'ok' OR jsonb_array_length(result->'items')<>1
    OR NOT EXISTS (SELECT FROM jsonb_array_elements(result #> '{items,0,media}') item
      WHERE item->>'id'=media_id::text)
    THEN RETURN '{"outcome":"denied"}'; END IF;
  SELECT m.* INTO asset FROM ibeseech.profile_media m
    JOIN ibeseech.member_profiles p ON p.id=m.profile_id
    WHERE p.account_id=subject_id AND m.id=media_id AND m.state='review'
      AND m.attempt_id IS NOT NULL;
  IF asset.id IS NULL THEN RETURN '{"outcome":"denied"}'; END IF;
  RETURN jsonb_build_object('outcome','ok','id',asset.id,'accountId',subject_id,
    'kind',asset.kind,'attemptId',asset.attempt_id,'memberStorage',asset.member_storage);
END
$$;

-- No provider URL is handed to Discovery clients. A lease binds the asset
-- version, request context and current session, and every download rechecks delivery.
CREATE TABLE ibeseech.discovery_media_leases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  environment text NOT NULL CHECK (environment IN ('local','development')),
  viewer_id uuid NOT NULL REFERENCES ibeseech.accounts(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES ibeseech.account_sessions(id) ON DELETE CASCADE,
  subject_id uuid NOT NULL REFERENCES ibeseech.accounts(id) ON DELETE CASCADE,
  media_id uuid NOT NULL REFERENCES ibeseech.profile_media(id) ON DELETE CASCADE,
  attempt_id uuid NOT NULL,
  selected_slot integer,
  expires_at timestamptz NOT NULL CHECK (isfinite(expires_at))
);
CREATE INDEX discovery_media_lease_expiry_idx ON ibeseech.discovery_media_leases(expires_at);
ALTER TABLE ibeseech.discovery_media_leases ENABLE ROW LEVEL SECURITY;
ALTER TABLE ibeseech.discovery_media_leases FORCE ROW LEVEL SECURITY;
CREATE POLICY discovery_media_lease_owner ON ibeseech.discovery_media_leases
  TO ibeseech_migrator USING (true) WITH CHECK (true);
REVOKE ALL ON ibeseech.discovery_media_leases FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;

-- Keep the existing media authorization signature for the Build 11 transition.
CREATE OR REPLACE FUNCTION ibeseech.discovery_media_authorize(
  viewer_id uuid, session_id uuid, verified_digest text, request_environment text,
  subject_id uuid, media_id uuid, selected_slot integer
) RETURNS jsonb LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT ibeseech.discovery_media_asset(viewer_id,session_id,verified_digest,request_environment,
    subject_id,media_id,selected_slot,true)
$$;

CREATE FUNCTION ibeseech.discovery_media_issue(
  viewer uuid, member_session uuid, digest text, env text, subject uuid, media uuid, slot integer
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE asset jsonb; lease_id uuid;
BEGIN
  asset:=ibeseech.discovery_media_asset(viewer,member_session,digest,env,subject,media,slot,true);
  IF asset->>'outcome' IS DISTINCT FROM 'ok' THEN RETURN '{"outcome":"denied"}'; END IF;
  DELETE FROM ibeseech.discovery_media_leases WHERE expires_at<=statement_timestamp();
  INSERT INTO ibeseech.discovery_media_leases(environment,viewer_id,session_id,subject_id,media_id,attempt_id,
    selected_slot,expires_at) VALUES (env,viewer,member_session,subject,media,(asset->>'attemptId')::uuid,
      slot,statement_timestamp()+interval '60 seconds') RETURNING id INTO lease_id;
  RETURN jsonb_build_object('outcome','ok','id',media,'leaseId',lease_id,'expiresInSeconds',60);
END
$$;

CREATE FUNCTION ibeseech.discovery_media_redeem(
  viewer uuid, member_session uuid, digest text, env text, lease_id uuid
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE lease ibeseech.discovery_media_leases; asset jsonb;
BEGIN
  SELECT * INTO lease FROM ibeseech.discovery_media_leases
    WHERE id=lease_id AND environment=env AND viewer_id=viewer AND session_id=member_session
      AND expires_at>clock_timestamp();
  IF lease.id IS NULL THEN RETURN '{"outcome":"denied"}'; END IF;
  asset:=ibeseech.discovery_media_asset(viewer,member_session,digest,env,lease.subject_id,lease.media_id,
    lease.selected_slot,false);
  IF asset->>'outcome' IS DISTINCT FROM 'ok' OR asset->>'attemptId' IS DISTINCT FROM lease.attempt_id::text
    OR lease.expires_at<=clock_timestamp()
  THEN RETURN '{"outcome":"denied"}'; END IF;
  RETURN asset;
END
$$;

REVOKE ALL ON FUNCTION
  ibeseech.discovery_verification_pair(integer,integer,boolean),
  ibeseech.discovery_delivery(uuid,uuid,text,text,jsonb,integer,uuid,integer,uuid,bigint,integer,boolean),
  ibeseech.discovery_media_asset(uuid,uuid,text,text,uuid,uuid,integer,boolean),
  ibeseech.discovery_media_issue(uuid,uuid,text,text,uuid,uuid,integer),
  ibeseech.discovery_media_redeem(uuid,uuid,text,text,uuid)
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION
  ibeseech.discovery_media_issue(uuid,uuid,text,text,uuid,uuid,integer),
  ibeseech.discovery_media_redeem(uuid,uuid,text,text,uuid) TO ibeseech_runtime;

COMMIT;
