BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN RAISE EXCEPTION 'Profile objects require the dedicated migration role' USING ERRCODE='42501';
  END IF;
END
$owner$;
CREATE OR REPLACE FUNCTION ibeseech.onboarding_fields(required_version integer)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE required_version WHEN 1 THEN jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'key', field_key, 'max', max_characters, 'required', required, 'options', options,
    'multiple', CASE WHEN field_key IN ('languages','interests') THEN true END,
    'educationLevels', CASE WHEN field_key='school' THEN ibeseech.onboarding_school_levels() END
  )) ORDER BY sequence) END
  FROM (VALUES
    (1,'firstName',80,true,NULL::text[]),
    (2,'sex',80,true,ARRAY['man','woman']),
    (3,'birthDate',10,true,NULL),
    (4,'datingPreference',64,true,ARRAY['men','women','both']),
    (5,'religion',100,false,ARRAY['christian','muslim','jewish','hindu','buddhist','sikh','jain',
      'bahai','shinto','taoist','traditional_faith','spiritual','agnostic','atheist','no_religion','other']),
    (6,'relationshipIntentions',64,true,ARRAY['marriage','life_partner','long_term','short_term','casual','friendship','exploring','undecided']),
    (7,'educationLevel',100,false,ARRAY['no_formal_education','ged','high_school','vocational','some_college',
      'associate','bachelor','master','doctorate','other']),
    (8,'school',160,false,NULL),
    (9,'occupation',160,false,NULL),
    (10,'smoking',80,false,ARRAY['never_smoke','smoke_sometimes','smoke_regularly','quit_smoking']),
    (11,'drinking',80,false,NULL),
    (12,'relationshipStructure',64,false,ARRAY['monogamous','non_monogamous','open','polyamorous','undecided']),
    (13,'height',30,false,NULL),
    (14,'children',100,false,ARRAY['have_children','no_children']),
    (15,'familyPlans',100,false,ARRAY['want_children','dont_want_children','open_to_children','undecided']),
    (16,'languages',240,false,ARRAY['lang_en','lang_es','lang_fr','lang_ht','lang_pt','lang_de','lang_it',
      'lang_nl','lang_ar','lang_zh','lang_hi','lang_bn','lang_id','lang_ja',
      'lang_ko','lang_ru','lang_vi','lang_tr','lang_ur','lang_sw','lang_fil',
      'other']),
    (17,'interests',400,false,ARRAY['music','movies_tv','reading','cooking','travel','sports','fitness',
      'outdoors','gaming','arts','photography','volunteering','pets','dancing',
      'other']),
    (18,'biography',1500,false,NULL),
    (19,'prompt1',350,false,NULL),
    (20,'prompt2',350,false,NULL),
    (21,'prompt3',350,false,NULL),
    (22,'prompt4',350,false,NULL),
    (23,'prompt5',350,false,NULL),
    (24,'preferredAgeRange',24,false,NULL),
    (25,'preferredDistance',40,false,NULL)
  ) AS policy(sequence,field_key,max_characters,required,options);
$$;
-- Apply the same representation rules to incoming writes and restored answers.
CREATE FUNCTION ibeseech.onboarding_answer_format(field jsonb, answer text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN field->>'key'='height' THEN answer ~ '^[1-9][0-9]{0,2} cm$'
    WHEN field->>'multiple'='true' THEN
      cardinality(parts) > 0 AND (field->'options') ?& parts
      AND cardinality(parts)=(SELECT count(DISTINCT part) FROM unnest(parts) AS selection(part))
    WHEN field ? 'options' THEN (field->'options') ? answer
    ELSE true
  END
  FROM (SELECT string_to_array(answer,',') AS parts) AS parsed
$$;
REVOKE ALL ON FUNCTION ibeseech.onboarding_answer_format(jsonb,text)
  FROM PUBLIC, ibeseech_runtime, ibeseech_staff_runtime;

CREATE OR REPLACE FUNCTION ibeseech.onboarding_draft(
  owner_id uuid, session_id uuid, verified_digest text, request_environment text,
  required_version integer, operation_id uuid, expected_revision integer,
  response_patch jsonb
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  profile ibeseech.member_profiles;
  draft ibeseech.onboarding_drafts;
  previous ibeseech.onboarding_writes;
  fields jsonb := ibeseech.onboarding_fields(required_version);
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
  PERFORM ibeseech.lock_session_account(owner_id);
  IF NOT EXISTS (
    SELECT 1 FROM ibeseech.account_sessions s
    JOIN ibeseech.provider_identities i ON i.id=s.identity_id AND i.account_id=s.account_id
    CROSS JOIN LATERAL ibeseech.password_account_routing(request_environment,i.issuer,i.subject) r
    WHERE s.id=session_id AND s.account_id=owner_id AND r.account_id=owner_id
      AND r.routing='onboarding_required' AND s.environment=request_environment
      AND s.state='ACTIVE' AND s.access_digest=verified_digest
      AND least(s.expires_at,s.idle_deadline,s.absolute_deadline)>statement_timestamp()
      AND (s.refresh_until IS NULL OR s.refresh_until>statement_timestamp())
  ) THEN RETURN '{"outcome":"denied"}'; END IF;

  IF fields IS NULL THEN RETURN '{"outcome":"invalid"}'; END IF;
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
    -- Preserve the original compact JSON tuple format for existing receipts.
    request_fingerprint := encode(sha256(convert_to(
      '[' || required_version || ',' || expected_revision || ',' ||
      to_jsonb(field_key)::text || ',' || field_value::text || ']', 'UTF8'
    )), 'hex');
  END IF;

  SELECT p.* INTO profile FROM ibeseech.member_profiles p WHERE p.account_id=owner_id;
  SELECT d.* INTO draft FROM ibeseech.onboarding_drafts d WHERE d.profile_id=profile.id;
  IF draft.requirements_version IS NOT NULL AND draft.requirements_version<>required_version THEN
    RETURN '{"outcome":"conflict"}';
  END IF;
  IF operation_id IS NOT NULL THEN
    SELECT w.* INTO previous FROM ibeseech.onboarding_writes w
      WHERE w.profile_id=profile.id AND w.operation_id=onboarding_draft.operation_id;
    IF FOUND THEN
      IF previous.fingerprint IS DISTINCT FROM request_fingerprint THEN RETURN '{"outcome":"conflict"}'; END IF;
    ELSE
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
        VALUES(profile.id,onboarding_draft.operation_id,request_fingerprint,draft.revision);
    END IF;
  END IF;
  visible_answers := coalesce(draft.answers,'{}'::jsonb);
  -- Leave legacy answers in storage until the member chooses a supported value.
  SELECT coalesce(array_agg(entry->>'key'),'{}'::text[]) INTO obsolete_choices
  FROM jsonb_array_elements(fields) AS field(entry)
  WHERE jsonb_typeof(visible_answers->(entry->>'key'))='string'
    AND NOT ibeseech.onboarding_answer_format(entry,visible_answers->>(entry->>'key'));
  visible_answers := visible_answers - obsolete_choices;
  IF NOT coalesce(visible_answers->>'educationLevel'=ANY(ibeseech.onboarding_school_levels()),false) THEN
    -- Mark a conditionally skipped school as complete without overwriting a previous answer.
    visible_answers := (visible_answers - 'school') ||
      CASE WHEN visible_answers ? 'educationLevel' THEN '{"school":null}'::jsonb ELSE '{}'::jsonb END;
  END IF;
  RETURN jsonb_build_object('outcome','ok','revision',coalesce(draft.revision,0),'answers',visible_answers,'fields',fields);
END
$$;
COMMIT;
