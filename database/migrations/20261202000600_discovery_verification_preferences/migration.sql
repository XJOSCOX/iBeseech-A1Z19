BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_catalog.pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'Discovery privacy preferences require the dedicated migration role' USING ERRCODE='42501';
  END IF;
END
$owner$;

ALTER TABLE ibeseech.member_profile_privacy
  ADD COLUMN results_identity_only boolean NOT NULL DEFAULT false;

-- All existing privacy API variants delegate to this function.
CREATE OR REPLACE FUNCTION ibeseech.profile_privacy_presence(
  owner_id uuid, session_id uuid, verified_digest text, environment_name text, change jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  base jsonb := ibeseech.onboarding_draft(owner_id,session_id,verified_digest,environment_name,1,NULL,NULL,NULL);
  allowed_fields text[] := ibeseech.profile_optional_visibility_fields();
  state ibeseech.member_profile_privacy;
  profile uuid;
  operation uuid;
  requested_mode text;
  requested_verified boolean;
  requested_results_identity_only boolean;
  requested_paused boolean;
  requested_shown text[];
  template jsonb;
BEGIN
  IF base->>'outcome'<>'ok' THEN RETURN base; END IF;
  SELECT id INTO profile FROM ibeseech.member_profiles WHERE account_id=owner_id;
  SELECT * INTO state FROM ibeseech.member_profile_privacy p WHERE p.profile_id=profile;
  IF change IS NOT NULL THEN
    IF profile IS NULL OR jsonb_typeof(change) IS DISTINCT FROM 'object' THEN RETURN '{"outcome":"invalid"}'; END IF;
    IF (SELECT count(*) FROM jsonb_object_keys(change))<>7+(change ? 'resultsIdentityOnly')::integer
      OR (change ? 'resultsIdentityOnly' AND jsonb_typeof(change->'resultsIdentityOnly') IS DISTINCT FROM 'boolean')
      OR change->'version' IS DISTINCT FROM '1'::jsonb
      OR jsonb_typeof(change->'revision') IS DISTINCT FROM 'number'
      OR coalesce(change->>'revision','') !~ '^[0-9]{1,10}$'
      OR coalesce(change->>'operationId','') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      OR coalesce(change->>'mode','') NOT IN ('standard','incognito','matches','event')
      OR jsonb_typeof(change->'verifiedOnly') IS DISTINCT FROM 'boolean'
      OR jsonb_typeof(change->'paused') IS DISTINCT FROM 'boolean'
      OR jsonb_typeof(change->'shown') IS DISTINCT FROM 'array'
      THEN RETURN '{"outcome":"invalid"}'; END IF;
    IF jsonb_array_length(change->'shown')>cardinality(allowed_fields) OR EXISTS (
      SELECT FROM jsonb_array_elements(change->'shown') e
      WHERE jsonb_typeof(e)<>'string' OR NOT ((e#>>'{}')=ANY(allowed_fields))
    ) THEN RETURN '{"outcome":"invalid"}'; END IF;
    SELECT coalesce(array_agg(DISTINCT value ORDER BY value),'{}') INTO requested_shown
      FROM jsonb_array_elements_text(change->'shown') e(value);
    operation := (change->>'operationId')::uuid;
    requested_mode := change->>'mode';
    requested_verified := (change->>'verifiedOnly')::boolean;
    -- Omission by Build 11 and other older clients preserves the outgoing choice.
    requested_results_identity_only := coalesce(
      (change->>'resultsIdentityOnly')::boolean,state.results_identity_only,false);
    requested_paused := (change->>'paused')::boolean;
    IF state.last_operation=operation THEN
      IF (requested_mode,requested_verified,requested_paused,requested_shown,requested_results_identity_only) IS DISTINCT FROM
        (state.mode,state.verified_only,state.paused,state.shown,state.results_identity_only)
        THEN RETURN '{"outcome":"conflict"}'; END IF;
    ELSE
      IF (change->>'revision')::bigint IS DISTINCT FROM coalesce(state.revision,0)::bigint OR
        coalesce(state.revision,0)>=2147483647 THEN RETURN '{"outcome":"conflict"}'; END IF;
      IF (requested_verified AND NOT coalesce(state.verified_only,false))
        OR (requested_results_identity_only AND NOT coalesce(state.results_identity_only,false)) THEN
        -- Serialize new opt-ins with changes to this member's existing genuine proof.
        PERFORM 1 FROM ibeseech.discovery_verification_evidence e
          JOIN ibeseech.verification_trusted_issuers i ON i.environment=e.environment AND i.id=e.trusted_issuer_id
          WHERE e.environment=environment_name AND e.account_id=owner_id AND e.issuer='validated_assurance'
          ORDER BY e.id FOR SHARE OF e,i;
        IF NOT coalesce(ibeseech.verification_account_in_environment(environment_name,owner_id),false)
          OR coalesce(ibeseech.verification_genuine_level(environment_name,owner_id,clock_timestamp()),0)<1
          THEN RETURN '{"outcome":"verification_required"}'; END IF;
      END IF;
      INSERT INTO ibeseech.member_profile_privacy(profile_id,version,revision,mode,verified_only,paused,shown,last_operation,
        results_identity_only) VALUES(profile,1,1,requested_mode,requested_verified,requested_paused,requested_shown,operation,
        requested_results_identity_only)
      ON CONFLICT (profile_id) DO UPDATE SET revision=member_profile_privacy.revision+1,mode=excluded.mode,
        verified_only=excluded.verified_only,paused=excluded.paused,shown=excluded.shown,last_operation=excluded.last_operation,
        results_identity_only=excluded.results_identity_only
      RETURNING * INTO state;
    END IF;
  END IF;
  template := ibeseech.profile_visible_fields(base->'answers',coalesce(state.shown,'{}'));
  RETURN jsonb_build_object('outcome','ok','version',1,'revision',coalesce(state.revision,0),
    'mode',coalesce(state.mode,'standard'),'verifiedOnly',coalesce(state.verified_only,false),
    'resultsIdentityOnly',coalesce(state.results_identity_only,false),
    'paused',coalesce(state.paused,false),'shown',coalesce(state.shown,'{}'),'optionalFields',allowed_fields,
    'preview',template,'publicationAvailable',false);
END
$$;

-- Retain the accepted delivery logic and apply the stored restriction before ranking.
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
  IF detail_id IS NULL THEN
    SELECT jsonb_build_array(pref.revision,l.version,l.observed_at,v.revision,d.revision)
      INTO viewer_state FROM ibeseech.member_profiles p
      JOIN ibeseech.dating_preferences pref ON pref.profile_id=p.id
      JOIN ibeseech.device_dating_location l ON l.profile_id=p.id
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
    'resultsIdentityOnly',coalesce((SELECT v.results_identity_only FROM ibeseech.member_profile_privacy v
      JOIN ibeseech.member_profiles p ON p.id=v.profile_id WHERE p.account_id=owner_id),false),
    'verificationLevel',ibeseech.verification_genuine_level(request_environment,owner_id,statement_timestamp()));
END
$$;

COMMIT;
