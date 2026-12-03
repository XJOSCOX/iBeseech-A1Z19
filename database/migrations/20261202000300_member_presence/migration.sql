BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN RAISE EXCEPTION 'Member presence requires the dedicated migrator' USING ERRCODE='42501'; END IF;
END
$owner$;

-- One mutable foreground lease per authenticated session. Retained heartbeats
-- are meaningful activity only while inside the published recent window.
CREATE TABLE ibeseech.member_presence (
  session_id uuid PRIMARY KEY REFERENCES ibeseech.account_sessions(id) ON DELETE CASCADE,
  heartbeat_at timestamptz NOT NULL,
  foreground boolean NOT NULL
);
ALTER TABLE ibeseech.member_presence ENABLE ROW LEVEL SECURITY;
ALTER TABLE ibeseech.member_presence FORCE ROW LEVEL SECURITY;
CREATE POLICY member_presence_migrator ON ibeseech.member_presence TO ibeseech_migrator USING (true) WITH CHECK (true);
REVOKE ALL ON ibeseech.member_presence FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;

CREATE FUNCTION ibeseech.discovery_presence_defaults() RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT '{"heartbeatSeconds":60,"onlineTimeoutSeconds":120,"recentlyActiveSeconds":1800}'::jsonb
$$;

CREATE FUNCTION ibeseech.discovery_presence_settings_valid(settings jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  heartbeat integer;
  online_timeout integer;
  recent_timeout integer;
  key text;
BEGIN
  IF NOT ibeseech.discovery_same_keys(settings,ibeseech.discovery_presence_defaults()) THEN RETURN false; END IF;
  FOREACH key IN ARRAY ARRAY['heartbeatSeconds','onlineTimeoutSeconds','recentlyActiveSeconds'] LOOP
    IF jsonb_typeof(settings->key) IS DISTINCT FROM 'number'
      OR settings->>key !~ '^[0-9]{1,4}$' THEN RETURN false; END IF;
  END LOOP;
  heartbeat:=(settings->>'heartbeatSeconds')::integer;
  online_timeout:=(settings->>'onlineTimeoutSeconds')::integer;
  recent_timeout:=(settings->>'recentlyActiveSeconds')::integer;
  RETURN heartbeat BETWEEN 15 AND 120
    AND online_timeout BETWEEN greatest(45,2*heartbeat) AND 300
    AND recent_timeout BETWEEN greatest(300,online_timeout+1) AND 3600;
END
$$;

-- Old publications and drafts remain readable, including when restored.
CREATE OR REPLACE FUNCTION ibeseech.discovery_policy(revision_number integer) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT jsonb_build_object('presence',ibeseech.discovery_presence_defaults()) || settings
  FROM ibeseech.discovery_policy_versions WHERE revision=revision_number
$$;

CREATE FUNCTION ibeseech.member_presence_state(member_id uuid, env text, online_seconds integer, recent_seconds integer)
RETURNS TABLE(online boolean,recent boolean)
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce(bool_or(p.foreground AND s.state='ACTIVE'
    AND least(s.expires_at,s.idle_deadline,s.absolute_deadline)>statement_timestamp()
    AND (s.refresh_until IS NULL OR s.refresh_until>statement_timestamp())
    AND p.heartbeat_at>statement_timestamp()-make_interval(secs=>online_seconds)),false),
    coalesce(bool_or(p.heartbeat_at>statement_timestamp()-make_interval(secs=>recent_seconds)),false)
  FROM ibeseech.account_sessions s JOIN ibeseech.member_presence p ON p.session_id=s.id
  WHERE s.account_id=member_id AND s.environment=env AND p.heartbeat_at<=statement_timestamp()
    AND p.heartbeat_at>statement_timestamp()-make_interval(secs=>recent_seconds)
$$;

CREATE FUNCTION ibeseech.member_presence_update(
  owner_id uuid, session_id uuid, verified_digest text, request_environment text, is_foreground boolean
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  policy jsonb := ibeseech.discovery_policy(ibeseech.discovery_policy_current())->'presence';
BEGIN
  IF request_environment NOT IN ('local','development') OR is_foreground IS NULL
    THEN RETURN '{"outcome":"denied"}'; END IF;
  PERFORM ibeseech.lock_session_account(owner_id);
  IF NOT EXISTS (
    SELECT FROM ibeseech.account_sessions s
    JOIN ibeseech.accounts a ON a.id=s.account_id AND a.lifecycle='ACTIVE'
    JOIN ibeseech.provider_identities i ON i.id=s.identity_id AND i.account_id=s.account_id
    CROSS JOIN LATERAL ibeseech.password_account_routing(request_environment,i.issuer,i.subject) r
    WHERE s.id=member_presence_update.session_id AND s.account_id=owner_id AND r.account_id=owner_id
      AND r.routing IN ('dashboard_ready','member_eligible')
      AND s.environment=request_environment AND s.state='ACTIVE' AND s.access_digest=verified_digest
      AND least(s.expires_at,s.idle_deadline,s.absolute_deadline)>statement_timestamp()
      AND (s.refresh_until IS NULL OR s.refresh_until>statement_timestamp())
  ) THEN RETURN '{"outcome":"denied"}'; END IF;

  IF is_foreground THEN
    INSERT INTO ibeseech.member_presence(session_id,heartbeat_at,foreground)
      VALUES(member_presence_update.session_id,statement_timestamp(),true)
    ON CONFLICT ON CONSTRAINT member_presence_pkey DO UPDATE
      SET heartbeat_at=EXCLUDED.heartbeat_at,foreground=true
      WHERE member_presence.heartbeat_at<=EXCLUDED.heartbeat_at
        AND (NOT member_presence.foreground OR member_presence.heartbeat_at
          <=EXCLUDED.heartbeat_at-interval '10 seconds');
  ELSE
    UPDATE ibeseech.member_presence p SET foreground=false
      WHERE p.session_id=member_presence_update.session_id AND p.foreground
        AND p.heartbeat_at<=statement_timestamp();
  END IF;
  RETURN jsonb_build_object('outcome','ok','heartbeatSeconds',policy->'heartbeatSeconds');
END
$$;

REVOKE ALL ON FUNCTION ibeseech.discovery_presence_defaults(),
  ibeseech.discovery_presence_settings_valid(jsonb),
  ibeseech.member_presence_state(uuid,text,integer,integer),
  ibeseech.member_presence_update(uuid,uuid,text,text,boolean)
FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.member_presence_update(uuid,uuid,text,text,boolean) TO ibeseech_runtime;

CREATE OR REPLACE FUNCTION ibeseech.profile_optional_visibility_fields() RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT ibeseech.discovery_default_shown() || ibeseech.discovery_new_visibility_fields() || ARRAY['online']
$$;

CREATE OR REPLACE FUNCTION ibeseech.profile_visible_fields(answers jsonb, shown text[]) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce(jsonb_object_agg(key,value),'{}') FROM jsonb_each(coalesce(answers,'{}')) answer(key,value)
  WHERE key='firstName' OR (key NOT IN ('sex','city','approximateDistance','recentlyActive','online') AND
    key=ANY(ibeseech.profile_optional_visibility_fields()) AND key=ANY(shown) AND
    (key<>'school' OR answers->>'educationLevel'=ANY(ibeseech.onboarding_school_levels())))
$$;

-- The previous Android catalog did not recognize the online option. Keep its
-- request and response shape and preserve the member's choice on legacy saves.
ALTER FUNCTION ibeseech.profile_privacy_full(uuid,uuid,text,text,jsonb) RENAME TO profile_privacy_presence;

CREATE FUNCTION ibeseech.profile_privacy_full(
  owner_id uuid, session_id uuid, verified_digest text, environment_name text, change jsonb
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  result jsonb;
BEGIN
  PERFORM ibeseech.lock_session_account(owner_id);
  IF change IS NOT NULL AND jsonb_typeof(change->'shown')='array' THEN
    IF (change->'shown') ? 'online' THEN RETURN '{"outcome":"invalid"}'; END IF;
    IF EXISTS (
      SELECT FROM ibeseech.member_profiles p JOIN ibeseech.member_profile_privacy v ON v.profile_id=p.id
      WHERE p.account_id=owner_id AND v.shown @> ARRAY['online']
    ) THEN
      change:=jsonb_set(change,'{shown}',change->'shown'||'["online"]'::jsonb);
    END IF;
  END IF;
  result:=ibeseech.profile_privacy_presence(owner_id,session_id,verified_digest,environment_name,change);
  IF result->>'outcome'='ok' THEN
    result:=jsonb_set(result,'{shown}',(result->'shown')-'online');
    result:=jsonb_set(result,'{optionalFields}',(result->'optionalFields')-'online');
  END IF;
  RETURN result;
END
$$;

REVOKE ALL ON FUNCTION ibeseech.profile_privacy_full(uuid,uuid,text,text,jsonb),
  ibeseech.profile_privacy_presence(uuid,uuid,text,text,jsonb)
FROM PUBLIC,ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.profile_privacy_full(uuid,uuid,text,text,jsonb),
  ibeseech.profile_privacy_presence(uuid,uuid,text,text,jsonb) TO ibeseech_runtime;

CREATE OR REPLACE FUNCTION ibeseech.discovery_policy_errors(proposed jsonb) RETURNS text[]
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  baseline jsonb := ibeseech.discovery_policy(1);
  errors text[] := '{}'::text[];
  weights jsonb;
  field jsonb;
  source jsonb;
  choice jsonb;
  ids text[] := '{}'::text[];
  value_id text;
  bands integer[] := '{}'::integer[];
  band integer;
  key_name text;
BEGIN
  IF proposed IS NULL OR jsonb_typeof(proposed)<>'object'
    OR octet_length(proposed::text)>30000 THEN RETURN ARRAY['settings']; END IF;
  IF NOT (proposed ? 'presence') THEN
    proposed:=proposed || jsonb_build_object('presence',ibeseech.discovery_presence_defaults());
  END IF;
  IF NOT ibeseech.discovery_presence_settings_valid(proposed->'presence')
    THEN errors:=array_append(errors,'presence'); END IF;
  IF NOT ibeseech.discovery_same_keys(proposed,baseline)
    OR (proposed->>'status' IS DISTINCT FROM 'enabled'
      AND proposed->>'status' IS DISTINCT FROM 'disabled')
    OR proposed->'algorithmVersion' IS DISTINCT FROM baseline->'algorithmVersion'
    OR NOT ibeseech.discovery_same_keys(proposed->'queryBudget',baseline->'queryBudget')
    OR NOT ibeseech.discovery_same_keys(proposed->'ranking',baseline->'ranking')
    OR NOT ibeseech.discovery_same_keys(proposed->'distance',baseline->'distance')
    OR NOT ibeseech.discovery_same_keys(proposed->'paging',baseline->'paging')
    OR NOT ibeseech.discovery_same_keys(proposed->'fairExposure',baseline->'fairExposure')
    OR NOT ibeseech.discovery_same_keys(proposed->'location',baseline->'location')
    OR NOT ibeseech.discovery_same_keys(proposed #> '{location,maxSelected}',baseline #> '{location,maxSelected}')
    OR NOT ibeseech.discovery_same_keys(proposed->'savedFilters',baseline->'savedFilters')
    OR NOT ibeseech.discovery_same_keys(proposed->'profile',baseline->'profile')
    THEN errors:=array_append(errors,'protected'); END IF;
  weights:=proposed #> '{ranking,weights}';
  IF NOT ibeseech.discovery_same_keys(weights,baseline #> '{ranking,weights}')
    THEN errors:=array_append(errors,'ranking');
  ELSE
    FOR key_name IN SELECT key FROM jsonb_object_keys(weights) key LOOP
      IF weights->>key_name !~ '^[0-9]{1,3}$' OR (weights->>key_name)::integer>100
        THEN errors:=array_append(errors,'ranking'); EXIT; END IF;
    END LOOP;
    IF (SELECT sum(value::integer) FROM jsonb_each_text(weights))<>100
      THEN errors:=array_append(errors,'ranking'); END IF;
    IF coalesce((weights->>'fairExposure')::integer,0)<1
      THEN errors:=array_append(errors,'ranking'); END IF;
  END IF;
  IF jsonb_typeof(proposed #> '{distance,bandsMiles}') IS DISTINCT FROM 'array'
    THEN errors:=array_append(errors,'distance');
  ELSE
    IF jsonb_array_length(proposed #> '{distance,bandsMiles}') NOT BETWEEN 1 AND 6
      THEN errors:=array_append(errors,'distance'); END IF;
    FOR value_id IN SELECT jsonb_array_elements_text(proposed #> '{distance,bandsMiles}') LOOP
      IF value_id !~ '^[0-9]{1,3}$' THEN errors:=array_append(errors,'distance'); EXIT; END IF;
      band:=value_id::integer;
      IF band<>ALL(ARRAY[5,10,25,50,100,200]) OR band=ANY(bands)
        OR (cardinality(bands)>0 AND band<=bands[cardinality(bands)])
        THEN errors:=array_append(errors,'distance'); EXIT; END IF;
      bands:=array_append(bands,band);
    END LOOP;
  END IF;
  IF proposed #>> '{distance,disclosureEpochHours}' IS NULL
    OR proposed #>> '{distance,disclosureEpochHours}' !~ '^[0-9]{2,3}$'
    OR (proposed #>> '{distance,disclosureEpochHours}')::integer NOT BETWEEN 24 AND 168
    THEN errors:=array_append(errors,'distance'); END IF;
  IF proposed #>> '{paging,defaultSize}' IS NULL
    OR proposed #>> '{paging,maxSize}' IS NULL
    OR proposed #>> '{paging,defaultSize}' !~ '^[0-9]{1,2}$'
    OR proposed #>> '{paging,maxSize}' !~ '^[0-9]{1,2}$'
    OR (proposed #>> '{paging,defaultSize}')::integer NOT BETWEEN 1 AND 20
    OR (proposed #>> '{paging,maxSize}')::integer NOT BETWEEN
      (proposed #>> '{paging,defaultSize}')::integer AND 20
    THEN errors:=array_append(errors,'paging'); END IF;
  IF proposed #>> '{fairExposure,windowHours}' IS NULL
    OR proposed #>> '{fairExposure,perCandidateCap}' IS NULL
    OR proposed #>> '{fairExposure,windowHours}' !~ '^[0-9]{1,3}$'
    OR proposed #>> '{fairExposure,perCandidateCap}' !~ '^[0-9]{1,2}$'
    OR (proposed #>> '{fairExposure,windowHours}')::integer NOT BETWEEN 1 AND 168
    OR (proposed #>> '{fairExposure,perCandidateCap}')::integer NOT BETWEEN 1 AND 20
    THEN errors:=array_append(errors,'fairExposure'); END IF;
  IF proposed #>> '{queryBudget,windowSeconds}' IS NULL
    OR proposed #>> '{queryBudget,maxRequests}' IS NULL
    OR proposed #>> '{queryBudget,maxLocationChanges}' IS NULL
    OR proposed #>> '{queryBudget,windowSeconds}' !~ '^[0-9]{2,4}$'
    OR proposed #>> '{queryBudget,maxRequests}' !~ '^[0-9]{1,4}$'
    OR proposed #>> '{queryBudget,maxLocationChanges}' !~ '^[0-9]{1,2}$'
    OR (proposed #>> '{queryBudget,windowSeconds}')::integer NOT BETWEEN 30 AND 3600
    OR (proposed #>> '{queryBudget,maxRequests}')::integer NOT BETWEEN 1 AND 1000
    OR (proposed #>> '{queryBudget,maxLocationChanges}')::integer NOT BETWEEN 1 AND 20
    THEN errors:=array_append(errors,'queryBudget'); END IF;
  IF proposed #>> '{location,maxSelected,free}' IS DISTINCT FROM '0'
    OR proposed #>> '{location,maxSelected,gold}' IS DISTINCT FROM '1'
    OR proposed #>> '{location,maxSelected,platinum}' IS NULL
    OR proposed #>> '{location,maxSelected,platinum}' !~ '^[0-9]{1,2}$'
    OR (proposed #>> '{location,maxSelected,platinum}')::integer NOT BETWEEN 2 AND 10
    THEN errors:=array_append(errors,'location'); END IF;
  IF jsonb_typeof(proposed->'filters') IS DISTINCT FROM 'array'
    THEN errors:=array_append(errors,'filters');
  ELSE
    IF jsonb_array_length(proposed->'filters')<>jsonb_array_length(baseline->'filters')
      THEN errors:=array_append(errors,'filters'); END IF;
    FOR field IN SELECT value FROM jsonb_array_elements(proposed->'filters') LOOP
      value_id:=field->>'filterId';
      SELECT value INTO source FROM jsonb_array_elements(baseline->'filters')
        WHERE value->>'filterId'=value_id LIMIT 1;
      IF source IS NULL OR value_id=ANY(ids) OR jsonb_typeof(field)<>'object'
        OR NOT ibeseech.discovery_same_keys(field,source)
        OR field->>'valueType' IS DISTINCT FROM source->>'valueType'
        OR jsonb_typeof(field->'enabled')<>'boolean'
        OR jsonb_typeof(field->'allowedTiers')<>'array'
        OR jsonb_typeof(field->'allowedValues')<>'array'
        OR field->>'selectionLimit' IS NULL
        OR field->>'selectionLimit' !~ '^[0-9]{1,2}$'
        OR (field->>'selectionLimit')::integer NOT BETWEEN 1 AND 20
        THEN errors:=array_append(errors,'filters'); EXIT; END IF;
      ids:=array_append(ids,value_id);
      IF jsonb_array_length(field->'allowedTiers')=0 OR EXISTS (
        SELECT FROM jsonb_array_elements_text(field->'allowedTiers') tier
        WHERE NOT (source->'allowedTiers' ? tier)
      ) OR (SELECT count(*) FROM jsonb_array_elements_text(field->'allowedTiers'))
          <> (SELECT count(DISTINCT tier) FROM jsonb_array_elements_text(field->'allowedTiers') tier)
        THEN errors:=array_append(errors,'filters'); EXIT; END IF;
      FOR choice IN SELECT value FROM jsonb_array_elements(field->'allowedValues') LOOP
        IF jsonb_typeof(choice)<>'string' OR NOT (source->'allowedValues' ? (choice #>> '{}'))
          THEN errors:=array_append(errors,'filters'); EXIT; END IF;
      END LOOP;
      IF (SELECT count(*) FROM jsonb_array_elements_text(field->'allowedValues')) <>
        (SELECT count(DISTINCT value) FROM jsonb_array_elements_text(field->'allowedValues') value)
        THEN errors:=array_append(errors,'filters'); EXIT; END IF;
      IF field->'enabled'='true'::jsonb AND jsonb_array_length(field->'allowedValues')=0
        AND value_id NOT IN ('age','distance','minimumPhotos','identityVerified','hasBiography','height','recentlyActive')
        THEN errors:=array_append(errors,'filters'); EXIT; END IF;
      source:=NULL;
    END LOOP;
  END IF;
  IF jsonb_typeof(proposed #> '{profile,allowedFieldOrder}') IS DISTINCT FROM 'array' OR
    (SELECT array_agg(value ORDER BY value) FROM jsonb_array_elements_text(
      CASE WHEN jsonb_typeof(proposed #> '{profile,allowedFieldOrder}')='array'
        THEN proposed #> '{profile,allowedFieldOrder}' ELSE '[]'::jsonb END) value)
      IS DISTINCT FROM
    (SELECT array_agg(value ORDER BY value) FROM jsonb_array_elements_text(baseline #> '{profile,allowedFieldOrder}') value)
    THEN errors:=array_append(errors,'profile'); END IF;
  IF jsonb_typeof(proposed->'highlights') IS DISTINCT FROM 'array' OR EXISTS (
    SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(proposed->'highlights')='array'
      THEN proposed->'highlights' ELSE '[]'::jsonb END) h
    WHERE h->>'templateId' NOT IN ('sharedInterests','sharedIntentions')
       OR h->'visibleFieldIds' IS DISTINCT FROM
          CASE h->>'templateId' WHEN 'sharedInterests' THEN '["interests"]'::jsonb
            ELSE '["relationshipIntentions"]'::jsonb END
  ) OR (SELECT count(*) FROM jsonb_array_elements(CASE
      WHEN jsonb_typeof(proposed->'highlights')='array' THEN proposed->'highlights'
      ELSE '[]'::jsonb END)) <>
    (SELECT count(DISTINCT h->>'templateId') FROM jsonb_array_elements(CASE
      WHEN jsonb_typeof(proposed->'highlights')='array' THEN proposed->'highlights'
      ELSE '[]'::jsonb END) h)
    THEN errors:=array_append(errors,'highlights'); END IF;
  IF proposed #>> '{savedFilters,free}' IS DISTINCT FROM '0'
    OR proposed #>> '{savedFilters,gold}' IS NULL
    OR proposed #>> '{savedFilters,platinum}' IS NULL
    OR proposed #>> '{savedFilters,gold}' !~ '^[0-9]{1,2}$'
    OR proposed #>> '{savedFilters,platinum}' !~ '^[0-9]{1,2}$'
    OR (proposed #>> '{savedFilters,gold}')::integer NOT BETWEEN 0 AND 10
    OR (proposed #>> '{savedFilters,platinum}')::integer NOT BETWEEN 0 AND 10
    THEN errors:=array_append(errors,'savedFilters'); END IF;
  RETURN (SELECT coalesce(array_agg(DISTINCT error ORDER BY error),'{}'::text[]) FROM unnest(errors) error);
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range OR division_by_zero
  THEN RETURN ARRAY['settings'];
END
$$;
REVOKE ALL ON FUNCTION ibeseech.discovery_policy_errors(jsonb)
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;

CREATE OR REPLACE FUNCTION ibeseech.discovery_query(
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
        CASE WHEN coalesce(v.shown @> ARRAY['online'],false) AND presence.online THEN 'online'
          WHEN coalesce(v.shown @> ARRAY['recentlyActive'],false) AND NOT presence.online AND presence.recent
            THEN 'recently_active' END AS activity_status
      FROM ibeseech.accounts a
      JOIN ibeseech.member_profiles p ON p.account_id=a.id
      JOIN ibeseech.onboarding_drafts d ON d.profile_id=p.id
      LEFT JOIN ibeseech.member_profile_privacy v ON v.profile_id=p.id
      JOIN ibeseech.dating_preferences pref ON pref.profile_id=p.id
      JOIN ibeseech.dating_preferences viewer_pref ON viewer_pref.profile_id=viewer_profile
      CROSS JOIN LATERAL ibeseech.discovery_proximity(viewer_profile,p.id,request_environment,selected_slot) geo
      CROSS JOIN LATERAL ibeseech.member_presence_state(a.id,request_environment,
        (policy #>> '{presence,onlineTimeoutSeconds}')::integer,
        (policy #>> '{presence,recentlyActiveSeconds}')::integer) presence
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
      'photoVerified',EXISTS (SELECT FROM ibeseech.discovery_verification_evidence e
        WHERE e.account_id=item.member_id AND e.environment=request_environment
          AND e.level='photo' AND e.issuer='p12' AND e.issued_at<=statement_timestamp()
          AND e.expires_at>statement_timestamp() AND e.revoked_at IS NULL),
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
