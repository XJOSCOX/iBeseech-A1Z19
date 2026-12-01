BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN RAISE EXCEPTION 'Onboarding configuration requires the dedicated migration role' USING ERRCODE='42501'; END IF;
END
$owner$;

CREATE TABLE ibeseech.onboarding_configuration_versions (
  revision integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  settings jsonb NOT NULL CHECK (jsonb_typeof(settings)='object'),
  previous_revision integer REFERENCES ibeseech.onboarding_configuration_versions(revision),
  restored_from integer REFERENCES ibeseech.onboarding_configuration_versions(revision),
  published_by uuid REFERENCES ibeseech.authorization_staff(id),
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 200),
  transitioned_incomplete boolean NOT NULL DEFAULT false,
  published_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
CREATE TABLE ibeseech.onboarding_configuration_head (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  revision integer NOT NULL REFERENCES ibeseech.onboarding_configuration_versions(revision)
);
CREATE TABLE ibeseech.onboarding_configuration_draft (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  generation integer NOT NULL CHECK (generation > 0),
  base_revision integer NOT NULL REFERENCES ibeseech.onboarding_configuration_versions(revision),
  settings jsonb NOT NULL CHECK (jsonb_typeof(settings)='object'),
  changed_by uuid NOT NULL REFERENCES ibeseech.authorization_staff(id)
);
CREATE TABLE ibeseech.onboarding_configuration_assignments (
  account_id uuid PRIMARY KEY REFERENCES ibeseech.accounts(id) ON DELETE CASCADE,
  revision integer NOT NULL REFERENCES ibeseech.onboarding_configuration_versions(revision)
);

DO $access$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['onboarding_configuration_versions','onboarding_configuration_head',
    'onboarding_configuration_draft','onboarding_configuration_assignments'] LOOP
    EXECUTE format('ALTER TABLE ibeseech.%I ENABLE ROW LEVEL SECURITY',relation);
    EXECUTE format('ALTER TABLE ibeseech.%I FORCE ROW LEVEL SECURITY',relation);
    EXECUTE format('REVOKE ALL ON ibeseech.%I FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime',relation);
    EXECUTE format('CREATE POLICY onboarding_configuration_owner ON ibeseech.%I TO ibeseech_migrator USING (true) WITH CHECK (true)',relation);
  END LOOP;
END
$access$;

-- Seed from the verified P6 definitions before replacing their accessors.
WITH baseline AS (
  INSERT INTO ibeseech.onboarding_configuration_versions(settings,reason) VALUES (
    jsonb_build_object(
      'fields',(SELECT jsonb_agg(f || jsonb_build_object('enabled',
        f->>'key' NOT IN ('prompt1','prompt2','prompt3','prompt4','prompt5','preferredAgeRange','preferredDistance'))
        ORDER BY ordinal) FROM jsonb_array_elements(ibeseech.onboarding_fields(1)) WITH ORDINALITY AS a(f,ordinal)),
      'media',ibeseech.profile_media_policy() || '{"minVideos":0,"compressionPreset":"balanced"}'::jsonb,
      'dating',ibeseech.dating_preference_policy()
    ),'Verified P6 baseline'
  ) RETURNING revision
)
INSERT INTO ibeseech.onboarding_configuration_head(revision) SELECT revision FROM baseline;

INSERT INTO ibeseech.onboarding_configuration_assignments(account_id,revision)
  SELECT a.id,h.revision FROM ibeseech.accounts a CROSS JOIN ibeseech.onboarding_configuration_head h
  WHERE a.onboarding_completed_at IS NULL;

ALTER TABLE ibeseech.profile_media ADD COLUMN configuration_revision integer NOT NULL DEFAULT 1
  REFERENCES ibeseech.onboarding_configuration_versions(revision);

CREATE FUNCTION ibeseech.onboarding_configuration_current()
RETURNS integer LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT revision FROM ibeseech.onboarding_configuration_head WHERE singleton
$$;

CREATE FUNCTION ibeseech.onboarding_configuration(integer)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT settings FROM ibeseech.onboarding_configuration_versions WHERE revision=$1
$$;

CREATE FUNCTION ibeseech.onboarding_configuration_effective(owner_id uuid)
RETURNS integer LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE WHEN a.onboarding_completed_at IS NULL THEN
    coalesce(p.revision,ibeseech.onboarding_configuration_current())
    ELSE ibeseech.onboarding_configuration_current() END
  FROM ibeseech.accounts a LEFT JOIN ibeseech.onboarding_configuration_assignments p ON p.account_id=a.id
  WHERE a.id=owner_id
$$;

CREATE FUNCTION ibeseech.assign_onboarding_configuration()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  PERFORM pg_advisory_xact_lock_shared(61924,1);
  INSERT INTO ibeseech.onboarding_configuration_assignments(account_id,revision)
  VALUES(NEW.id,ibeseech.onboarding_configuration_current());
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION ibeseech.assign_onboarding_configuration() FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;
CREATE TRIGGER assign_onboarding_configuration
AFTER INSERT ON ibeseech.accounts
FOR EACH ROW EXECUTE FUNCTION ibeseech.assign_onboarding_configuration();

CREATE FUNCTION ibeseech.onboarding_configuration_fields(revision integer)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce(jsonb_agg(f-'enabled' ORDER BY ordinal),'[]')
  FROM jsonb_array_elements(ibeseech.onboarding_configuration(revision)->'fields') WITH ORDINALITY AS a(f,ordinal)
  WHERE f->'enabled'='true'::jsonb
$$;

CREATE OR REPLACE FUNCTION ibeseech.onboarding_fields(required_version integer)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE WHEN required_version=1 THEN ibeseech.onboarding_configuration_fields(ibeseech.onboarding_configuration_current()) END
$$;

CREATE OR REPLACE FUNCTION ibeseech.profile_media_policy()
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT ibeseech.onboarding_configuration(ibeseech.onboarding_configuration_current())->'media'
$$;

CREATE OR REPLACE FUNCTION ibeseech.dating_preference_policy()
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT ibeseech.onboarding_configuration(ibeseech.onboarding_configuration_current())->'dating'
$$;

CREATE OR REPLACE FUNCTION ibeseech.onboarding_answer_format(field jsonb, answer text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN field->>'key'='height' THEN answer ~ '^[1-9][0-9]{0,2} cm$'
    WHEN field->>'multiple'='true' THEN
      cardinality(parts) BETWEEN coalesce((field->>'minSelections')::integer,1)
        AND coalesce((field->>'maxSelections')::integer,jsonb_array_length(field->'options'))
      AND (field->'options') ?& parts
      AND cardinality(parts)=(SELECT count(DISTINCT part) FROM unnest(parts) AS selection(part))
    WHEN field ? 'options' THEN (field->'options') ? answer
    ELSE true END
  FROM (SELECT string_to_array(answer,',') AS parts) AS parsed
$$;

CREATE FUNCTION ibeseech.onboarding_configuration_errors(proposed jsonb)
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

INSERT INTO ibeseech.authorization_capabilities (id,enabled,eligible_roles,recent_auth,delegable,package_allowed)
VALUES ('onboarding.configuration.view',true,ARRAY['founder','administrator'],true,false,false),
       ('onboarding.configuration.edit',true,ARRAY['founder','administrator'],true,false,false),
       ('onboarding.configuration.publish',true,ARRAY['founder'],true,false,false);

CREATE FUNCTION ibeseech.staff_onboarding_configuration_api(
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
  IF NOT coalesce(ibeseech.authorization_recent(env,active_session.context_id),false)
    OR NOT ibeseech.admin_has(actor,'onboarding.configuration.view','global',NULL) THEN RETURN denied; END IF;
  IF operation IN ('onboarding.publish','onboarding.rollback') THEN
    -- Serialize publication with authenticated member operations, including media reservations.
    PERFORM pg_advisory_xact_lock(61924,1);
  END IF;
  current_revision := ibeseech.onboarding_configuration_current();
  SELECT * INTO draft FROM ibeseech.onboarding_configuration_draft WHERE singleton;
  IF operation='onboarding.state' THEN
    RETURN jsonb_build_object('ok',true,'revision',current_revision,
      'published',ibeseech.onboarding_configuration(current_revision),'draft',to_jsonb(draft),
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
    proposed := coalesce(input->'settings',source.settings,draft.settings);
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
    RETURN jsonb_build_object('ok',true,'draft',to_jsonb(draft));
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
    proposed := source.settings;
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
REVOKE ALL ON FUNCTION ibeseech.onboarding_configuration_current(),
  ibeseech.onboarding_configuration(integer),ibeseech.onboarding_configuration_effective(uuid),
  ibeseech.onboarding_configuration_fields(integer),ibeseech.onboarding_configuration_errors(jsonb),
  ibeseech.staff_onboarding_configuration_api(text,text,text,jsonb)
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;

-- Member executors read the assigned policy under the publication lock.
CREATE OR REPLACE FUNCTION ibeseech.onboarding_draft(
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
      WHERE w.profile_id=profile.id AND w.operation_id=onboarding_draft.operation_id;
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
        VALUES(profile.id,onboarding_draft.operation_id,request_fingerprint,draft.revision);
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

REVOKE ALL ON FUNCTION ibeseech.onboarding_draft(uuid,uuid,text,text,integer,uuid,integer,jsonb,integer)
  FROM PUBLIC,ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.onboarding_draft(uuid,uuid,text,text,integer,uuid,integer,jsonb,integer)
  TO ibeseech_runtime;

CREATE OR REPLACE FUNCTION ibeseech.onboarding_draft(
  owner_id uuid, session_id uuid, verified_digest text, request_environment text,
  required_version integer, operation_id uuid, expected_revision integer, response_patch jsonb
) RETURNS jsonb LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT ibeseech.onboarding_draft($1,$2,$3,$4,$5,$6,$7,$8,NULL)
$$;

CREATE OR REPLACE FUNCTION ibeseech.dating_preference_draft(
  owner_id uuid, session_id uuid, verified_digest text, environment_name text,
  required_version integer, op uuid, expected_revision integer, field_key text, supplied_value jsonb
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  base jsonb;
  policy jsonb;
  profile uuid;
  draft ibeseech.dating_preferences;
  edits jsonb;
  matched_city text;
  city_source text;
  current_location jsonb;
  prior text;
  fingerprint text;
  semantic_value jsonb := supplied_value;
  lat numeric;
  lon numeric;
  captured_at_ms numeric;
  point extensions.geography;
  modes jsonb;
  allowed boolean := environment_name='local';
BEGIN
  -- Reuse the existing session, legal, restriction and account serialization boundary.
  base := ibeseech.onboarding_draft(owner_id,session_id,verified_digest,environment_name,1,NULL,NULL,NULL);
  IF base->>'outcome' <> 'ok' THEN RETURN base; END IF;
  policy := ibeseech.onboarding_configuration((base->>'configurationRevision')::integer)->'dating';
  IF required_version IS DISTINCT FROM (policy->>'version')::integer THEN RETURN '{"outcome":"invalid"}'; END IF;
  SELECT id INTO profile FROM ibeseech.member_profiles WHERE account_id=owner_id;
  SELECT d.* INTO draft FROM ibeseech.dating_preferences d WHERE d.profile_id=profile;
  edits := coalesce(draft.answers,'{}');
  IF op IS NULL THEN
    IF expected_revision IS NOT NULL OR field_key IS NOT NULL OR supplied_value IS NOT NULL THEN RETURN '{"outcome":"invalid"}'; END IF;
  ELSE
    IF profile IS NULL OR expected_revision IS NULL OR expected_revision NOT BETWEEN 0 AND 2147483646
      OR field_key IS NULL OR supplied_value IS NULL OR octet_length(supplied_value::text)>1024 THEN
      RETURN '{"outcome":"invalid"}';
    END IF;

    CASE field_key
      WHEN 'radius' THEN
        IF jsonb_typeof(supplied_value)<>'number' OR supplied_value::text !~ '^[0-9]{1,3}$'
          THEN RETURN '{"outcome":"invalid"}'; END IF;
        IF supplied_value::text::integer NOT BETWEEN (policy->>'minMiles')::integer AND (policy->>'maxMiles')::integer
          OR mod(supplied_value::text::integer-(policy->>'minMiles')::integer,(policy->>'stepMiles')::integer)<>0
          THEN RETURN '{"outcome":"invalid"}'; END IF;
      WHEN 'unit' THEN
        IF supplied_value NOT IN ('"mi"'::jsonb,'"km"'::jsonb) THEN RETURN '{"outcome":"invalid"}'; END IF;
      WHEN 'ageRange' THEN
        IF supplied_value<>'null'::jsonb THEN
          IF jsonb_typeof(supplied_value)<>'array' THEN RETURN '{"outcome":"invalid"}'; END IF;
          IF jsonb_array_length(supplied_value)<>2 OR jsonb_typeof(supplied_value->0)<>'number'
            OR jsonb_typeof(supplied_value->1)<>'number' OR supplied_value->>0 !~ '^[0-9]{2,4}$'
            OR supplied_value->>1 !~ '^[0-9]{2,4}$' THEN RETURN '{"outcome":"invalid"}'; END IF;
          IF (supplied_value->>0)::integer<18 OR (supplied_value->>0)::integer>(supplied_value->>1)::integer
            THEN RETURN '{"outcome":"invalid"}'; END IF;
        END IF;
      WHEN 'modes' THEN
        IF jsonb_typeof(supplied_value)<>'object' THEN RETURN '{"outcome":"invalid"}'; END IF;
        IF EXISTS (SELECT FROM jsonb_each(supplied_value) x
          WHERE NOT (policy->'requiredModes' ? x.key) OR x.value NOT IN ('"required"'::jsonb,'"flexible"'::jsonb))
          THEN RETURN '{"outcome":"invalid"}'; END IF;
      WHEN 'foreground' THEN
        IF NOT allowed OR jsonb_typeof(supplied_value)<>'object' THEN RETURN '{"outcome":"invalid"}'; END IF;
        IF (SELECT count(*) FROM jsonb_object_keys(supplied_value))<>3
          OR jsonb_typeof(supplied_value->'latitude') IS DISTINCT FROM 'number'
          OR jsonb_typeof(supplied_value->'longitude') IS DISTINCT FROM 'number'
          OR jsonb_typeof(supplied_value->'capturedAtMs') IS DISTINCT FROM 'number'
          THEN RETURN '{"outcome":"invalid"}'; END IF;
        lat := (supplied_value->>'latitude')::numeric;
        lon := (supplied_value->>'longitude')::numeric;
        captured_at_ms := (supplied_value->>'capturedAtMs')::numeric;
        IF lat NOT BETWEEN -90 AND 90 OR lon NOT BETWEEN -180 AND 180
          THEN RETURN '{"outcome":"invalid"}'; END IF;
        point := extensions.st_setsrid(extensions.st_makepoint(lon::float8,lat::float8),4326)::extensions.geography;
        SELECT c.code INTO matched_city FROM ibeseech.dating_city c
          WHERE extensions.st_dwithin(c.center,point,50000)
          ORDER BY extensions.st_distance(c.center,point),c.code LIMIT 1;
        city_source := 'foreground';
        semantic_value := to_jsonb(matched_city);
      ELSE
        IF NOT (policy->'lifestyleFields' ? field_key) THEN RETURN '{"outcome":"invalid"}'; END IF;
        IF supplied_value<>'null'::jsonb THEN
          IF jsonb_typeof(supplied_value)<>'string' OR char_length(supplied_value #>> '{}') NOT BETWEEN 1 AND 80
            OR supplied_value #>> '{}' !~ '[^[:space:]]'
            OR supplied_value #>> '{}' ~ '[[:cntrl:]]' THEN RETURN '{"outcome":"invalid"}'; END IF;
          IF field_key='relationshipStructure' AND NOT EXISTS (
            SELECT FROM jsonb_array_elements(base->'fields') AS f(definition)
            WHERE f.definition->>'key'=field_key AND (f.definition->'options') ? (supplied_value #>> '{}')
          ) THEN RETURN '{"outcome":"invalid"}'; END IF;
        END IF;
    END CASE;

    IF city_source IS NOT NULL AND matched_city IS NULL THEN RETURN '{"outcome":"invalid"}'; END IF;
    fingerprint := encode(sha256(convert_to(jsonb_build_array(required_version,expected_revision,field_key,semantic_value)::text,'UTF8')),'hex');
    SELECT w.fingerprint INTO prior FROM ibeseech.dating_preference_writes w WHERE w.profile_id=profile AND w.operation_id=op;
    IF FOUND THEN
      IF prior IS DISTINCT FROM fingerprint THEN RETURN '{"outcome":"conflict"}'; END IF;
    ELSE
      IF expected_revision<>coalesce(draft.revision,0) THEN RETURN '{"outcome":"conflict"}'; END IF;
      IF city_source='foreground' AND captured_at_ms NOT BETWEEN
        extract(epoch FROM statement_timestamp()-interval '15 minutes')*1000
        AND extract(epoch FROM statement_timestamp()+interval '5 seconds')*1000
        THEN RETURN '{"outcome":"invalid"}'; END IF;
      IF city_source IS NOT NULL THEN
        INSERT INTO ibeseech.dating_location(profile_id,city_code,source)
          VALUES(profile,matched_city,city_source)
          ON CONFLICT (profile_id) DO UPDATE SET city_code=excluded.city_code,source=excluded.source;
      ELSE
        edits := edits || jsonb_build_object(field_key,supplied_value);
        modes := coalesce(edits->'modes','{}');
        IF EXISTS (
          SELECT FROM jsonb_each_text(modes) AS m(key,mode)
          WHERE mode='required' AND key<>'radius'
            AND coalesce(
              CASE WHEN key IN ('datingPreference','relationshipIntentions') THEN (base->'answers')->key
                   ELSE edits->key END, 'null'::jsonb)='null'::jsonb
        ) THEN RETURN '{"outcome":"invalid"}'; END IF;
      END IF;
      INSERT INTO ibeseech.dating_preferences(profile_id,version,revision,answers)
        VALUES(profile,required_version,1,edits)
        ON CONFLICT (profile_id) DO UPDATE SET revision=dating_preferences.revision+1,answers=excluded.answers
        RETURNING * INTO draft;
      INSERT INTO ibeseech.dating_preference_writes VALUES(profile,op,fingerprint);
    END IF;
  END IF;

  IF allowed THEN
    SELECT jsonb_build_object('code',c.code,'label',c.label,'source',location.source) INTO current_location
    FROM ibeseech.dating_location location JOIN ibeseech.dating_city c ON c.code=location.city_code
    WHERE location.profile_id=profile;
  END IF;
  RETURN jsonb_build_object(
    'outcome','ok','policy',policy || jsonb_build_object('structureOptions',coalesce((
      SELECT definition->'options' FROM jsonb_array_elements(base->'fields') AS f(definition)
      WHERE f.definition->>'key'='relationshipStructure'
    ),'[]'::jsonb)),'configurationRevision',base->'configurationRevision','revision',coalesce(draft.revision,0),
    'answers',jsonb_strip_nulls(jsonb_build_object('datingPreference',base->'answers'->'datingPreference',
      'relationshipIntentions',base->'answers'->'relationshipIntentions')),
    'preferences',coalesce(draft.answers,'{}'::jsonb),
    'syntheticLocation',allowed,'location',current_location,'usableDatingLocation',current_location IS NOT NULL,
    'cities','[]'::jsonb,
    'discoveryEligible',false
  );
END
$$;

CREATE OR REPLACE FUNCTION ibeseech.dating_radius_contains(
  viewer_profile uuid, subject_profile uuid, expected_catalog text
) RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  WITH policy AS (
    SELECT ibeseech.onboarding_configuration(ibeseech.onboarding_configuration_effective(p.account_id))->'dating' AS limits
    FROM ibeseech.member_profiles p WHERE p.id=viewer_profile
  ),
  active AS (SELECT version FROM ibeseech.location_catalog WHERE active AND version=expected_catalog),
  origins AS (
    SELECT p.id, coalesce(d.precise_point,d.coarse_point,dc.center) AS point
    FROM active
    JOIN ibeseech.member_profiles p ON p.id IN (viewer_profile,subject_profile)
    LEFT JOIN ibeseech.device_dating_location d
      ON d.profile_id=p.id AND d.version=active.version AND d.expires_at>statement_timestamp()
    LEFT JOIN ibeseech.location_city_reference dc ON (dc.version,dc.geoname_id)=(d.version,d.city_id)
  )
  SELECT coalesce((
    SELECT extensions.st_dwithin(v.point,s.point,
      coalesce((pref.answers->>'radius')::integer,(policy.limits->>'defaultMiles')::integer)*1609.344)
    FROM policy CROSS JOIN origins v CROSS JOIN origins s
    LEFT JOIN ibeseech.dating_preferences pref ON pref.profile_id=viewer_profile
    WHERE v.id=viewer_profile AND s.id=subject_profile AND v.id<>s.id
      AND v.point IS NOT NULL AND s.point IS NOT NULL
  ),false)
$$;

CREATE OR REPLACE FUNCTION ibeseech.profile_media_command_internal(
  owner_id uuid, session_id uuid, verified_digest text, environment_name text,
  action text, media_id uuid, params jsonb, expected_catalog text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  base jsonb;
  policy jsonb;
  selected_policy jsonb;
  configuration_revision integer;
  eligible_videos integer;
  profile uuid;
  media ibeseech.profile_media;
  lease ibeseech.profile_media_attempts;
  replacement ibeseech.profile_media;
  replace_target uuid;
  item_kind text;
  mime text;
  quota integer;
  original_bytes integer;
  output_bytes integer;
  output_width integer;
  output_height integer;
  output_duration integer;
  max_side integer;
  short_side integer;
  asset_count integer;
  positions jsonb;
  stored_order jsonb;
  eligible_photos integer;
  usable_location boolean;
BEGIN
  base := ibeseech.onboarding_draft(owner_id,session_id,verified_digest,environment_name,1,NULL,NULL,NULL);
  IF base->>'outcome'<>'ok' THEN RETURN '{"outcome":"denied"}'; END IF;
  configuration_revision := (base->>'configurationRevision')::integer;
  policy := ibeseech.onboarding_configuration(configuration_revision)->'media';
  SELECT id INTO profile FROM ibeseech.member_profiles WHERE account_id=owner_id;
  IF profile IS NULL OR (NOT EXISTS (SELECT FROM ibeseech.accounts a
    WHERE a.id=owner_id AND a.onboarding_completed_at IS NOT NULL)
    AND EXISTS (SELECT FROM unnest(ARRAY['firstName','sex','birthDate','datingPreference','relationshipIntentions']) AS core(key)
      WHERE base->'answers'->>core.key IS NULL)) THEN RETURN '{"outcome":"conflict"}'; END IF;
  IF action NOT IN ('list','init','grant','claim','complete','reject','release','preview','reorder','delete')
    OR action IS NULL OR jsonb_typeof(params) IS DISTINCT FROM 'object' OR octet_length(params::text)>4096
    THEN RETURN '{"outcome":"invalid"}'; END IF;

  SELECT m.* INTO media FROM ibeseech.profile_media m WHERE m.id=media_id AND m.profile_id=profile;
  selected_policy := CASE WHEN media.id IS NULL THEN policy
    ELSE ibeseech.onboarding_configuration(media.configuration_revision)->'media' END;
  IF action='init' THEN
    item_kind := params->>'kind';
    mime := params->>'mime';
    IF media_id IS NULL OR item_kind IS NULL OR item_kind NOT IN ('photo','video') OR mime IS NULL
      OR NOT ((selected_policy->(item_kind||'Types')) ? mime)
      OR jsonb_typeof(params->'bytes') IS DISTINCT FROM 'number'
      OR params->>'bytes' !~ '^[1-9][0-9]{0,7}$' THEN RETURN '{"outcome":"invalid"}'; END IF;
    original_bytes := (params->>'bytes')::integer;
    IF original_bytes > (selected_policy->>(item_kind||'OriginalMax'))::integer THEN RETURN '{"outcome":"invalid"}'; END IF;
    IF params->>'replaceId' IS NOT NULL THEN
      IF params->>'replaceId' !~ '^[0-9a-fA-F-]{36}$' THEN RETURN '{"outcome":"invalid"}'; END IF;
      BEGIN
        replace_target := (params->>'replaceId')::uuid;
      EXCEPTION WHEN invalid_text_representation THEN RETURN '{"outcome":"invalid"}';
      END;
    END IF;
    IF media.id IS NOT NULL THEN
      IF (item_kind,mime,original_bytes,replace_target) IS DISTINCT FROM
        (media.kind,media.original_mime,media.declared_bytes,media.replace_id) THEN RETURN '{"outcome":"conflict"}'; END IF;
    ELSE
      IF EXISTS (SELECT FROM ibeseech.profile_media m WHERE m.id=media_id) THEN RETURN '{"outcome":"conflict"}'; END IF;
      IF item_kind='video' AND (policy->>'maxVideos')::integer=0 THEN RETURN '{"outcome":"conflict"}'; END IF;
      SELECT count(*) INTO asset_count FROM ibeseech.profile_media m WHERE m.profile_id=profile AND m.kind=item_kind AND
        (m.state='review' OR (m.state IN ('pending','processing') AND m.expires_at>statement_timestamp()));
      IF replace_target IS NULL THEN
        IF asset_count>=(CASE item_kind WHEN 'photo' THEN (policy->>'maxPhotos')::integer ELSE (policy->>'maxVideos')::integer END)
          THEN RETURN '{"outcome":"conflict"}';
        END IF;
      ELSE
        SELECT m.* INTO replacement FROM ibeseech.profile_media m WHERE m.id=replace_target AND m.profile_id=profile AND m.kind=item_kind AND m.state='review';
        IF replacement.id IS NULL OR EXISTS (SELECT FROM ibeseech.profile_media m
          WHERE m.profile_id=profile AND m.replace_id=replace_target AND m.state IN ('pending','processing')
            AND m.expires_at>statement_timestamp()) THEN RETURN '{"outcome":"conflict"}'; END IF;
      END IF;
      IF (SELECT count(*) FROM ibeseech.profile_media m WHERE m.profile_id=profile AND m.created_at>statement_timestamp()-interval '1 day')
        >= (policy->>'dailyIntents')::integer THEN RETURN '{"outcome":"conflict"}'; END IF;
      SELECT coalesce(sum(CASE WHEN NOT m.original_cleaned THEN m.declared_bytes ELSE 0 END +
        coalesce(m.processed_bytes,CASE WHEN m.attempt_id IS NOT NULL OR
          (m.state IN ('pending','processing') AND m.expires_at>statement_timestamp())
          THEN (ibeseech.onboarding_configuration(m.configuration_revision)->'media'->>(m.kind||'TargetMax'))::integer ELSE 0 END)),0)
        INTO quota FROM ibeseech.profile_media m WHERE m.profile_id=profile;
      IF quota + original_bytes + (policy->>(item_kind||'TargetMax'))::integer > (policy->>'quotaBytes')::integer
        THEN RETURN '{"outcome":"conflict"}'; END IF;
      INSERT INTO ibeseech.profile_media(id,profile_id,kind,original_mime,declared_bytes,replace_id,state,expires_at,configuration_revision)
        VALUES(media_id,profile,item_kind,mime,original_bytes,replace_target,'pending',
          statement_timestamp()+make_interval(secs=>(policy->>'uploadSeconds')::integer),configuration_revision)
        RETURNING * INTO media;
    END IF;
  ELSIF action='reorder' THEN
    positions := params->'order';
    IF jsonb_typeof(positions) IS DISTINCT FROM 'array' OR jsonb_typeof(params->'expectedOrder') IS DISTINCT FROM 'array'
      THEN RETURN '{"outcome":"invalid"}'; END IF;
    SELECT coalesce(jsonb_agg(m.id ORDER BY m.position,m.id),'[]'::jsonb) INTO stored_order
      FROM ibeseech.profile_media m WHERE m.profile_id=profile AND m.kind='photo' AND m.state='review';
    IF stored_order<>positions AND stored_order IS DISTINCT FROM params->'expectedOrder'
      THEN RETURN '{"outcome":"conflict"}'; END IF;
    IF jsonb_array_length(positions)<>(SELECT count(*) FROM ibeseech.profile_media m WHERE m.profile_id=profile AND m.kind='photo' AND m.state='review')
      OR jsonb_array_length(positions)<>(SELECT count(DISTINCT value) FROM jsonb_array_elements_text(positions))
      OR EXISTS (SELECT FROM jsonb_array_elements_text(positions) e(value) WHERE NOT EXISTS (
        SELECT FROM ibeseech.profile_media m WHERE m.id::text=e.value AND m.profile_id=profile AND m.kind='photo' AND m.state='review'))
      THEN RETURN '{"outcome":"conflict"}'; END IF;
    UPDATE ibeseech.profile_media m SET position=e.ordinality-1
      FROM jsonb_array_elements_text(positions) WITH ORDINALITY AS e(value,ordinality)
      WHERE m.id::text=e.value AND m.profile_id=profile;
  ELSIF action<>'list' THEN
    IF media.id IS NULL THEN RETURN '{"outcome":"denied"}'; END IF;
    IF action='delete' THEN
      UPDATE ibeseech.profile_media m SET state='deleted' WHERE m.id=media.id RETURNING * INTO media;
    ELSIF action='preview' THEN
      IF media.state<>'review' THEN RETURN '{"outcome":"denied"}'; END IF;
    ELSIF action='grant' THEN
      IF media.state<>'pending' OR media.expires_at<=statement_timestamp() THEN RETURN '{"outcome":"conflict"}'; END IF;
    ELSIF action='claim' THEN
      IF media.state<>'review' THEN
        SELECT a.* INTO lease FROM ibeseech.profile_media_attempts a WHERE a.id=media.attempt_id;
        IF media.state NOT IN ('pending','processing') OR media.expires_at<=statement_timestamp()
          OR (media.state='processing' AND lease.deadline>statement_timestamp()) THEN RETURN '{"outcome":"conflict"}'; END IF;
        INSERT INTO ibeseech.profile_media_attempts VALUES(gen_random_uuid(),media.id,
          statement_timestamp()+make_interval(secs=>(selected_policy->>'attemptSeconds')::integer),false) RETURNING * INTO lease;
        UPDATE ibeseech.profile_media m SET state='processing',attempt_id=lease.id WHERE m.id=media.id RETURNING * INTO media;
      END IF;
    ELSE
      SELECT a.* INTO lease FROM ibeseech.profile_media_attempts a WHERE a.id=media.attempt_id;
      IF media.state<>'processing' OR params->>'attemptId' IS DISTINCT FROM lease.id::text
        OR lease.deadline<=statement_timestamp() THEN RETURN '{"outcome":"conflict"}'; END IF;
      IF action='complete' THEN
        IF EXISTS (SELECT FROM jsonb_each_text(params) p(k,v)
          WHERE p.k IN ('width','height','durationMs','bytes') AND p.v !~ '^[1-9][0-9]{0,7}$')
          THEN RETURN '{"outcome":"invalid"}'; END IF;
        output_bytes := (params->>'bytes')::integer;
        output_width := (params->>'width')::integer;
        output_height := (params->>'height')::integer;
        output_duration := (params->>'durationMs')::integer;
        max_side := (selected_policy->>(media.kind||'MaxSide'))::integer;
        short_side := (selected_policy->>(media.kind||'ShortSide'))::integer;
        IF output_bytes IS NULL OR output_bytes>(selected_policy->>(media.kind||'TargetMax'))::integer OR
          output_width IS NULL OR output_height IS NULL OR greatest(output_width,output_height)>max_side OR
          least(output_width,output_height)>short_side OR
          (media.kind='video' AND (output_duration IS NULL OR output_duration NOT BETWEEN (selected_policy->>'minDurationMs')::integer AND (selected_policy->>'maxDurationMs')::integer))
          OR (media.kind='photo' AND output_duration IS NOT NULL) THEN RETURN '{"outcome":"invalid"}'; END IF;
        IF media.replace_id IS NOT NULL THEN
          UPDATE ibeseech.profile_media m SET state='deleted' WHERE m.id=media.replace_id AND m.profile_id=profile AND m.state='review'
            RETURNING * INTO replacement;
        END IF;
        IF replacement.id IS NULL AND (SELECT count(*) FROM ibeseech.profile_media m
          WHERE m.profile_id=profile AND m.kind=media.kind AND m.state='review')>=
          (CASE media.kind WHEN 'photo' THEN (selected_policy->>'maxPhotos')::integer ELSE (selected_policy->>'maxVideos')::integer END)
          THEN RETURN '{"outcome":"conflict"}'; END IF;
        UPDATE ibeseech.profile_media m SET state='review',width=output_width,height=output_height,duration_ms=output_duration,
          processed_bytes=output_bytes,position=coalesce(replacement.position,(
            SELECT coalesce(max(p.position)+1,0) FROM ibeseech.profile_media p WHERE p.profile_id=profile AND p.kind=media.kind AND p.state='review'
          )) WHERE m.id=media.id RETURNING * INTO media;
      ELSE
        UPDATE ibeseech.profile_media m SET state=CASE action WHEN 'reject' THEN 'rejected' ELSE 'pending' END,attempt_id=NULL
          WHERE m.id=media.id RETURNING * INTO media;
      END IF;
    END IF;
  END IF;

  SELECT count(*) INTO eligible_photos FROM ibeseech.profile_media m WHERE m.profile_id=profile AND m.kind='photo' AND m.state='review';
  SELECT count(*) INTO eligible_videos FROM ibeseech.profile_media m WHERE m.profile_id=profile AND m.kind='video' AND m.state='review';
  SELECT EXISTS (
    SELECT FROM ibeseech.device_dating_location l
    JOIN ibeseech.location_catalog c ON c.version=l.version
    WHERE l.profile_id=profile AND c.active AND c.version=expected_catalog
      AND l.expires_at>statement_timestamp()
  ) INTO usable_location;
  RETURN jsonb_build_object('outcome','ok','policy',policy,'reservationPolicy',selected_policy,'selected',to_jsonb(media),'photoCount',eligible_photos,
    'mediaComplete',eligible_photos>=(policy->>'minPhotos')::integer
      AND eligible_videos>=(policy->>'minVideos')::integer,'discoveryEligible',false,
    'eligibility',jsonb_build_object('ageEligible',true,'requiredProfileFieldsComplete',true,'currentLegalAcceptance',true,
      'usableDatingLocation',usable_location,'levelOneVerification','pending','finalProfileReview','pending'),
    'items',coalesce((SELECT jsonb_agg(jsonb_build_object('id',m.id,'kind',m.kind,'state',m.state,'position',m.position,
      'expiresAt',m.expires_at,'mime',m.original_mime,'bytes',m.declared_bytes) ORDER BY m.position NULLS LAST,m.created_at,m.id)
      FROM ibeseech.profile_media m WHERE m.profile_id=profile AND m.state<>'deleted'
      AND (m.state='review' OR m.expires_at>statement_timestamp())), '[]'::jsonb));
END
$$;

CREATE OR REPLACE FUNCTION ibeseech.profile_media_member_command(
  owner_id uuid, session_id uuid, verified_digest text, environment_name text,
  action text, media_id uuid, params jsonb, expected_catalog text, use_member_storage boolean
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  prior_storage boolean;
  prior_slots integer;
  occupied_slots integer;
  allowed_slots integer;
  result jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock_shared(61924,1);
  IF media_id IS NOT NULL THEN
    PERFORM ibeseech.lock_session_account(owner_id);
    SELECT m.member_storage INTO prior_storage
    FROM ibeseech.profile_media m JOIN ibeseech.member_profiles p ON p.id=m.profile_id
    WHERE m.id=media_id AND p.account_id=owner_id;
    IF prior_storage AND NOT use_member_storage THEN
      RETURN '{"outcome":"denied"}';
    END IF;
    IF action IN ('init','complete') THEN
      prior_slots := ibeseech.profile_media_occupied_slots(owner_id);
    END IF;
  END IF;

  -- Roll back a successful inner mutation if it would increase an over-limit library.
  -- This also checks completion when the upload reservation has expired.
  BEGIN
    result := ibeseech.profile_media_command_internal(
      owner_id,session_id,verified_digest,environment_name,action,media_id,params,expected_catalog);
    IF prior_slots IS NOT NULL AND result->>'outcome'='ok' THEN
      occupied_slots := ibeseech.profile_media_occupied_slots(owner_id);
      allowed_slots := (CASE WHEN action='complete' THEN result->'reservationPolicy' ELSE result->'policy' END
        ->>'maxItems')::integer;
      IF action='init' AND params->>'kind'='photo' AND NOT EXISTS (
        SELECT FROM jsonb_array_elements(result->'items') a
        WHERE a->>'kind'='video' AND a->>'state' IN ('pending','processing','review')
      ) THEN
        allowed_slots := allowed_slots-(result->'policy'->>'minVideos')::integer;
      END IF;
      IF occupied_slots>prior_slots AND occupied_slots>allowed_slots THEN
        RAISE EXCEPTION USING ERRCODE='IB010', MESSAGE='Profile media limit reached';
      END IF;
    END IF;
  EXCEPTION WHEN SQLSTATE 'IB010' THEN
    RETURN '{"outcome":"conflict"}';
  END;

  IF use_member_storage AND action='init' AND prior_storage IS NULL AND result->>'outcome'='ok'
    AND jsonb_typeof(result->'selected')='object' THEN
    UPDATE ibeseech.profile_media SET member_storage=true WHERE id=media_id;
    result := jsonb_set(result,'{selected,member_storage}','true'::jsonb);
  END IF;
  RETURN result;
END
$$;

CREATE OR REPLACE FUNCTION ibeseech.profile_completion(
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
  policy jsonb;
  minimum_photos integer;
  minimum_videos integer;
  video_ids jsonb;
  missing text[];
  birthday date;
  today date := (statement_timestamp() AT TIME ZONE 'UTC')::date;
  review_token text;
  ready boolean;
  location_ready boolean;
BEGIN
  -- The shared owner path holds the transaction-scoped account lock and checks
  -- active session custody, current legal receipts and restrictions.
  base := ibeseech.onboarding_draft(owner_id,session_id,verified_digest,environment_name,1,NULL,NULL,NULL);
  IF base->>'outcome'<>'ok' THEN RETURN base; END IF;
  policy := ibeseech.onboarding_configuration((base->>'configurationRevision')::integer)->'media';
  minimum_photos := (policy->>'minPhotos')::integer;
  minimum_videos := (policy->>'minVideos')::integer;
  IF reviewed_token IS NOT NULL AND reviewed_token !~ '^[0-9a-f]{64}$' THEN
    RETURN '{"outcome":"invalid"}';
  END IF;

  SELECT a.onboarding_completed_at,p.id INTO completed_at,profile
  FROM ibeseech.accounts a LEFT JOIN ibeseech.member_profiles p ON p.account_id=a.id WHERE a.id=owner_id;
  SELECT coalesce(jsonb_agg(m.id ORDER BY m.position,m.id),'[]'::jsonb) INTO photo_ids
  FROM ibeseech.profile_media m WHERE m.profile_id=profile AND m.kind='photo' AND m.state='review';
  SELECT coalesce(jsonb_agg(m.id ORDER BY m.position,m.id),'[]'::jsonb) INTO video_ids
  FROM ibeseech.profile_media m WHERE m.profile_id=profile AND m.kind='video' AND m.state='review';
  SELECT array_agg(f->>'key' ORDER BY ordinal) INTO missing
  FROM jsonb_array_elements(base->'fields') WITH ORDINALITY AS fields(f,ordinal)
  WHERE (f->>'required')::boolean AND (f->>'key'<>'school' OR
    coalesce(base->'answers'->>'educationLevel'=ANY(ibeseech.onboarding_school_levels()),false)) AND (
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
  location_ready := coalesce((location_state->>'realLocation')::boolean,false)
    AND jsonb_typeof(location_state->'deviceCity')='object'
    AND coalesce((location_state->>'usableDatingLocation')::boolean,false);
  ready := cardinality(missing)=0 AND location_ready AND jsonb_array_length(photo_ids)>=minimum_photos
    AND jsonb_array_length(video_ids)>=minimum_videos;
  review_token := encode(sha256(convert_to(jsonb_build_array(
    owner_id,base->'revision',location_state->'revision',location_state->'location'->>'code',
    base->'configurationRevision',photo_ids,minimum_photos,video_ids,minimum_videos,missing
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
    'videoCount',jsonb_array_length(video_ids),'minVideos',minimum_videos,
    'datingCity',location_state->'deviceCity'->>'label',
    'datingRegionCode',location_state->'deviceCity'->>'regionCode','locationReady',location_ready,'ready',ready,
    'completed',completed_at IS NOT NULL AND completed_at<=statement_timestamp(),'reviewToken',review_token
  );
END
$$;

COMMIT;
