BEGIN;

-- Keep the geography predicates shared with the existing direct proximity
-- boundary. The list resolves viewer inputs once in its live candidate query.
CREATE FUNCTION ibeseech.discovery_proximity_resolved(
  viewer_point extensions.geography, viewer_kind text, viewer_fresh boolean,
  viewer_radius integer, viewer_accuracy double precision, subject_profile uuid, request_environment text
) RETURNS TABLE(within_radius boolean, distance_metres double precision, remote_origin boolean)
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  WITH subject AS MATERIALIZED (
    SELECT s.point,s.kind,s.fresh,ibeseech.discovery_radius_miles(subject_profile) AS radius,l.accuracy_metres
    FROM ibeseech.location_origin(subject_profile,request_environment,NULL) s
    JOIN ibeseech.device_dating_location l ON l.profile_id=subject_profile
  )
  SELECT coalesce(extensions.st_dwithin(viewer_point,s.point,least(viewer_radius,s.radius)*1609.344)
    AND viewer_radius IS NOT NULL AND s.radius IS NOT NULL,false),
    CASE WHEN viewer_kind='current' AND s.kind='current' AND viewer_fresh AND s.fresh
      THEN extensions.st_distance(viewer_point,s.point)
        + greatest(3200,viewer_accuracy) + greatest(3200,s.accuracy_metres) END,
    viewer_kind='remote' OR s.kind='remote'
  FROM subject s
$$;

REVOKE ALL ON FUNCTION ibeseech.discovery_proximity_resolved(
  extensions.geography,text,boolean,integer,double precision,uuid,text
) FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;

CREATE OR REPLACE FUNCTION ibeseech.discovery_proximity(
  viewer_profile uuid, subject_profile uuid, request_environment text, selected_slot integer
) RETURNS TABLE(within_radius boolean, distance_metres double precision, remote_origin boolean)
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT g.* FROM ibeseech.location_origin(viewer_profile,request_environment,selected_slot) v
  JOIN ibeseech.device_dating_location l ON l.profile_id=viewer_profile
  CROSS JOIN LATERAL ibeseech.discovery_proximity_resolved(
    v.point,v.kind,v.fresh,ibeseech.discovery_radius_miles(viewer_profile),l.accuracy_metres,
    subject_profile,request_environment) g
$$;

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
    WITH viewer_geo AS MATERIALIZED (
      -- Resolve again in the candidate statement so a concurrently committed
      -- location or market change cannot be hidden by the earlier scope read.
      SELECT v.point,v.kind,v.fresh,ibeseech.discovery_radius_miles(viewer_profile) AS radius,
        l.accuracy_metres
      FROM ibeseech.location_origin(viewer_profile,request_environment,selected_slot) v
      JOIN ibeseech.device_dating_location l ON l.profile_id=viewer_profile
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
      JOIN ibeseech.device_dating_location l ON l.profile_id=c.profile_id
      LEFT JOIN ibeseech.location_city_reference city ON (city.version,city.geoname_id)=(l.version,l.city_id)
      LEFT JOIN ibeseech.member_location_state state ON state.profile_id=c.profile_id
      WHERE l.expires_at>statement_timestamp() AND v.radius IS NOT NULL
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

COMMIT;
