BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN RAISE EXCEPTION 'Profile objects require the dedicated migration role' USING ERRCODE='42501';
  END IF;
END
$owner$;

CREATE TABLE ibeseech.member_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL UNIQUE REFERENCES ibeseech.accounts(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
CREATE TABLE ibeseech.onboarding_drafts (
  profile_id uuid PRIMARY KEY REFERENCES ibeseech.member_profiles(id) ON DELETE RESTRICT,
  revision integer NOT NULL CHECK (revision > 0),
  requirements_version integer NOT NULL CHECK (requirements_version > 0),
  answers jsonb NOT NULL CHECK (jsonb_typeof(answers)='object' AND octet_length(answers::text)<=30000),
  updated_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
CREATE TABLE ibeseech.onboarding_writes (
  profile_id uuid NOT NULL REFERENCES ibeseech.member_profiles(id) ON DELETE RESTRICT,
  operation_id uuid NOT NULL,
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  revision integer NOT NULL CHECK (revision > 0),
  PRIMARY KEY (profile_id,operation_id)
);

DO $access$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['member_profiles','onboarding_drafts','onboarding_writes'] LOOP
    EXECUTE format('ALTER TABLE ibeseech.%I ENABLE ROW LEVEL SECURITY',table_name);
    EXECUTE format('ALTER TABLE ibeseech.%I FORCE ROW LEVEL SECURITY',table_name);
    EXECUTE format('REVOKE ALL ON ibeseech.%I FROM PUBLIC, ibeseech_runtime, ibeseech_staff_runtime',table_name);
    EXECUTE format('CREATE POLICY profile_owner ON ibeseech.%I TO ibeseech_migrator USING (true) WITH CHECK (true)',table_name);
  END LOOP;
END
$access$;

-- The application supplies the already-verified session reference and access
-- digest. Match them again under the existing account/session serialization lock.
CREATE FUNCTION ibeseech.onboarding_draft(
  owner_id uuid, session_id uuid, verified_digest text, request_environment text,
  required_version integer, operation_id uuid, expected_revision integer,
  request_fingerprint text, response_patch jsonb
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  profile ibeseech.member_profiles;
  draft ibeseech.onboarding_drafts;
  previous ibeseech.onboarding_writes;
BEGIN
  IF request_environment NOT IN ('local','development') THEN RETURN '{"outcome":"denied"}'; END IF;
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
  RETURN jsonb_build_object('outcome','ok','revision',coalesce(draft.revision,0),'answers',coalesce(draft.answers,'{}'::jsonb));
END
$$;
REVOKE ALL ON FUNCTION ibeseech.onboarding_draft(uuid,uuid,text,text,integer,uuid,integer,text,jsonb)
  FROM PUBLIC, ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.onboarding_draft(uuid,uuid,text,text,integer,uuid,integer,text,jsonb)
  TO ibeseech_runtime;
COMMIT;
