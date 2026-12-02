BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN RAISE EXCEPTION 'Discovery query requires the dedicated migrator' USING ERRCODE='42501'; END IF;
END
$owner$;

-- The durable block interface is ready for P8. P7 never grants member writes.
CREATE TABLE ibeseech.discovery_blocks (
  blocker_id uuid NOT NULL REFERENCES ibeseech.accounts(id) ON DELETE RESTRICT,
  blocked_id uuid NOT NULL REFERENCES ibeseech.accounts(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (blocker_id,blocked_id),
  CHECK (blocker_id<>blocked_id)
);
CREATE INDEX discovery_blocks_reverse_idx ON ibeseech.discovery_blocks(blocked_id,blocker_id);
CREATE TABLE ibeseech.discovery_query_budget (
  account_id uuid NOT NULL REFERENCES ibeseech.accounts(id) ON DELETE RESTRICT,
  window_start timestamptz NOT NULL,
  requests integer NOT NULL CHECK (requests>0),
  PRIMARY KEY (account_id,window_start)
);
CREATE TABLE ibeseech.discovery_saved_filters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES ibeseech.member_profiles(id) ON DELETE RESTRICT,
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 40 AND label !~ '[[:cntrl:]]'),
  filters jsonb NOT NULL CHECK (jsonb_typeof(filters)='object' AND octet_length(filters::text)<=4096),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
CREATE UNIQUE INDEX discovery_saved_filter_name ON ibeseech.discovery_saved_filters(profile_id,lower(label));
-- Short-lived, private ordering for one paging traversal. Current eligibility
-- and projection are joined at delivery; the snapshot holds IDs and keys only.
CREATE UNLOGGED TABLE ibeseech.discovery_page_snapshots (
  id uuid PRIMARY KEY,
  viewer_id uuid NOT NULL,
  session_id uuid NOT NULL,
  scope jsonb NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX discovery_page_snapshot_expiry ON ibeseech.discovery_page_snapshots(expires_at);
CREATE UNLOGGED TABLE ibeseech.discovery_page_keys (
  snapshot_id uuid NOT NULL REFERENCES ibeseech.discovery_page_snapshots(id) ON DELETE CASCADE,
  key bigint NOT NULL,
  subject_id uuid NOT NULL,
  impressed boolean NOT NULL DEFAULT false,
  PRIMARY KEY (snapshot_id,key),
  UNIQUE (snapshot_id,subject_id)
);
DO $access$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['discovery_blocks','discovery_query_budget','discovery_saved_filters','discovery_page_snapshots','discovery_page_keys'] LOOP
    EXECUTE format('ALTER TABLE ibeseech.%I ENABLE ROW LEVEL SECURITY',relation);
    EXECUTE format('ALTER TABLE ibeseech.%I FORCE ROW LEVEL SECURITY',relation);
    EXECUTE format('REVOKE ALL ON ibeseech.%I FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime',relation);
    EXECUTE format('CREATE POLICY discovery_query_owner ON ibeseech.%I TO ibeseech_migrator USING (true) WITH CHECK (true)',relation);
  END LOOP;
END
$access$;

CREATE FUNCTION ibeseech.discovery_csv(value text) RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce(array_agg(DISTINCT btrim(item) ORDER BY btrim(item)) FILTER (WHERE btrim(item)<>''),'{}'::text[])
  FROM unnest(string_to_array(coalesce(value,''),',')) item
$$;
CREATE FUNCTION ibeseech.discovery_jaccard(left_values text[],right_values text[])
RETURNS double precision LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE WHEN cardinality(left_values)=0 OR cardinality(right_values)=0 THEN 0.5
    ELSE (SELECT count(*)::double precision FROM unnest(left_values) value WHERE value=ANY(right_values)) /
      (SELECT count(*)::double precision FROM (SELECT unnest(left_values) UNION SELECT unnest(right_values)) distinct_values)
    END
$$;
CREATE FUNCTION ibeseech.discovery_preference_accepts(preference text,category text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce(preference='both' OR (preference='men' AND category='man')
    OR (preference='women' AND category='woman'),false)
$$;
CREATE FUNCTION ibeseech.discovery_age(birth_text text)
RETURNS integer LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE WHEN ibeseech.discovery_adult(birth_text)
    THEN date_part('year',age((statement_timestamp() AT TIME ZONE 'UTC')::date,birth_text::date))::integer END
$$;

CREATE FUNCTION ibeseech.discovery_filter_field(filter_id text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE filter_id WHEN 'education' THEN 'educationLevel' WHEN 'occupation' THEN 'occupationCategory'
    WHEN 'datingCategory' THEN 'sex' ELSE filter_id END
$$;

-- The discovery revision owns tier availability and filter settings. Enabled
-- onboarding questions and their choices bound what discovery can search.
CREATE FUNCTION ibeseech.discovery_effective_policy(revision integer) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  WITH settings AS (SELECT ibeseech.discovery_policy(revision) AS policy),
  questions AS (
    SELECT f FROM jsonb_array_elements(
      ibeseech.onboarding_configuration_fields(ibeseech.onboarding_configuration_current())) f
  )
  SELECT jsonb_set(policy,'{filters}',(
    SELECT jsonb_agg(CASE
      WHEN x.f->>'filterId' IN ('age','distance','minimumPhotos','identityVerified','recentlyActive') THEN x.f
      ELSE x.f || jsonb_build_object('allowedValues', choices.valid,
        'enabled',x.f->'enabled'='true'::jsonb AND q.f IS NOT NULL
          AND (x.f->>'valueType'<>'selection' OR x.f->>'filterId'='hasBiography' OR choices.valid<>'[]'::jsonb)) END
      ORDER BY x.ordinal)
    FROM jsonb_array_elements(policy->'filters') WITH ORDINALITY x(f,ordinal)
    LEFT JOIN questions q ON q.f->>'key'=ibeseech.discovery_filter_field(
      CASE x.f->>'filterId' WHEN 'hasBiography' THEN 'biography' ELSE x.f->>'filterId' END)
    CROSS JOIN LATERAL (
      SELECT coalesce(jsonb_agg(choice ORDER BY position),'[]'::jsonb) AS valid
      FROM jsonb_array_elements_text(x.f->'allowedValues') WITH ORDINALITY v(choice,position)
      WHERE q.f->'options' ? choice
    ) choices
  )) FROM settings
$$;

-- Only enabled, still-valid answers participate in Discovery. Keep saved
-- answers in the member draft so disabling an optional field is reversible.
CREATE FUNCTION ibeseech.discovery_profile_answers(answer_set jsonb, policy_fields jsonb) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce(jsonb_object_agg(a.key,a.value),'{}'::jsonb)
  FROM jsonb_each(answer_set) a JOIN jsonb_array_elements(policy_fields) f ON f->>'key'=a.key
  WHERE jsonb_typeof(a.value)='string' AND ibeseech.onboarding_answer_format(f,a.value #>> '{}')
$$;

CREATE FUNCTION ibeseech.discovery_filter_match(
  filter_id text, selection jsonb, answers jsonb, shown text[],
  age_years integer, distance_band integer, photo_count integer,
  identity_verified boolean, recently_active boolean
) RETURNS boolean LANGUAGE plpgsql STABLE SET search_path=pg_catalog,pg_temp AS $$
DECLARE field_id text := ibeseech.discovery_filter_field(filter_id);
  answer text;
BEGIN
  IF filter_id='age' THEN
    RETURN jsonb_typeof(selection)='array' AND jsonb_array_length(selection)=2
      AND age_years BETWEEN (selection->>0)::integer AND (selection->>1)::integer;
  ELSIF filter_id='distance' THEN
    RETURN coalesce(distance_band<=selection::text::integer,false);
  ELSIF filter_id='minimumPhotos' THEN
    RETURN jsonb_typeof(selection)='number' AND photo_count>=selection::text::integer;
  ELSIF filter_id='identityVerified' THEN
    RETURN selection='true'::jsonb AND identity_verified;
  ELSIF filter_id='hasBiography' THEN
    RETURN selection='true'::jsonb AND shown @> ARRAY['biography']
      AND nullif(btrim(answers->>'biography'),'') IS NOT NULL;
  END IF;
  IF NOT shown @> ARRAY[field_id] THEN RETURN false; END IF;
  IF field_id='recentlyActive' THEN RETURN selection='true'::jsonb AND recently_active; END IF;
  IF field_id='height' THEN
    RETURN coalesce(substring(answers->>'height' FROM '^([1-9][0-9]{0,2}) cm$')::integer
      BETWEEN (selection->>0)::integer AND (selection->>1)::integer,false);
  END IF;
  answer := answers->>field_id;
  IF answer IS NULL THEN RETURN false; END IF;
  IF jsonb_typeof(selection)='string' THEN
    RETURN selection#>>'{}'=ANY(ibeseech.discovery_csv(answer));
  END IF;
  IF jsonb_typeof(selection)='array' THEN
    RETURN EXISTS (SELECT FROM jsonb_array_elements_text(selection) chosen
      WHERE chosen=ANY(ibeseech.discovery_csv(answer)));
  END IF;
  RETURN false;
END
$$;

CREATE FUNCTION ibeseech.discovery_filters_valid(filters jsonb,tier text,policy jsonb)
RETURNS boolean LANGUAGE plpgsql STABLE SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  field record;
  definition jsonb;
  item jsonb;
  low integer;
  high integer;
BEGIN
  IF filters IS NULL OR jsonb_typeof(filters)<>'object' OR octet_length(filters::text)>4096
    OR (SELECT count(*) FROM jsonb_each(filters))>12 THEN RETURN false; END IF;
  FOR field IN SELECT key,value FROM jsonb_each(filters) LOOP
    SELECT f INTO definition FROM jsonb_array_elements(policy->'filters') f
      WHERE f->>'filterId'=field.key AND f->'enabled'='true'::jsonb
        AND f->'allowedTiers' ? tier LIMIT 1;
    IF definition IS NULL OR octet_length(field.value::text)>512 THEN RETURN false; END IF;
    IF field.key IN ('age','height') THEN
      IF jsonb_typeof(field.value)<>'array' OR jsonb_array_length(field.value)<>2
        OR coalesce(field.value->>0,'') !~ '^[0-9]{2,3}$' OR coalesce(field.value->>1,'') !~ '^[0-9]{2,3}$'
        THEN RETURN false; END IF;
      low := (field.value->>0)::integer; high := (field.value->>1)::integer;
      IF (field.key='age' AND (low NOT BETWEEN 18 AND 120 OR high NOT BETWEEN low AND 120))
        OR (field.key='height' AND (low NOT BETWEEN 30 AND 300 OR high NOT BETWEEN low AND 300))
        THEN RETURN false; END IF;
    ELSIF field.key IN ('distance','minimumPhotos') THEN
      IF jsonb_typeof(field.value)<>'number' OR field.value::text !~ '^[0-9]{1,3}$'
        THEN RETURN false; END IF;
      low := field.value::text::integer;
      IF (field.key='distance' AND NOT (policy #> '{distance,bandsMiles}' @> to_jsonb(ARRAY[low])))
        OR (field.key='minimumPhotos' AND low NOT BETWEEN 2 AND 10)
        THEN RETURN false; END IF;
    ELSIF field.key IN ('identityVerified','hasBiography','recentlyActive') THEN
      IF field.value<>'true'::jsonb THEN RETURN false; END IF;
    ELSIF jsonb_typeof(field.value)='string' THEN
      IF NOT (definition->'allowedValues' ? (field.value #>> '{}')) THEN RETURN false; END IF;
    ELSIF jsonb_typeof(field.value)='array' THEN
      IF jsonb_array_length(field.value)=0 OR
        jsonb_array_length(field.value)>(definition->>'selectionLimit')::integer THEN RETURN false; END IF;
      FOR item IN SELECT value FROM jsonb_array_elements(field.value) LOOP
        IF jsonb_typeof(item)<>'string' OR NOT (definition->'allowedValues' ? (item #>> '{}'))
          THEN RETURN false; END IF;
      END LOOP;
    ELSE RETURN false;
    END IF;
  END LOOP;
  RETURN true;
END
$$;

CREATE FUNCTION ibeseech.discovery_saved_filter_command(
  owner_id uuid, session_id uuid, verified_digest text, request_environment text,
  action text, input jsonb
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  profile uuid;
  tier text;
  policy jsonb;
  maximum integer;
  filter_id uuid;
  result_id uuid;
  title text;
  denied constant jsonb := '{"outcome":"denied"}';
BEGIN
  IF request_environment NOT IN ('local','development') OR action NOT IN ('list','save','delete')
    OR jsonb_typeof(input)<>'object' OR octet_length(input::text)>5000
    THEN RETURN '{"outcome":"invalid"}'; END IF;
  PERFORM ibeseech.lock_session_account(owner_id);
  IF NOT EXISTS (
    SELECT FROM ibeseech.account_sessions s
    JOIN ibeseech.provider_identities i ON i.id=s.identity_id AND i.account_id=s.account_id
    CROSS JOIN LATERAL ibeseech.password_account_routing(request_environment,i.issuer,i.subject) r
    WHERE s.id=session_id AND s.account_id=owner_id AND r.account_id=owner_id
      AND r.routing IN ('dashboard_ready','member_eligible') AND s.environment=request_environment
      AND s.state='ACTIVE' AND s.access_digest=verified_digest
      AND least(s.expires_at,s.idle_deadline,s.absolute_deadline)>statement_timestamp()
      AND (s.refresh_until IS NULL OR s.refresh_until>statement_timestamp())
  ) THEN RETURN denied; END IF;
  SELECT id INTO profile FROM ibeseech.member_profiles WHERE account_id=owner_id;
  IF profile IS NULL THEN RETURN denied; END IF;
  policy:=ibeseech.discovery_effective_policy(ibeseech.discovery_policy_current());
  tier:=ibeseech.discovery_tier(owner_id,request_environment);
  maximum:=(policy #>> ARRAY['savedFilters',tier])::integer;
  IF action='list' THEN
    RETURN jsonb_build_object('outcome','ok','filters',coalesce((
      SELECT jsonb_agg(jsonb_build_object('id',f.id,'label',f.label,'filters',f.filters,
        'active',ibeseech.discovery_filters_valid(f.filters,tier,policy)) ORDER BY f.created_at DESC)
      FROM ibeseech.discovery_saved_filters f WHERE f.profile_id=profile),'[]'::jsonb));
  END IF;
  filter_id:=(input->>'id')::uuid;
  IF action='delete' THEN
    DELETE FROM ibeseech.discovery_saved_filters WHERE id=filter_id AND profile_id=profile;
    RETURN CASE WHEN FOUND THEN '{"outcome":"ok"}'::jsonb ELSE denied END;
  END IF;
  title:=btrim(input->>'label');
  IF filter_id IS NULL OR title IS NULL OR char_length(title) NOT BETWEEN 1 AND 40
    OR title ~ '[[:cntrl:]]' OR maximum IS NULL OR maximum<1
    OR NOT ibeseech.discovery_filters_valid(input->'filters',tier,policy)
    THEN RETURN '{"outcome":"invalid"}'; END IF;
  IF NOT EXISTS (SELECT FROM ibeseech.discovery_saved_filters WHERE id=filter_id AND profile_id=profile)
    AND (SELECT count(*) FROM ibeseech.discovery_saved_filters WHERE profile_id=profile)>=maximum
    THEN RETURN '{"outcome":"limit"}'; END IF;
  INSERT INTO ibeseech.discovery_saved_filters(id,profile_id,label,filters)
    VALUES(filter_id,profile,title,input->'filters')
    ON CONFLICT (id) DO UPDATE SET label=excluded.label,filters=excluded.filters,
      updated_at=statement_timestamp()
      WHERE discovery_saved_filters.profile_id=profile
    RETURNING id INTO result_id;
  IF result_id IS NULL THEN RETURN denied; END IF;
  RETURN jsonb_build_object('outcome','ok','id',result_id);
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range
  THEN RETURN '{"outcome":"invalid"}';
  WHEN unique_violation THEN RETURN '{"outcome":"conflict"}';
END
$$;

-- Public badges and the Level 2 filter require the real verification issuer.
-- Restricted Development attestations satisfy only the private Level 1 gate.
CREATE FUNCTION ibeseech.discovery_public_verified(member_id uuid, env text)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT EXISTS (SELECT FROM ibeseech.discovery_verification_evidence e
    WHERE e.account_id=member_id AND e.environment=env AND e.level='identity'
      AND e.issuer='p12' AND e.issued_at<=statement_timestamp()
      AND e.expires_at>statement_timestamp() AND e.revoked_at IS NULL)
$$;

-- Each request uses the same owner/session gate and policy. No protected table
-- is readable through the runtime role, and no private answer leaves projection.
CREATE FUNCTION ibeseech.discovery_query(
  viewer_id uuid, session_id uuid, verified_digest text, request_environment text,
  filters jsonb, selected_slot integer, detail_id uuid, page_size integer, snapshot_id uuid, after_key bigint,
  expected_policy_revision integer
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
BEGIN
  IF request_environment NOT IN ('local','development') OR filters IS NULL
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
  -- Explicit feed requests are meaningful member activity. Refresh, detail and
  -- media requests do not update it. Record at most once per UTC day.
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
      ibeseech.onboarding_configuration_current(),tier,origin,filters,page_size,viewer_state);
    DELETE FROM ibeseech.discovery_page_snapshots WHERE expires_at<=statement_timestamp();
    IF traversal IS NULL THEN
      traversal := gen_random_uuid();
      INSERT INTO ibeseech.discovery_page_snapshots VALUES
        (traversal,viewer_id,session_id,query_scope,statement_timestamp()+interval '5 minutes');
    ELSIF NOT EXISTS (SELECT FROM ibeseech.discovery_page_snapshots p
      WHERE p.id=traversal AND p.viewer_id=discovery_query.viewer_id
        AND p.session_id=discovery_query.session_id AND p.scope=query_scope)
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
        ibeseech.discovery_public_verified(a.id,request_environment) AS identity_verified,
        coalesce(v.shown @> ARRAY['recentlyActive'],false) AND EXISTS (
          SELECT FROM ibeseech.account_sessions active
          WHERE active.account_id=a.id AND active.environment=request_environment
            AND active.last_seen_at >= date_trunc('day',statement_timestamp(),'UTC')-interval '24 hours'
            AND active.last_seen_at <= statement_timestamp()
        ) AS recently_active
      FROM ibeseech.accounts a
      JOIN ibeseech.member_profiles p ON p.account_id=a.id
      JOIN ibeseech.onboarding_drafts d ON d.profile_id=p.id
      LEFT JOIN ibeseech.member_profile_privacy v ON v.profile_id=p.id
      JOIN ibeseech.dating_preferences pref ON pref.profile_id=p.id
      JOIN ibeseech.dating_preferences viewer_pref ON viewer_pref.profile_id=viewer_profile
      CROSS JOIN LATERAL ibeseech.discovery_proximity(viewer_profile,p.id,request_environment,selected_slot) geo
      WHERE a.id<>viewer_id AND (detail_id IS NULL OR a.id=detail_id)
        AND ibeseech.discovery_member_eligible(a.id,request_environment)
        AND coalesce(v.mode,'standard')='standard' AND NOT coalesce(v.paused,false)
        AND (NOT coalesce(v.verified_only,false)
          OR ibeseech.discovery_public_verified(viewer_id,request_environment))
        AND NOT EXISTS (SELECT FROM ibeseech.discovery_blocks b
          WHERE (b.blocker_id=viewer_id AND b.blocked_id=a.id)
             OR (b.blocker_id=a.id AND b.blocked_id=viewer_id))
        AND geo.within_radius
        AND (NOT geo.remote_origin OR coalesce(v.shown,ibeseech.discovery_default_shown()) @> ARRAY['city'])
        AND (discovery_query.snapshot_id IS NULL OR EXISTS (SELECT FROM ibeseech.discovery_page_keys k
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
          e.age_years,e.disclosed_band,e.photo_count,e.identity_verified,e.recently_active))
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
      FROM filtered e WHERE detail_id IS NULL AND discovery_query.snapshot_id IS NULL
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
      'recentlyActive',CASE WHEN item.recently_active THEN true END,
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

CREATE FUNCTION ibeseech.discovery_capabilities(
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
    'locationReady',ibeseech.discovery_member_eligible(owner_id,request_environment));
END
$$;

CREATE FUNCTION ibeseech.discovery_media_authorize(
  viewer_id uuid, session_id uuid, verified_digest text, request_environment text,
  subject_id uuid, media_id uuid, selected_slot integer
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  result jsonb;
  asset ibeseech.profile_media;
BEGIN
  IF subject_id IS NULL OR media_id IS NULL THEN RETURN '{"outcome":"invalid"}'; END IF;
  result := ibeseech.discovery_query(viewer_id,session_id,verified_digest,request_environment,
    '{}'::jsonb,selected_slot,subject_id,1,NULL,NULL,NULL);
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

REVOKE ALL ON FUNCTION ibeseech.discovery_csv(text),ibeseech.discovery_jaccard(text[],text[]),
  ibeseech.discovery_preference_accepts(text,text),ibeseech.discovery_age(text),
  ibeseech.discovery_filter_field(text),ibeseech.discovery_effective_policy(integer),
  ibeseech.discovery_profile_answers(jsonb,jsonb),
  ibeseech.discovery_filter_match(text,jsonb,jsonb,text[],integer,integer,integer,boolean,boolean),
  ibeseech.discovery_filters_valid(jsonb,text,jsonb),
  ibeseech.discovery_saved_filter_command(uuid,uuid,text,text,text,jsonb),
  ibeseech.discovery_public_verified(uuid,text),
  ibeseech.discovery_capabilities(uuid,uuid,text,text),
  ibeseech.discovery_media_authorize(uuid,uuid,text,text,uuid,uuid,integer),
  ibeseech.discovery_query(uuid,uuid,text,text,jsonb,integer,uuid,integer,uuid,bigint,integer)
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.discovery_query(uuid,uuid,text,text,jsonb,integer,uuid,integer,uuid,bigint,integer)
  TO ibeseech_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.discovery_capabilities(uuid,uuid,text,text)
  TO ibeseech_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.discovery_media_authorize(uuid,uuid,text,text,uuid,uuid,integer)
  TO ibeseech_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.discovery_saved_filter_command(uuid,uuid,text,text,text,jsonb)
  TO ibeseech_runtime;
COMMIT;
