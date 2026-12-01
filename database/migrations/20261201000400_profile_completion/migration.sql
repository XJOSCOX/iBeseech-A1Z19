BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN RAISE EXCEPTION 'Profile completion requires the dedicated migrator' USING ERRCODE='42501';
  END IF;
END
$owner$;

-- A completed profile has access to its private dashboard. Discovery eligibility
-- remains a separate authority and continues to use the existing eligibility gate.
CREATE OR REPLACE FUNCTION ibeseech.password_account_routing(
  request_environment text, request_issuer text, request_subject text
) RETURNS TABLE (account_id uuid, routing text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT a.id, CASE
    WHEN NOT EXISTS (
      SELECT 1 FROM unnest(p.required_policy_keys) k(policy_key)
      WHERE NOT EXISTS (
        SELECT 1 FROM ibeseech.legal_receipts lr
        JOIN ibeseech.required_legal_policies r ON r.reference_id = lr.reference_id
        WHERE lr.account_id = a.id AND r.policy_key = k.policy_key
      )
    ) THEN CASE
      WHEN a.onboarding_completed_at IS NULL OR a.onboarding_completed_at > statement_timestamp() THEN 'onboarding_required'
      WHEN NOT a.eligible THEN 'dashboard_ready'
      ELSE 'member_eligible'
    END
    ELSE 'legal_required'
  END
  FROM ibeseech.provider_identities i
  JOIN ibeseech.accounts a ON a.id = i.account_id
  JOIN ibeseech.admission_policy p ON p.id AND p.environment = request_environment
  WHERE i.issuer = request_issuer AND i.subject = request_subject AND a.lifecycle = 'ACTIVE'
    AND cardinality(p.required_policy_keys) > 0
    AND EXISTS (
      SELECT 1 FROM ibeseech.required_legal_policies r
      WHERE r.policy_key = ANY(p.required_policy_keys)
      GROUP BY r.language HAVING count(*) = cardinality(p.required_policy_keys)
    )
    AND NOT EXISTS (
      SELECT 1 FROM ibeseech.account_restrictions r
      WHERE r.account_id = a.id AND r.starts_at <= statement_timestamp()
        AND (r.ends_at IS NULL OR r.ends_at > statement_timestamp())
    )
$$;

-- Extend the existing private draft authorization to completed members, including
-- the profile, media, preferences and privacy functions that reuse this boundary.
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
      AND r.routing IN ('onboarding_required','dashboard_ready','member_eligible') AND s.environment=request_environment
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

CREATE FUNCTION ibeseech.profile_completion(
  owner_id uuid, session_id uuid, verified_digest text, environment_name text,
  expected_catalog text, reviewed_token text
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  base jsonb;
  location_state jsonb;
  profile uuid;
  completed_at timestamptz;
  photo_ids jsonb;
  minimum_photos integer := (ibeseech.profile_media_policy()->>'minPhotos')::integer;
  missing text[];
  birthday date;
  today date := (statement_timestamp() AT TIME ZONE 'UTC')::date;
  review_token text;
  ready boolean;
BEGIN
  -- The shared owner path holds the transaction-scoped account lock and checks
  -- active session custody, current legal receipts and restrictions.
  base := ibeseech.onboarding_draft(owner_id,session_id,verified_digest,environment_name,1,NULL,NULL,NULL);
  IF base->>'outcome'<>'ok' THEN RETURN base; END IF;
  IF reviewed_token IS NOT NULL AND reviewed_token !~ '^[0-9a-f]{64}$' THEN
    RETURN '{"outcome":"invalid"}';
  END IF;

  SELECT a.onboarding_completed_at,p.id INTO completed_at,profile
  FROM ibeseech.accounts a LEFT JOIN ibeseech.member_profiles p ON p.account_id=a.id WHERE a.id=owner_id;
  SELECT coalesce(jsonb_agg(m.id ORDER BY m.position,m.id),'[]'::jsonb) INTO photo_ids
  FROM ibeseech.profile_media m WHERE m.profile_id=profile AND m.kind='photo' AND m.state='review';
  SELECT array_agg(f->>'key' ORDER BY ordinal) INTO missing
  FROM jsonb_array_elements(base->'fields') WITH ORDINALITY AS fields(f,ordinal)
  WHERE (f->>'required')::boolean AND (
    jsonb_typeof(base->'answers'->(f->>'key')) IS DISTINCT FROM 'string' OR
    base->'answers'->>(f->>'key') !~ '[^[:space:]]' OR
    char_length(base->'answers'->>(f->>'key'))>(f->>'max')::integer
  );
  missing := coalesce(missing,ARRAY[]::text[]);
  IF NOT ('birthDate'=ANY(missing)) THEN
    BEGIN
      IF base->'answers'->>'birthDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
        birthday := (base->'answers'->>'birthDate')::date;
      END IF;
    EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN
      birthday := NULL;
    END;
    IF birthday IS NULL OR birthday>today OR extract(year FROM today)-extract(year FROM birthday)
      - (to_char(today,'MM-DD') < to_char(birthday,'MM-DD'))::integer < 18 THEN
      missing := array_append(missing,'birthDate');
    END IF;
  END IF;

  location_state := ibeseech.dating_preferences_with_location(
    owner_id,session_id,verified_digest,environment_name,1,NULL,NULL,NULL,NULL,expected_catalog);
  IF location_state->>'outcome'<>'ok' THEN RETURN location_state; END IF;
  ready := cardinality(missing)=0 AND jsonb_array_length(photo_ids)>=minimum_photos;
  review_token := encode(sha256(convert_to(jsonb_build_array(
    owner_id,base->'revision',location_state->'revision',location_state->'location'->>'code',
    photo_ids,minimum_photos,missing
  )::text,'UTF8')),'hex');

  IF reviewed_token IS NOT NULL AND completed_at IS NULL THEN
    IF NOT ready OR reviewed_token IS DISTINCT FROM review_token THEN
      RETURN '{"outcome":"conflict"}';
    END IF;
    UPDATE ibeseech.accounts SET onboarding_completed_at=statement_timestamp()
    WHERE id=owner_id AND onboarding_completed_at IS NULL
    RETURNING onboarding_completed_at INTO completed_at;
  END IF;
  RETURN base || jsonb_build_object(
    'missingRequired',to_jsonb(missing),'photoCount',jsonb_array_length(photo_ids),'minPhotos',minimum_photos,
    'datingCity',location_state->'location'->>'label','ready',ready,
    'completed',completed_at IS NOT NULL AND completed_at<=statement_timestamp(),'reviewToken',review_token
  );
END
$$;
REVOKE ALL ON FUNCTION ibeseech.profile_completion(uuid,uuid,text,text,text,text)
  FROM PUBLIC,ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.profile_completion(uuid,uuid,text,text,text,text) TO ibeseech_runtime;

COMMIT;
