BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN RAISE EXCEPTION 'Onboarding configuration requires the dedicated migration role' USING ERRCODE='42501'; END IF;
END
$owner$;

CREATE FUNCTION ibeseech.onboarding_expand_discovery_fields(settings jsonb, enabled boolean)
RETURNS jsonb LANGUAGE sql IMMUTABLE STRICT SET search_path=pg_catalog,pg_temp AS $$
  SELECT jsonb_set(settings,'{fields}',(
    SELECT jsonb_agg(f ORDER BY position) FROM (
      SELECT f,ordinal::numeric AS position
      FROM jsonb_array_elements(settings->'fields') WITH ORDINALITY x(f,ordinal)
      UNION ALL
      SELECT jsonb_set(f,'{enabled}',to_jsonb(enabled)),
        coalesce((SELECT min(ordinal) FROM jsonb_array_elements(settings->'fields') WITH ORDINALITY x(f,ordinal)
          WHERE x.f->>'key'='biography'),1000) - 1 + ordinal/100.0
      FROM jsonb_array_elements(ibeseech.discovery_profile_questions()) WITH ORDINALITY x(f,ordinal)
      WHERE NOT EXISTS (SELECT FROM jsonb_array_elements(settings->'fields') old WHERE old->>'key'=x.f->>'key')
    ) ordered
  ))
$$;

-- Preserve stored revisions, saved drafts and incomplete cohort assignments.
CREATE OR REPLACE FUNCTION ibeseech.onboarding_configuration(integer)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT ibeseech.onboarding_expand_discovery_fields(settings,false)
  FROM ibeseech.onboarding_configuration_versions WHERE revision=$1
$$;

WITH next AS (
  INSERT INTO ibeseech.onboarding_configuration_versions(settings,previous_revision,reason)
  SELECT ibeseech.onboarding_expand_discovery_fields(v.settings,true),v.revision,'P7 optional profile catalog'
  FROM ibeseech.onboarding_configuration_head h
  JOIN ibeseech.onboarding_configuration_versions v ON v.revision=h.revision
  RETURNING revision
)
UPDATE ibeseech.onboarding_configuration_head SET revision=next.revision FROM next WHERE singleton;

CREATE FUNCTION ibeseech.discovery_new_visibility_fields() RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT ARRAY['cannabis','pets','fitness','diet','zodiac','loveLanguage','communicationStyle','personalityType','occupationCategory'] || ARRAY['religion','relationshipIntentions','relationshipStructure','smoking','drinking',
    'children','familyPlans','sex','recentlyActive']
$$;

CREATE FUNCTION ibeseech.discovery_default_shown() RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT ARRAY['occupation','educationLevel','school','height','languages','interests','biography',
    'prompt1','prompt2','prompt3','prompt4','prompt5','city','approximateDistance']
$$;

CREATE OR REPLACE FUNCTION ibeseech.profile_optional_visibility_fields() RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT ibeseech.discovery_default_shown() || ibeseech.discovery_new_visibility_fields()
$$;

CREATE OR REPLACE FUNCTION ibeseech.profile_visible_fields(answers jsonb, shown text[]) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce(jsonb_object_agg(key,value),'{}') FROM jsonb_each(coalesce(answers,'{}')) answer(key,value)
  WHERE key='firstName' OR (key NOT IN ('sex','city','approximateDistance','recentlyActive') AND
    key=ANY(ibeseech.profile_optional_visibility_fields()) AND key=ANY(shown) AND
    (key<>'school' OR answers->>'educationLevel'=ANY(ibeseech.onboarding_school_levels())))
$$;

CREATE FUNCTION ibeseech.discovery_legacy_profile_response(result jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE WHEN result->>'outcome'<>'ok' OR NOT result ? 'fields' THEN result ELSE
    result || jsonb_build_object(
      'fields',coalesce((SELECT jsonb_agg(f ORDER BY ordinal)
        FROM jsonb_array_elements(result->'fields') WITH ORDINALITY x(f,ordinal)
        WHERE NOT (f->>'key'=ANY(ARRAY['cannabis','pets','fitness','diet','zodiac','loveLanguage','communicationStyle','personalityType','occupationCategory']))), '[]'::jsonb),
      'answers',(result->'answers')-ARRAY['cannabis','pets','fitness','diet','zodiac','loveLanguage','communicationStyle','personalityType','occupationCategory'])
  END
$$;

CREATE OR REPLACE FUNCTION ibeseech.onboarding_draft_full(
  owner_id uuid, session_id uuid, verified_digest text, request_environment text,
  required_version integer, operation_id uuid, expected_revision integer,
  response_patch jsonb, expected_configuration_revision integer
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  profile ibeseech.member_profiles;
  draft ibeseech.onboarding_drafts;
  previous ibeseech.onboarding_writes;
  fields jsonb;
  configuration_revision integer;
  field_definition jsonb;
  field_key text;
  field_value jsonb;
  answer text;
  birth_date date;
  today date := (statement_timestamp() AT TIME ZONE 'UTC')::date;
  age_bounds text[];
  request_fingerprint text;
  visible_answers jsonb;
  obsolete_choices text[];
BEGIN
  IF request_environment IS NULL OR request_environment NOT IN ('local','development') THEN RETURN '{"outcome":"denied"}'; END IF;
  PERFORM pg_advisory_xact_lock_shared(61924,1);
  PERFORM ibeseech.lock_session_account(owner_id);
  IF NOT EXISTS (
    SELECT 1 FROM ibeseech.account_sessions s
    JOIN ibeseech.provider_identities i ON i.id=s.identity_id AND i.account_id=s.account_id
    CROSS JOIN LATERAL ibeseech.password_account_routing(request_environment,i.issuer,i.subject) r
    WHERE s.id=session_id AND s.account_id=owner_id AND r.account_id=owner_id
      AND r.routing IN ('onboarding_required','dashboard_ready','member_eligible') AND s.environment=request_environment
      AND s.state='ACTIVE' AND s.access_digest=verified_digest
      AND least(s.expires_at,s.idle_deadline,s.absolute_deadline)>statement_timestamp()
      AND (s.refresh_until IS NULL OR s.refresh_until>statement_timestamp())
  ) THEN RETURN '{"outcome":"denied"}'; END IF;

  configuration_revision := ibeseech.onboarding_configuration_effective(owner_id);
  IF expected_configuration_revision IS NOT NULL AND expected_configuration_revision IS DISTINCT FROM configuration_revision THEN
    RETURN '{"outcome":"conflict"}';
  END IF;
  IF required_version=1 THEN fields := ibeseech.onboarding_configuration_fields(configuration_revision); END IF;
  IF fields IS NULL THEN RETURN '{"outcome":"invalid"}'; END IF;
  SELECT p.* INTO profile FROM ibeseech.member_profiles p WHERE p.account_id=owner_id;
  SELECT d.* INTO draft FROM ibeseech.onboarding_drafts d WHERE d.profile_id=profile.id;
  IF draft.requirements_version IS NOT NULL AND draft.requirements_version<>required_version THEN
    RETURN '{"outcome":"conflict"}';
  END IF;
  IF operation_id IS NULL THEN
    IF expected_revision IS NOT NULL OR response_patch IS NOT NULL THEN
      RETURN '{"outcome":"invalid"}';
    END IF;
  ELSE
    IF expected_revision IS NULL OR expected_revision < 0 OR expected_revision >= 2147483647
      OR jsonb_typeof(response_patch) IS DISTINCT FROM 'object'
      OR octet_length(response_patch::text) > 30000 THEN
      RETURN '{"outcome":"invalid"}';
    END IF;
    IF (SELECT count(*) FROM jsonb_object_keys(response_patch)) <> 1 THEN
      RETURN '{"outcome":"invalid"}';
    END IF;
    SELECT key, value INTO field_key, field_value FROM jsonb_each(response_patch);
    -- Preserve the original compact JSON tuple format for existing receipts.
    request_fingerprint := encode(sha256(convert_to(
      '[' || required_version || ',' || expected_revision || ',' ||
      to_jsonb(field_key)::text || ',' || field_value::text || ']', 'UTF8'
    )), 'hex');
    SELECT w.* INTO previous FROM ibeseech.onboarding_writes w
      WHERE w.profile_id=profile.id AND w.operation_id=onboarding_draft_full.operation_id;
    IF FOUND AND previous.fingerprint IS DISTINCT FROM request_fingerprint THEN RETURN '{"outcome":"conflict"}'; END IF;
    IF previous.operation_id IS NULL THEN
      SELECT entry INTO field_definition
      FROM jsonb_array_elements(fields) AS field(entry) WHERE entry->>'key'=field_key;
      IF field_definition IS NULL THEN RETURN '{"outcome":"invalid"}'; END IF;
      IF field_value='null'::jsonb THEN
        IF (field_definition->>'required')::boolean THEN RETURN '{"outcome":"invalid"}'; END IF;
      ELSIF jsonb_typeof(field_value)='string' THEN
        answer := field_value #>> '{}';
        IF char_length(answer) > (field_definition->>'max')::integer OR answer=''
          OR answer ~ '^[[:space:]]|[[:space:]]$'
          OR answer ~ U&'[\0001-\0008\000B\000C\000E-\001F\007F]'
          OR NOT ibeseech.onboarding_answer_format(field_definition,answer) THEN
          RETURN '{"outcome":"invalid"}';
        END IF;
        IF field_key='birthDate' THEN
          IF answer !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RETURN '{"outcome":"invalid"}'; END IF;
          BEGIN
            birth_date := answer::date;
          EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN
            RETURN '{"outcome":"invalid"}';
          END;
          IF birth_date > today THEN RETURN '{"outcome":"invalid"}'; END IF;
          IF extract(year FROM today)-extract(year FROM birth_date)
            - (to_char(today,'MM-DD') < to_char(birth_date,'MM-DD'))::integer < 18 THEN
            RETURN '{"outcome":"age_required"}';
          END IF;
        ELSIF field_key='preferredAgeRange' THEN
          age_bounds := regexp_match(answer,'^([0-9]{2,4})[[:space:]]*-[[:space:]]*([0-9]{2,4})$');
          IF age_bounds IS NULL OR age_bounds[1]::integer < 18
            OR age_bounds[1]::integer > age_bounds[2]::integer THEN
            RETURN '{"outcome":"invalid"}';
          END IF;
        END IF;
      ELSE
        RETURN '{"outcome":"invalid"}';
      END IF;

      IF expected_revision IS DISTINCT FROM coalesce(draft.revision,0) THEN RETURN '{"outcome":"conflict"}'; END IF;
      IF field_key='school' AND field_value<>'null'::jsonb
        AND NOT coalesce(draft.answers->>'educationLevel'=ANY(ibeseech.onboarding_school_levels()),false)
        THEN RETURN '{"outcome":"invalid"}'; END IF;
      IF profile.id IS NULL THEN
        INSERT INTO ibeseech.member_profiles(account_id) VALUES(owner_id) RETURNING * INTO profile;
      END IF;
      INSERT INTO ibeseech.onboarding_drafts(profile_id,revision,requirements_version,answers)
        VALUES(profile.id,1,required_version,response_patch)
        ON CONFLICT ON CONSTRAINT onboarding_drafts_pkey DO UPDATE
        SET answers=onboarding_drafts.answers||excluded.answers,
            revision=onboarding_drafts.revision+1,updated_at=statement_timestamp()
        RETURNING * INTO draft;
      INSERT INTO ibeseech.onboarding_writes(profile_id,operation_id,fingerprint,revision)
        VALUES(profile.id,onboarding_draft_full.operation_id,request_fingerprint,draft.revision);
    END IF;
  END IF;
  SELECT coalesce(jsonb_object_agg(a.key,a.value),'{}'::jsonb) INTO visible_answers
  FROM jsonb_each(coalesce(draft.answers,'{}'::jsonb)) a
  JOIN jsonb_array_elements(fields) f ON f->>'key'=a.key;
  -- Leave legacy answers in storage until the member chooses a supported value.
  SELECT coalesce(array_agg(entry->>'key'),'{}'::text[]) INTO obsolete_choices
  FROM jsonb_array_elements(fields) AS field(entry)
  WHERE jsonb_typeof(visible_answers->(entry->>'key'))='string'
    AND NOT ibeseech.onboarding_answer_format(entry,visible_answers->>(entry->>'key'));
  visible_answers := visible_answers - obsolete_choices;
  IF EXISTS (SELECT FROM jsonb_array_elements(fields) f WHERE f->>'key'='school')
    AND NOT coalesce(visible_answers->>'educationLevel'=ANY(ibeseech.onboarding_school_levels()),false) THEN
    -- Mark a conditionally skipped school as complete without overwriting a previous answer.
    visible_answers := (visible_answers - 'school') ||
      CASE WHEN visible_answers ? 'educationLevel' THEN '{"school":null}'::jsonb ELSE '{}'::jsonb END;
  END IF;
  RETURN jsonb_build_object('outcome','ok','revision',coalesce(draft.revision,0),'answers',visible_answers,
    'configurationRevision',configuration_revision,'fields',fields);
END
$$;
CREATE OR REPLACE FUNCTION ibeseech.onboarding_draft(
  owner_id uuid, session_id uuid, verified_digest text, request_environment text,
  required_version integer, operation_id uuid, expected_revision integer,
  response_patch jsonb
) RETURNS jsonb LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT ibeseech.onboarding_draft_full($1,$2,$3,$4,$5,$6,$7,$8,NULL)
$$;

CREATE OR REPLACE FUNCTION ibeseech.onboarding_draft(
  owner_id uuid, session_id uuid, verified_digest text, request_environment text,
  required_version integer, operation_id uuid, expected_revision integer,
  response_patch jsonb, expected_configuration_revision integer
) RETURNS jsonb LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT ibeseech.discovery_legacy_profile_response(ibeseech.onboarding_draft_full($1,$2,$3,$4,$5,$6,$7,$8,$9))
$$;
ALTER FUNCTION ibeseech.profile_completion(uuid,uuid,text,text,text,text) RENAME TO profile_completion_full;
CREATE FUNCTION ibeseech.profile_completion(
  owner_id uuid, session_id uuid, verified_digest text, environment_name text, expected_catalog text, reviewed_token text
) RETURNS jsonb LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT ibeseech.discovery_legacy_profile_response(ibeseech.profile_completion_full($1,$2,$3,$4,$5,$6))
$$;
ALTER FUNCTION ibeseech.profile_privacy_command(uuid,uuid,text,text,jsonb) RENAME TO profile_privacy_full;

CREATE FUNCTION ibeseech.profile_privacy_command(
  owner_id uuid, session_id uuid, verified_digest text, environment_name text, change jsonb
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  result jsonb;
  older_fields text[] := ibeseech.discovery_new_visibility_fields();
  existing text[];
BEGIN
  PERFORM ibeseech.lock_session_account(owner_id);
  IF change IS NOT NULL AND jsonb_typeof(change->'shown')='array' THEN
    SELECT v.shown INTO existing FROM ibeseech.member_profiles p
      JOIN ibeseech.member_profile_privacy v ON v.profile_id=p.id WHERE p.account_id=owner_id;
    IF (change->'shown') ?| older_fields THEN RETURN '{"outcome":"invalid"}'; END IF;
    change := jsonb_set(change,'{shown}',change->'shown' || to_jsonb(ARRAY(
      SELECT unnest(existing) INTERSECT SELECT unnest(older_fields))));
  END IF;
  result := ibeseech.profile_privacy_full(owner_id,session_id,verified_digest,environment_name,change);
  IF result->>'outcome'<>'ok' THEN RETURN result; END IF;
  RETURN result || jsonb_build_object('shown',(result->'shown')-older_fields,
    'optionalFields',(result->'optionalFields')-older_fields,'preview',(result->'preview')-older_fields);
END
$$;
CREATE OR REPLACE FUNCTION ibeseech.onboarding_configuration_errors(proposed jsonb)
RETURNS text[] LANGUAGE plpgsql STABLE SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  baseline jsonb := ibeseech.onboarding_configuration(1);
  errors text[] := ARRAY[]::text[];
  field jsonb;
  original jsonb;
  field_id text;
  key text;
  seen text[] := ARRAY[]::text[];
  biography_section boolean := false;
  media jsonb := proposed->'media';
  dating jsonb := proposed->'dating';
  min_miles integer;
  step_miles integer;
  protected_fields text[] := ARRAY['firstName','sex','birthDate','datingPreference','relationshipIntentions'];
  media_settings text[] := ARRAY['minPhotos','maxPhotos','minVideos','maxVideos','maxItems','photoOriginalMax',
    'videoOriginalMax','photoTargetMin','photoTargetMax','videoTargetMin','videoTargetMax','photoMaxSide',
    'photoShortSide','videoMaxSide','videoShortSide','minDurationMs','maxDurationMs'];
BEGIN
  IF jsonb_typeof(proposed) IS DISTINCT FROM 'object' OR octet_length(proposed::text)>24000 THEN
    RETURN ARRAY['configuration'];
  END IF;
  IF proposed-ARRAY['fields','media','dating']<>'{}'::jsonb
    OR jsonb_typeof(proposed->'fields') IS DISTINCT FROM 'array'
    OR jsonb_typeof(media) IS DISTINCT FROM 'object'
    OR jsonb_typeof(dating) IS DISTINCT FROM 'object' THEN RETURN ARRAY['configuration']; END IF;
  proposed := ibeseech.onboarding_expand_discovery_fields(proposed,false);
  FOR field IN SELECT value FROM jsonb_array_elements(proposed->'fields') LOOP
    field_id := field->>'key';
    SELECT f INTO original FROM jsonb_array_elements(baseline->'fields') f WHERE f->>'key'=field_id;
    IF jsonb_typeof(field) IS DISTINCT FROM 'object' OR original IS NULL OR field_id=ANY(seen) THEN RETURN ARRAY['fields']; END IF;
    seen := array_append(seen,field_id);
    IF field-ARRAY['max','required','enabled','options','multiple','minSelections','maxSelections']
      IS DISTINCT FROM original-ARRAY['max','required','enabled','options','multiple']
      OR jsonb_typeof(field->'enabled') IS DISTINCT FROM 'boolean'
      OR jsonb_typeof(field->'required') IS DISTINCT FROM 'boolean'
      OR jsonb_typeof(field->'max') IS DISTINCT FROM 'number'
      OR (field->>'max') !~ '^[1-9][0-9]{0,3}$'
      OR (field->>'max')::integer>(original->>'max')::integer THEN
      errors := array_append(errors,'fields.'||field_id); CONTINUE;
    END IF;
    IF field_id=ANY(protected_fields) AND (field->'required'<>'true' OR field->'enabled'<>'true')
      OR field_id IN ('birthDate','height') AND field->'max'<>original->'max'
      OR field_id IN ('preferredAgeRange','preferredDistance') AND field->'enabled'='true'
      OR field_id='school' AND NOT ('educationLevel'=ANY(seen))
      OR biography_section AND field->'enabled'='true' AND field_id<>'biography' AND field_id !~ '^prompt[1-5]$' THEN
      errors := array_append(errors,'fields.'||field_id);
    END IF;
    biography_section := biography_section OR (field->'enabled'='true' AND (field_id='biography' OR field_id ~ '^prompt[1-5]$'));
    IF field ? 'multiple' AND jsonb_typeof(field->'multiple') IS DISTINCT FROM 'boolean' THEN
      errors := array_append(errors,'fields.'||field_id); CONTINUE;
    END IF;
    IF original ? 'options' THEN
      IF jsonb_typeof(field->'options') IS DISTINCT FROM 'array' THEN
        errors := array_append(errors,'fields.'||field_id); CONTINUE;
      END IF;
      IF jsonb_array_length(field->'options')=0 OR EXISTS (
          SELECT FROM jsonb_array_elements(field->'options') x WHERE jsonb_typeof(x)<>'string' OR NOT (original->'options' @> jsonb_build_array(x))
        ) OR (SELECT count(DISTINCT value) FROM jsonb_array_elements(field->'options'))<>jsonb_array_length(field->'options')
        OR (field_id IN ('sex','datingPreference','educationLevel','relationshipStructure') AND
          (field->'multiple'='true' OR (field_id IN ('sex','datingPreference') AND field->'options'<>original->'options')))
        OR (SELECT max(char_length(value)) FROM jsonb_array_elements_text(field->'options'))>(field->>'max')::integer THEN
        errors := array_append(errors,'fields.'||field_id);
      END IF;
      IF field ?| ARRAY['minSelections','maxSelections'] THEN
        IF field->'multiple' IS DISTINCT FROM 'true'::jsonb
          OR jsonb_typeof(field->'minSelections') IS DISTINCT FROM 'number'
          OR (field->>'minSelections') !~ '^[1-9][0-9]?$'
          OR jsonb_typeof(field->'maxSelections') IS DISTINCT FROM 'number'
          OR (field->>'maxSelections') !~ '^[1-9][0-9]?$'
          OR (field->>'minSelections')::integer>(field->>'maxSelections')::integer
          OR (field->>'maxSelections')::integer>jsonb_array_length(field->'options')
          OR (SELECT sum(char_length(value))+count(*)-1 FROM (
            SELECT value FROM jsonb_array_elements_text(field->'options')
            ORDER BY char_length(value) LIMIT (field->>'minSelections')::integer
          ) shortest)>(field->>'max')::integer THEN errors := array_append(errors,'fields.'||field_id); END IF;
      END IF;
    ELSIF field ?| ARRAY['options','multiple','minSelections','maxSelections'] THEN
      errors := array_append(errors,'fields.'||field_id);
    END IF;
  END LOOP;
  IF cardinality(seen)<>jsonb_array_length(baseline->'fields') THEN errors := array_append(errors,'fields'); END IF;
  IF EXISTS (SELECT FROM jsonb_array_elements(proposed->'fields') f WHERE f->>'key'='school' AND f->'enabled'='true')
     AND EXISTS (SELECT FROM jsonb_array_elements(proposed->'fields') f WHERE f->>'key'='educationLevel' AND f->'enabled'='false')
  THEN errors := array_append(errors,'fields.school'); END IF;

  IF ((media-media_settings)-'compressionPreset') IS DISTINCT FROM (((baseline->'media')-media_settings)-'compressionPreset')
    OR coalesce(media->>'compressionPreset','') NOT IN ('balanced','compact','detail')
  THEN errors := array_append(errors,'media'); END IF;
  FOREACH key IN ARRAY media_settings LOOP
    IF jsonb_typeof(media->key) IS DISTINCT FROM 'number' OR coalesce(media->>key,'') !~ '^[0-9]{1,9}$' THEN
      RETURN array_append(errors,'media.'||key);
    END IF;
  END LOOP;
  IF (media->>'minPhotos')::integer<2 OR (media->>'maxPhotos')::integer<(media->>'minPhotos')::integer
    OR (media->>'minVideos')::integer>(media->>'maxVideos')::integer OR (media->>'maxVideos')::integer>1
    OR (media->>'maxItems')::integer NOT BETWEEN (media->>'minPhotos')::integer+(media->>'minVideos')::integer AND 10
    OR (media->>'maxPhotos')::integer>(media->>'maxItems')::integer
    OR (media->>'photoOriginalMax')::integer NOT BETWEEN (media->>'photoTargetMax')::integer AND 15000000
    OR (media->>'videoOriginalMax')::integer NOT BETWEEN (media->>'videoTargetMax')::integer AND 25000000
    OR (media->>'photoTargetMin')::integer NOT BETWEEN 1 AND (media->>'photoTargetMax')::integer
    OR (media->>'photoTargetMax')::integer NOT BETWEEN 50000 AND 500000
    OR (media->>'videoTargetMin')::integer NOT BETWEEN 500000 AND (media->>'videoTargetMax')::integer
    OR (media->>'videoTargetMax')::integer NOT BETWEEN 500000 AND 3000000
    OR (media->>'photoMaxSide')::integer NOT BETWEEN (media->>'photoShortSide')::integer AND 1920
    OR (media->>'photoShortSide')::integer NOT BETWEEN 160 AND 1080
    OR (media->>'videoMaxSide')::integer NOT BETWEEN (media->>'videoShortSide')::integer AND 1280
    OR (media->>'videoShortSide')::integer NOT BETWEEN 160 AND 720
    OR (media->>'minDurationMs')::integer NOT BETWEEN 5000 AND (media->>'maxDurationMs')::integer
    OR (media->>'maxDurationMs')::integer>10000 THEN errors := array_append(errors,'media'); END IF;

  IF dating-ARRAY['minMiles','maxMiles','stepMiles','defaultMiles']
    IS DISTINCT FROM (baseline->'dating')-ARRAY['minMiles','maxMiles','stepMiles','defaultMiles']
  THEN errors := array_append(errors,'dating'); END IF;
  FOREACH key IN ARRAY ARRAY['minMiles','maxMiles','stepMiles','defaultMiles'] LOOP
    IF jsonb_typeof(dating->key) IS DISTINCT FROM 'number' OR coalesce(dating->>key,'') !~ '^[1-9][0-9]{0,2}$' THEN
      RETURN array_append(errors,'dating.'||key);
    END IF;
  END LOOP;
  min_miles := (dating->>'minMiles')::integer;
  step_miles := (dating->>'stepMiles')::integer;
  IF min_miles<5 OR (dating->>'maxMiles')::integer NOT BETWEEN min_miles AND 200
    OR (dating->>'defaultMiles')::integer NOT BETWEEN min_miles AND (dating->>'maxMiles')::integer
    OR mod((dating->>'maxMiles')::integer-min_miles,step_miles)<>0
    OR mod((dating->>'defaultMiles')::integer-min_miles,step_miles)<>0
  THEN errors := array_append(errors,'dating'); END IF;
  RETURN errors;
END
$$;

CREATE OR REPLACE FUNCTION ibeseech.staff_onboarding_configuration_api(
  env text, session_digest text, operation text, input jsonb
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  active_session ibeseech.staff_sessions;
  actor ibeseech.authorization_staff;
  draft ibeseech.onboarding_configuration_draft;
  source ibeseech.onboarding_configuration_versions;
  applied ibeseech.onboarding_configuration_versions;
  current_revision integer;
  proposed jsonb;
  errors text[];
  reason text;
  transition boolean;
  denied constant jsonb := '{"ok":false}';
BEGIN
  IF env IS NULL OR env NOT IN ('local','development') OR jsonb_typeof(input) IS DISTINCT FROM 'object'
    OR octet_length(input::text)>27000 THEN RETURN denied; END IF;
  PERFORM ibeseech.authorization_lock(env);
  active_session := ibeseech.staff_live_session(env,session_digest);
  actor := ibeseech.authorization_actor(env,active_session.context_id);
  IF actor.id IS NULL OR NOT ibeseech.admin_has(actor,'onboarding.configuration.view','global',NULL) THEN
    RETURN denied;
  END IF;
  IF operation IN ('onboarding.publish','onboarding.rollback') THEN
    IF NOT coalesce(ibeseech.authorization_recent(env,active_session.context_id),false) THEN
      RETURN '{"ok":false,"error":"recent_mfa_required"}';
    END IF;
    -- Serialize publication with authenticated member operations, including media reservations.
    PERFORM pg_advisory_xact_lock(61924,1);
  END IF;
  current_revision := ibeseech.onboarding_configuration_current();
  SELECT * INTO draft FROM ibeseech.onboarding_configuration_draft WHERE singleton;
  IF operation='onboarding.state' THEN
    RETURN jsonb_build_object('ok',true,'revision',current_revision,
      'published',ibeseech.onboarding_configuration(current_revision),'draft',CASE WHEN draft.id IS NULL THEN to_jsonb(draft) ELSE to_jsonb(draft) ||
        jsonb_build_object('settings',ibeseech.onboarding_expand_discovery_fields(draft.settings,false)) END,
      'supported',ibeseech.onboarding_configuration(1),
      'canEdit',ibeseech.admin_has(actor,'onboarding.configuration.edit','global',NULL),
      'canPublish',ibeseech.admin_has(actor,'onboarding.configuration.publish','global',NULL));
  END IF;
  IF operation='onboarding.history' THEN
    RETURN jsonb_build_object('ok',true,'versions',coalesce((
      SELECT jsonb_agg(to_jsonb(v)-'settings' ORDER BY v.revision DESC)
      FROM (SELECT * FROM ibeseech.onboarding_configuration_versions
        WHERE revision<coalesce((input->>'before')::integer,2147483647) ORDER BY revision DESC LIMIT 50) v
    ),'[]'::jsonb));
  END IF;
  IF operation='onboarding.preview' THEN
    SELECT * INTO source FROM ibeseech.onboarding_configuration_versions WHERE revision=(input->>'restore')::integer;
    proposed := coalesce(input->'settings',ibeseech.onboarding_expand_discovery_fields(source.settings,false),ibeseech.onboarding_expand_discovery_fields(draft.settings,false));
    RETURN jsonb_build_object('ok',true,'revision',current_revision,'settings',proposed,
      'errors',to_jsonb(ibeseech.onboarding_configuration_errors(proposed)),
      'cohorts',(SELECT jsonb_build_object('incomplete',count(*) FILTER (WHERE onboarding_completed_at IS NULL),
        'completed',count(*) FILTER (WHERE onboarding_completed_at IS NOT NULL))
        FROM ibeseech.accounts WHERE lifecycle='ACTIVE'));
  END IF;
  IF input->>'revision' IS DISTINCT FROM current_revision::text THEN
    RETURN '{"ok":false,"error":"conflict"}';
  END IF;
  IF operation='onboarding.save' THEN
    IF NOT ibeseech.admin_has(actor,'onboarding.configuration.edit','global',NULL) THEN RETURN denied; END IF;
    IF input->>'draftId' IS DISTINCT FROM draft.id::text
      OR input->>'generation' IS DISTINCT FROM draft.generation::text THEN RETURN '{"ok":false,"error":"conflict"}'; END IF;
    errors := ibeseech.onboarding_configuration_errors(input->'settings');
    IF cardinality(errors)>0 THEN RETURN jsonb_build_object('ok',false,'errors',errors); END IF;
    INSERT INTO ibeseech.onboarding_configuration_draft(base_revision,generation,settings,changed_by)
      VALUES(current_revision,1,input->'settings',actor.id)
      ON CONFLICT (singleton) DO UPDATE SET base_revision=excluded.base_revision,
        generation=onboarding_configuration_draft.generation+1,settings=excluded.settings,changed_by=excluded.changed_by
      RETURNING * INTO draft;
    PERFORM ibeseech.authorization_append_audit(env,actor.id,draft.id,active_session.context_id,operation,'allowed',
      NULL,jsonb_build_object('revision',current_revision,'generation',draft.generation));
    RETURN jsonb_build_object('ok',true,'draft',CASE WHEN draft.id IS NULL THEN to_jsonb(draft) ELSE to_jsonb(draft) ||
        jsonb_build_object('settings',ibeseech.onboarding_expand_discovery_fields(draft.settings,false)) END);
  END IF;
  IF operation NOT IN ('onboarding.publish','onboarding.rollback')
    OR NOT ibeseech.admin_has(actor,'onboarding.configuration.publish','global',NULL) THEN RETURN denied; END IF;
  reason := btrim(input->>'reason');
  IF reason IS NULL OR char_length(reason) NOT BETWEEN 1 AND 200 OR reason ~ '[[:cntrl:]]'
    OR jsonb_typeof(input->'transitionIncomplete') IS DISTINCT FROM 'boolean' THEN RETURN denied; END IF;
  transition := (input->>'transitionIncomplete')::boolean;
  IF operation='onboarding.publish' THEN
    IF draft.id IS NULL OR input->>'draftId' IS DISTINCT FROM draft.id::text
      OR input->>'generation' IS DISTINCT FROM draft.generation::text
      OR draft.base_revision<>current_revision THEN RETURN '{"ok":false,"error":"conflict"}'; END IF;
    proposed := draft.settings;
  ELSE
    SELECT * INTO source FROM ibeseech.onboarding_configuration_versions WHERE revision=(input->>'restore')::integer;
    IF source.revision IS NULL OR source.revision=current_revision THEN RETURN denied; END IF;
    proposed := ibeseech.onboarding_expand_discovery_fields(source.settings,false);
  END IF;
  errors := ibeseech.onboarding_configuration_errors(proposed);
  IF cardinality(errors)>0 THEN RETURN jsonb_build_object('ok',false,'errors',errors); END IF;
  INSERT INTO ibeseech.onboarding_configuration_versions(settings,previous_revision,restored_from,published_by,reason,transitioned_incomplete)
    VALUES(proposed,current_revision,source.revision,actor.id,reason,transition) RETURNING * INTO applied;
  UPDATE ibeseech.onboarding_configuration_head SET revision=applied.revision WHERE singleton;
  IF transition THEN
    INSERT INTO ibeseech.onboarding_configuration_assignments(account_id,revision)
      SELECT id,applied.revision FROM ibeseech.accounts WHERE lifecycle='ACTIVE' AND onboarding_completed_at IS NULL
      ON CONFLICT (account_id) DO UPDATE SET revision=excluded.revision;
  END IF;
  IF operation='onboarding.publish' THEN DELETE FROM ibeseech.onboarding_configuration_draft WHERE singleton; END IF;
  PERFORM ibeseech.authorization_append_audit(env,actor.id,applied.id,active_session.context_id,operation,'allowed',
    jsonb_build_object('revision',current_revision),jsonb_build_object('revision',applied.revision,
      'restoredFrom',source.revision,'transitionedIncomplete',transition,'reason',reason));
  RETURN jsonb_build_object('ok',true,'revision',applied.revision);
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RETURN denied;
END
$$;
REVOKE ALL ON FUNCTION ibeseech.discovery_profile_questions(),
  ibeseech.onboarding_expand_discovery_fields(jsonb,boolean),ibeseech.discovery_new_visibility_fields(),
  ibeseech.discovery_default_shown(),ibeseech.discovery_legacy_profile_response(jsonb),
  ibeseech.onboarding_draft_full(uuid,uuid,text,text,integer,uuid,integer,jsonb,integer),
  ibeseech.onboarding_draft(uuid,uuid,text,text,integer,uuid,integer,jsonb,integer),
  ibeseech.profile_completion(uuid,uuid,text,text,text,text),ibeseech.profile_privacy_command(uuid,uuid,text,text,jsonb)
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.onboarding_draft_full(uuid,uuid,text,text,integer,uuid,integer,jsonb,integer),
  ibeseech.onboarding_draft(uuid,uuid,text,text,integer,uuid,integer,jsonb,integer),
  ibeseech.profile_completion(uuid,uuid,text,text,text,text),ibeseech.profile_privacy_command(uuid,uuid,text,text,jsonb)
  TO ibeseech_runtime;
COMMIT;
