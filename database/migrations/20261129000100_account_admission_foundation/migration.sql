BEGIN;

CREATE TYPE ibeseech."AccountLifecycle" AS ENUM
  ('ACTIVE', 'SUSPENDED', 'BANNED', 'DEACTIVATED', 'PENDING_DELETION');
CREATE TYPE ibeseech."LegalReceiptKind" AS ENUM ('ACCEPTANCE', 'ACKNOWLEDGMENT');
CREATE TYPE ibeseech."AuthenticationMethod" AS ENUM ('PASSWORD', 'GOOGLE', 'EMAIL_OTP');
CREATE TYPE ibeseech."SessionState" AS ENUM ('ACTIVE', 'EXPIRED', 'REVOKED');
REVOKE ALL ON TYPE ibeseech."AccountLifecycle", ibeseech."LegalReceiptKind",
  ibeseech."AuthenticationMethod", ibeseech."SessionState" FROM PUBLIC;

CREATE TABLE ibeseech.accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lifecycle ibeseech."AccountLifecycle" NOT NULL DEFAULT 'ACTIVE',
  onboarding_completed_at timestamptz,
  eligible boolean NOT NULL DEFAULT false,
  admitted_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT accounts_timestamps_check CHECK (
    created_at <= admitted_at AND admitted_at <= updated_at
    AND (onboarding_completed_at IS NULL OR onboarding_completed_at >= admitted_at)
  )
);

CREATE TABLE ibeseech.account_restrictions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES ibeseech.accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  scope text NOT NULL CHECK (btrim(scope) <> ''),
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz CHECK (ends_at > starts_at)
);
CREATE INDEX account_restrictions_account_id_idx ON ibeseech.account_restrictions(account_id);

CREATE TABLE ibeseech.provider_identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES ibeseech.accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  issuer text NOT NULL CHECK (btrim(issuer) <> ''),
  subject text NOT NULL CHECK (btrim(subject) <> ''),
  verified_at timestamptz NOT NULL DEFAULT now(),
  verified_method ibeseech."AuthenticationMethod" NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX provider_identities_issuer_subject_key ON ibeseech.provider_identities(issuer, subject);
CREATE UNIQUE INDEX provider_identities_id_account_id_key ON ibeseech.provider_identities(id, account_id);
CREATE INDEX provider_identities_account_id_idx ON ibeseech.provider_identities(account_id);

CREATE TABLE ibeseech.tester_authorizations (
  slot smallint PRIMARY KEY CHECK (slot IN (1, 2)),
  issuer text NOT NULL CHECK (btrim(issuer) <> ''),
  subject text NOT NULL CHECK (btrim(subject) <> ''),
  enabled boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX tester_authorizations_issuer_subject_key ON ibeseech.tester_authorizations(issuer, subject);

CREATE TABLE ibeseech.admission_policy (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled boolean NOT NULL DEFAULT false,
  password_enabled boolean NOT NULL DEFAULT false,
  operational_maximum bigint CHECK (operational_maximum >= 0),
  required_policy_keys text[] NOT NULL DEFAULT '{}'
);

CREATE TABLE ibeseech.admission_operations (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES ibeseech.accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  provisioning uuid,
  tester_slot smallint NOT NULL REFERENCES ibeseech.tester_authorizations(slot) ON DELETE RESTRICT ON UPDATE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX admission_operations_account_id_key ON ibeseech.admission_operations(account_id);
CREATE UNIQUE INDEX admission_operations_provisioning_key ON ibeseech.admission_operations(provisioning);
CREATE UNIQUE INDEX admission_operations_tester_slot_key ON ibeseech.admission_operations(tester_slot);

CREATE TABLE ibeseech.legal_policy_references (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  policy_key text NOT NULL CHECK (btrim(policy_key) <> ''),
  version text NOT NULL CHECK (btrim(version) <> ''),
  language text NOT NULL CHECK (btrim(language) <> ''),
  digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
  kind ibeseech."LegalReceiptKind" NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX legal_policy_references_policy_key_version_language_key
  ON ibeseech.legal_policy_references(policy_key, version, language);
CREATE UNIQUE INDEX legal_policy_references_id_policy_key_language_key
  ON ibeseech.legal_policy_references(id, policy_key, language);

CREATE TABLE ibeseech.required_legal_policies (
  policy_key text NOT NULL,
  language text NOT NULL,
  reference_id uuid NOT NULL,
  PRIMARY KEY (policy_key, language),
  FOREIGN KEY (reference_id, policy_key, language)
    REFERENCES ibeseech.legal_policy_references(id, policy_key, language) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX required_legal_policies_reference_id_policy_key_language_key
  ON ibeseech.required_legal_policies(reference_id, policy_key, language);

CREATE TABLE ibeseech.legal_receipts (
  account_id uuid NOT NULL REFERENCES ibeseech.accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  reference_id uuid NOT NULL REFERENCES ibeseech.legal_policy_references(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, reference_id)
);
CREATE INDEX legal_receipts_reference_id_idx ON ibeseech.legal_receipts(reference_id);

CREATE TABLE ibeseech.account_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL,
  identity_id uuid NOT NULL,
  provider_session_id text NOT NULL CHECK (btrim(provider_session_id) <> ''),
  original_method ibeseech."AuthenticationMethod" NOT NULL,
  environment text NOT NULL CHECK (environment IN ('local', 'development')),
  state ibeseech."SessionState" NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz CHECK (last_seen_at >= created_at),
  expires_at timestamptz CHECK (expires_at >= created_at),
  revoked_at timestamptz CHECK (revoked_at >= created_at),
  CONSTRAINT account_sessions_revocation_check CHECK ((state = 'REVOKED') = (revoked_at IS NOT NULL)),
  FOREIGN KEY (identity_id, account_id)
    REFERENCES ibeseech.provider_identities(id, account_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX account_sessions_provider_binding_key
  ON ibeseech.account_sessions(identity_id, provider_session_id, environment);
CREATE INDEX account_sessions_account_id_idx ON ibeseech.account_sessions(account_id);

-- Runtime reads are account scoped. Keep control and operation tables private.
DO $security$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'accounts', 'account_restrictions', 'provider_identities', 'tester_authorizations',
    'admission_policy', 'admission_operations', 'legal_policy_references',
    'required_legal_policies', 'legal_receipts', 'account_sessions'
  ] LOOP
    EXECUTE format('REVOKE ALL ON ibeseech.%I FROM PUBLIC, ibeseech_runtime', table_name);
    EXECUTE format('ALTER TABLE ibeseech.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE ibeseech.%I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY migration_owner_access ON ibeseech.%I TO ibeseech_migrator USING (true) WITH CHECK (true)',
      table_name
    );
  END LOOP;
  FOREACH table_name IN ARRAY ARRAY[
    'accounts', 'account_restrictions', 'provider_identities', 'legal_receipts', 'account_sessions'
  ] LOOP
    EXECUTE format('GRANT SELECT ON ibeseech.%I TO ibeseech_runtime', table_name);
    EXECUTE format(
      'CREATE POLICY runtime_account_read ON ibeseech.%I FOR SELECT TO ibeseech_runtime
       USING (%I = nullif(current_setting(''ibeseech.request_account_id'', true), '''')::uuid)',
      table_name, CASE WHEN table_name = 'accounts' THEN 'id' ELSE 'account_id' END
    );
  END LOOP;
END;
$security$;

GRANT SELECT ON ibeseech.legal_policy_references TO ibeseech_runtime;
CREATE POLICY runtime_receipted_policy_read ON ibeseech.legal_policy_references
  FOR SELECT TO ibeseech_runtime USING (
    EXISTS (SELECT 1 FROM ibeseech.legal_receipts r WHERE r.reference_id = legal_policy_references.id)
  );

CREATE FUNCTION ibeseech.reject_evidence_update() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'Identity and legal evidence cannot be updated.' USING ERRCODE = '23514';
END;
$$;
REVOKE ALL ON FUNCTION ibeseech.reject_evidence_update() FROM PUBLIC;
CREATE TRIGGER provider_identities_immutable BEFORE UPDATE ON ibeseech.provider_identities
  FOR EACH ROW EXECUTE FUNCTION ibeseech.reject_evidence_update();
CREATE TRIGGER legal_policy_references_immutable BEFORE UPDATE ON ibeseech.legal_policy_references
  FOR EACH ROW EXECUTE FUNCTION ibeseech.reject_evidence_update();
CREATE TRIGGER legal_receipts_immutable BEFORE UPDATE ON ibeseech.legal_receipts
  FOR EACH ROW EXECUTE FUNCTION ibeseech.reject_evidence_update();

CREATE FUNCTION ibeseech.touch_account() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  NEW.updated_at := statement_timestamp();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION ibeseech.touch_account() FROM PUBLIC;
CREATE TRIGGER accounts_touch BEFORE UPDATE ON ibeseech.accounts
  FOR EACH ROW EXECUTE FUNCTION ibeseech.touch_account();

-- The trusted server establishes the verified principal via transaction-local
-- settings. No HTTP route or provider integration is registered by this task.
CREATE FUNCTION ibeseech.admit_local_tester(
  operation_id uuid, environment_maximum bigint, locale text,
  evidence jsonb, provisioning_reference uuid
) RETURNS TABLE(outcome text, admitted_account_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  request_issuer text := current_setting('ibeseech.request_issuer', true);
  request_subject text := current_setting('ibeseech.request_subject', true);
  policy ibeseech.admission_policy%ROWTYPE;
  authorized_slot smallint;
  bound_account uuid;
  operation_account uuid;
  required_count bigint;
  matched_count bigint;
BEGIN
  IF current_setting('ibeseech.request_environment', true) IS DISTINCT FROM 'local'
    OR current_setting('ibeseech.request_method', true) IS DISTINCT FROM 'PASSWORD'
    OR nullif(btrim(request_issuer), '') IS NULL
    OR nullif(btrim(request_subject), '') IS NULL
    OR operation_id IS NULL
    OR current_setting('transaction_isolation') <> 'read committed' THEN
    RETURN QUERY SELECT 'denied'::text, NULL::uuid;
    RETURN;
  END IF;

  -- Serialize admission against the single policy row. Count canonical admitted
  -- accounts, including restricted ones, after acquiring the lock.
  SELECT p.* INTO policy FROM ibeseech.admission_policy p WHERE p.id FOR UPDATE;
  IF NOT FOUND OR NOT policy.password_enabled THEN
    RETURN QUERY SELECT 'denied'::text, NULL::uuid;
    RETURN;
  END IF;
  SELECT t.slot INTO authorized_slot FROM ibeseech.tester_authorizations t
  WHERE t.issuer = request_issuer AND t.subject = request_subject AND t.enabled FOR SHARE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT 'denied'::text, NULL::uuid;
    RETURN;
  END IF;

  SELECT i.account_id INTO bound_account FROM ibeseech.provider_identities i
  WHERE i.issuer = request_issuer AND i.subject = request_subject;
  SELECT o.account_id INTO operation_account FROM ibeseech.admission_operations o
  WHERE o.id = operation_id;
  IF (operation_account IS NOT NULL AND operation_account IS DISTINCT FROM bound_account)
    OR EXISTS (
      SELECT 1 FROM ibeseech.admission_operations o
      WHERE o.provisioning = provisioning_reference AND o.account_id IS DISTINCT FROM bound_account
    ) THEN
    RETURN QUERY SELECT 'conflict'::text, NULL::uuid;
    RETURN;
  END IF;
  IF bound_account IS NOT NULL THEN
    RETURN QUERY SELECT
      CASE WHEN operation_account IS NOT NULL THEN 'retry' ELSE 'existing' END, bound_account;
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM ibeseech.admission_operations o WHERE o.tester_slot = authorized_slot) THEN
    RETURN QUERY SELECT 'conflict'::text, NULL::uuid;
    RETURN;
  END IF;

  IF NOT policy.enabled OR environment_maximum IS NULL OR environment_maximum < 0
    OR policy.operational_maximum IS NULL THEN
    RETURN QUERY SELECT 'admission-unavailable'::text, NULL::uuid;
    RETURN;
  END IF;
  IF (SELECT count(*) FROM ibeseech.accounts) >= least(environment_maximum, policy.operational_maximum) THEN
    RETURN QUERY SELECT 'capacity-reached'::text, NULL::uuid;
    RETURN;
  END IF;

  IF jsonb_typeof(evidence) IS DISTINCT FROM 'array' THEN
    RETURN QUERY SELECT 'legal-evidence-invalid'::text, NULL::uuid;
    RETURN;
  END IF;
  -- Freeze the current policy selection through validation and receipt writes.
  LOCK TABLE ibeseech.required_legal_policies IN SHARE MODE;
  SELECT count(*) INTO required_count FROM ibeseech.required_legal_policies r
  WHERE r.language = locale AND r.policy_key = ANY(policy.required_policy_keys);
  SELECT count(DISTINCT p.id) INTO matched_count
  FROM ibeseech.required_legal_policies r
  JOIN ibeseech.legal_policy_references p ON p.id = r.reference_id
  JOIN jsonb_array_elements(evidence) e
    ON e->>'referenceId' = p.id::text AND e->>'digest' = p.digest AND e->>'kind' = p.kind::text
  WHERE r.language = locale AND r.policy_key = ANY(policy.required_policy_keys);
  IF required_count = 0 OR required_count <> cardinality(policy.required_policy_keys)
    OR matched_count <> required_count OR jsonb_array_length(evidence) <> required_count THEN
    RETURN QUERY SELECT 'legal-evidence-invalid'::text, NULL::uuid;
    RETURN;
  END IF;

  INSERT INTO ibeseech.accounts DEFAULT VALUES RETURNING id INTO bound_account;
  INSERT INTO ibeseech.provider_identities (account_id, issuer, subject, verified_method)
    VALUES (bound_account, request_issuer, request_subject, 'PASSWORD');
  INSERT INTO ibeseech.legal_receipts (account_id, reference_id)
    SELECT bound_account, reference_id FROM ibeseech.required_legal_policies
    WHERE language = locale AND policy_key = ANY(policy.required_policy_keys);
  INSERT INTO ibeseech.admission_operations (id, account_id, provisioning, tester_slot)
    VALUES (operation_id, bound_account, provisioning_reference, authorized_slot);
  RETURN QUERY SELECT 'admitted'::text, bound_account;
END;
$$;
REVOKE ALL ON FUNCTION ibeseech.admit_local_tester(uuid, bigint, text, jsonb, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ibeseech.admit_local_tester(uuid, bigint, text, jsonb, uuid) TO ibeseech_runtime;

COMMIT;
