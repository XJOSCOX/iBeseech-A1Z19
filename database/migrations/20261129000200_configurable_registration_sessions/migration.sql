BEGIN;

DROP FUNCTION ibeseech.admit_local_tester(uuid, bigint, text, jsonb, uuid);
ALTER TABLE ibeseech.admission_operations DROP COLUMN tester_slot;
DROP TABLE ibeseech.tester_authorizations;
ALTER TABLE ibeseech.admission_policy ADD COLUMN environment text
  CHECK (environment IN ('local', 'development'));

CREATE TABLE ibeseech.registration_attempts (
  id uuid PRIMARY KEY,
  binding text NOT NULL CHECK (binding ~ '^[a-zA-Z0-9_-]{1,24}[.][a-f0-9]{64}$'),
  environment text NOT NULL CHECK (environment IN ('local', 'development')),
  state text NOT NULL CHECK (state IN ('pending', 'complete', 'reconcile', 'expired')),
  reserved_until timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  CONSTRAINT registration_attempts_dates CHECK (
    reserved_until > created_at AND (state = 'pending') = (finished_at IS NULL)
  )
);
CREATE INDEX registration_attempts_environment_state_reserved_until_idx
  ON ibeseech.registration_attempts(environment, state, reserved_until);

CREATE TABLE ibeseech.auth_security_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference uuid NOT NULL,
  reason text NOT NULL CHECK (reason IN (
    'provider-uncertain', 'application-rejected-grant', 'refresh-not-committed',
    'provider-revoke-pending', 'local-revocation', 'registration-reconcile'
  )),
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_security_events_reference_idx ON ibeseech.auth_security_events(reference);

ALTER TABLE ibeseech.account_sessions
  ADD COLUMN access_digest text CHECK (access_digest ~ '^[a-zA-Z0-9_-]{1,24}[.][a-f0-9]{64}$'),
  ADD COLUMN refresh_digest text CHECK (refresh_digest ~ '^[a-zA-Z0-9_-]{1,24}[.][a-f0-9]{64}$'),
  ADD COLUMN sealed_provider text CHECK (length(sealed_provider) <= 50000 AND sealed_provider ~ '^[a-zA-Z0-9_-]{1,24}[.][A-Za-z0-9_-]+$'),
  ADD COLUMN provider_expires_at timestamptz,
  ADD COLUMN absolute_deadline timestamptz,
  ADD COLUMN idle_deadline timestamptz,
  ADD COLUMN refresh_reservation uuid,
  ADD COLUMN refresh_until timestamptz,
  ADD COLUMN refresh_version integer NOT NULL DEFAULT 0 CHECK (refresh_version >= 0),
  ADD CONSTRAINT account_sessions_refresh_lease_check CHECK (
    (refresh_reservation IS NULL) = (refresh_until IS NULL)
    AND (state = 'ACTIVE' OR refresh_reservation IS NULL)
  ),
  ADD CONSTRAINT account_sessions_durable_shape_check CHECK (
    (access_digest IS NULL AND refresh_digest IS NULL AND sealed_provider IS NULL
     AND provider_expires_at IS NULL AND absolute_deadline IS NULL AND idle_deadline IS NULL
     AND refresh_reservation IS NULL AND refresh_version = 0)
    OR (
      access_digest IS NOT NULL AND refresh_digest IS NOT NULL
      AND provider_expires_at IS NOT NULL AND expires_at IS NOT NULL AND last_seen_at IS NOT NULL
      AND absolute_deadline IS NOT NULL AND idle_deadline IS NOT NULL
      AND absolute_deadline = created_at + interval '2160 hours'
      AND idle_deadline = last_seen_at + interval '720 hours'
      AND expires_at <= least(provider_expires_at, absolute_deadline, idle_deadline)
      AND (state = 'ACTIVE') = (sealed_provider IS NOT NULL)
    )
  );

ALTER TABLE ibeseech.registration_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE ibeseech.registration_attempts FORCE ROW LEVEL SECURITY;
CREATE POLICY migration_owner_access ON ibeseech.registration_attempts
  TO ibeseech_migrator USING (true) WITH CHECK (true);
ALTER TABLE ibeseech.auth_security_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE ibeseech.auth_security_events FORCE ROW LEVEL SECURITY;
CREATE POLICY migration_owner_access ON ibeseech.auth_security_events
  TO ibeseech_migrator USING (true) WITH CHECK (true);
CREATE POLICY runtime_security_event_append ON ibeseech.auth_security_events
  FOR INSERT TO ibeseech_runtime WITH CHECK (true);
REVOKE ALL ON ibeseech.registration_attempts, ibeseech.auth_security_events FROM PUBLIC, ibeseech_runtime;
GRANT INSERT (reference, reason) ON ibeseech.auth_security_events TO ibeseech_runtime;

-- Keep only the pre-existing noncredential column reads under account RLS.
REVOKE SELECT ON ibeseech.account_sessions FROM ibeseech_runtime;
GRANT SELECT (id, account_id, identity_id, provider_session_id, original_method, environment,
  state, created_at, last_seen_at, expires_at, revoked_at)
  ON ibeseech.account_sessions TO ibeseech_runtime;

CREATE FUNCTION ibeseech.find_password_account(request_environment text, request_issuer text, request_subject text)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT a.id
  FROM ibeseech.provider_identities i JOIN ibeseech.accounts a ON a.id = i.account_id
  JOIN ibeseech.admission_policy p ON p.id AND p.environment = request_environment
  WHERE i.issuer = request_issuer AND i.subject = request_subject
    AND a.lifecycle = 'ACTIVE' AND a.eligible AND a.onboarding_completed_at <= statement_timestamp()
    AND NOT EXISTS (SELECT 1 FROM ibeseech.account_restrictions r
      WHERE r.account_id = a.id AND r.starts_at <= statement_timestamp()
        AND (r.ends_at IS NULL OR r.ends_at > statement_timestamp()))
    AND cardinality(p.required_policy_keys) > 0
    AND NOT EXISTS (SELECT 1 FROM unnest(p.required_policy_keys) k(policy_key)
      WHERE NOT EXISTS (SELECT 1 FROM ibeseech.legal_receipts lr
        JOIN ibeseech.required_legal_policies r ON r.reference_id = lr.reference_id
        WHERE lr.account_id = a.id AND r.policy_key = k.policy_key))
$$;

-- Public presentation may expose policy state, not current headroom.
CREATE FUNCTION ibeseech.registration_policy_open(request_environment text, environment_maximum bigint)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT coalesce((
    SELECT p.enabled AND p.password_enabled AND p.environment = request_environment
      AND cardinality(p.required_policy_keys) > 0
      AND EXISTS (SELECT 1 FROM ibeseech.required_legal_policies l
        WHERE l.policy_key = ANY(p.required_policy_keys)
        GROUP BY l.language HAVING count(*) = cardinality(p.required_policy_keys))
      AND environment_maximum > 0 AND p.operational_maximum > 0
    FROM ibeseech.admission_policy p WHERE p.id
  ), false)
$$;

CREATE FUNCTION ibeseech.registration_room(request_environment text, environment_maximum bigint)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT coalesce((
    SELECT ibeseech.registration_policy_open(request_environment, environment_maximum)
      AND (SELECT count(*) FROM ibeseech.accounts) +
          (SELECT count(*) FROM ibeseech.registration_attempts a
           WHERE a.environment = request_environment AND a.state = 'pending' AND a.reserved_until > statement_timestamp())
        < least(environment_maximum, p.operational_maximum)
    FROM ibeseech.admission_policy p WHERE p.id
  ), false)
$$;

CREATE FUNCTION ibeseech.matches_required_legal(keys text[], locale text, evidence jsonb)
RETURNS boolean LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE required_count bigint; matched_count bigint;
BEGIN
  IF jsonb_typeof(evidence) IS DISTINCT FROM 'array' THEN RETURN false; END IF;
  SELECT count(*), count(DISTINCT p.id) FILTER (WHERE EXISTS (
    SELECT 1 FROM jsonb_array_elements(evidence) e WHERE
      e->>'referenceId' = p.id::text AND e->>'digest' = p.digest AND e->>'kind' = p.kind::text
  )) INTO required_count, matched_count
  FROM ibeseech.required_legal_policies r
  JOIN ibeseech.legal_policy_references p ON p.id = r.reference_id
  WHERE r.language = locale AND r.policy_key = ANY(keys);
  RETURN required_count > 0 AND required_count = cardinality(keys) AND matched_count = required_count
    AND jsonb_array_length(evidence) = required_count;
END;
$$;

CREATE FUNCTION ibeseech.reserve_registration(
  request_environment text, environment_maximum bigint, operation_id uuid,
  request_binding text, locale text, evidence jsonb
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE policy ibeseech.admission_policy%ROWTYPE; attempt ibeseech.registration_attempts%ROWTYPE;
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN RETURN 'unavailable'; END IF;
  SELECT p.* INTO policy FROM ibeseech.admission_policy p WHERE p.id FOR UPDATE;
  IF NOT FOUND OR policy.environment IS DISTINCT FROM request_environment OR NOT policy.enabled OR
    NOT policy.password_enabled OR environment_maximum IS NULL OR environment_maximum < 0
    OR policy.operational_maximum IS NULL THEN RETURN 'unavailable'; END IF;

  WITH expired AS (
    UPDATE ibeseech.registration_attempts SET state = 'expired', finished_at = clock_timestamp()
      WHERE environment = request_environment AND state = 'pending' AND reserved_until <= clock_timestamp()
      RETURNING id
  )
  INSERT INTO ibeseech.auth_security_events (reference, reason)
    SELECT id, 'registration-reconcile' FROM expired;
  SELECT a.* INTO attempt FROM ibeseech.registration_attempts a WHERE a.id = operation_id;
  IF FOUND THEN
    IF attempt.binding <> request_binding OR attempt.environment <> request_environment THEN
      RETURN 'conflict';
    END IF;
    RETURN 'received';
  END IF;
  IF EXISTS (SELECT 1 FROM ibeseech.admission_operations WHERE id = operation_id) THEN RETURN 'conflict'; END IF;
  IF NOT ibeseech.registration_room(request_environment, environment_maximum) THEN RETURN 'capacity'; END IF;
  IF NOT ibeseech.matches_required_legal(policy.required_policy_keys, locale, evidence) THEN RETURN 'legal'; END IF;
  INSERT INTO ibeseech.registration_attempts (id, binding, environment, state, reserved_until)
    VALUES (operation_id, request_binding, request_environment, 'pending', clock_timestamp() + interval '30 seconds');
  RETURN 'reserved';
END;
$$;

CREATE FUNCTION ibeseech.finish_registration(
  request_environment text, environment_maximum bigint, operation_id uuid,
  request_binding text, locale text, evidence jsonb,
  disposition text, verified_issuer text, verified_subject text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  policy ibeseech.admission_policy%ROWTYPE;
  attempt ibeseech.registration_attempts%ROWTYPE;
  admitted_account uuid;
BEGIN
  IF disposition IS NULL OR disposition NOT IN ('verified', 'duplicate', 'reconcile') OR
    current_setting('transaction_isolation') <> 'read committed' THEN RETURN 'unavailable'; END IF;
  -- Same locking order for reservations, completion, and operational policy.
  SELECT p.* INTO policy FROM ibeseech.admission_policy p WHERE p.id FOR UPDATE;
  SELECT a.* INTO attempt FROM ibeseech.registration_attempts a WHERE a.id = operation_id FOR UPDATE;
  IF NOT FOUND OR attempt.environment <> request_environment OR attempt.binding <> request_binding THEN
    RETURN 'conflict';
  END IF;
  IF attempt.state = 'complete' OR attempt.state = 'reconcile' THEN RETURN 'received'; END IF;

  IF disposition = 'verified' THEN
    LOCK TABLE ibeseech.required_legal_policies IN SHARE MODE;
    IF attempt.state <> 'pending' OR attempt.reserved_until <= clock_timestamp() OR
      policy.environment IS DISTINCT FROM request_environment OR NOT policy.enabled OR
      NOT policy.password_enabled OR environment_maximum IS NULL OR environment_maximum < 0 OR
      policy.operational_maximum IS NULL OR
      (SELECT count(*) FROM ibeseech.accounts) >= least(environment_maximum, policy.operational_maximum) OR
      NOT ibeseech.matches_required_legal(policy.required_policy_keys, locale, evidence) THEN
      disposition := 'reconcile';
    ELSE
      IF nullif(btrim(verified_issuer), '') IS NULL OR nullif(btrim(verified_subject), '') IS NULL THEN
        disposition := 'reconcile';
      ELSIF NOT EXISTS (SELECT 1 FROM ibeseech.provider_identities i
        WHERE i.issuer = verified_issuer AND i.subject = verified_subject) THEN
        INSERT INTO ibeseech.accounts DEFAULT VALUES RETURNING id INTO admitted_account;
        INSERT INTO ibeseech.provider_identities (account_id, issuer, subject, verified_method)
          VALUES (admitted_account, verified_issuer, verified_subject, 'PASSWORD');
        INSERT INTO ibeseech.legal_receipts (account_id, reference_id)
          SELECT admitted_account, reference_id FROM ibeseech.required_legal_policies
          WHERE language = locale AND policy_key = ANY(policy.required_policy_keys);
        INSERT INTO ibeseech.admission_operations (id, account_id, provisioning)
          VALUES (operation_id, admitted_account, operation_id);
      END IF;
    END IF;
  END IF;

  UPDATE ibeseech.registration_attempts SET
    state = CASE WHEN disposition = 'reconcile' THEN 'reconcile' ELSE 'complete' END,
    finished_at = clock_timestamp() WHERE id = operation_id;
  IF disposition = 'reconcile' THEN
    INSERT INTO ibeseech.auth_security_events (reference, reason)
      VALUES (operation_id, 'registration-reconcile');
  END IF;
  RETURN 'received';
END;
$$;

-- The protected backend owns these short operations. Account locks serialize
-- session creation, rotation and local revocation across application processes.
CREATE FUNCTION ibeseech.lock_session_account(owner_id uuid) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' OR (
    nullif(current_setting('ibeseech.locked_session_account', true), '') IS NOT NULL AND
    current_setting('ibeseech.locked_session_account', true) <> owner_id::text
  ) THEN RAISE EXCEPTION 'Invalid session transaction scope.' USING ERRCODE = '42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ibeseech.session:' || owner_id::text, 8043));
  PERFORM set_config('ibeseech.locked_session_account', owner_id::text, true);
END;
$$;

CREATE FUNCTION ibeseech.session_record(s ibeseech.account_sessions, i ibeseech.provider_identities)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT jsonb_build_object(
    'id', s.id, 'accountId', s.account_id,
    'principal', jsonb_build_object('issuer', i.issuer, 'subject', i.subject,
      'providerSessionId', s.provider_session_id, 'environment', s.environment,
      'method', s.original_method, 'expiresAt', extract(epoch FROM s.provider_expires_at)*1000),
    'createdAt', extract(epoch FROM s.created_at)*1000,
    'lastActivityAt', extract(epoch FROM s.last_seen_at)*1000, 'accessUntil', extract(epoch FROM s.expires_at)*1000,
    'accessDigest', s.access_digest, 'refreshDigest', s.refresh_digest, 'sealedProvider', s.sealed_provider,
    'state', CASE WHEN s.state = 'ACTIVE' THEN 'active' ELSE 'revoked' END,
    'refreshReservation', CASE WHEN s.refresh_reservation IS NOT NULL THEN
      jsonb_build_object('id', s.refresh_reservation, 'until', extract(epoch FROM s.refresh_until)*1000) END
  )
$$;

CREATE FUNCTION ibeseech.read_sessions(owner_id uuid, session_id uuid) RETURNS SETOF jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF owner_id IS NULL THEN
    SELECT account_id INTO owner_id FROM ibeseech.account_sessions WHERE id = session_id;
    IF NOT FOUND THEN RETURN; END IF;
  END IF;
  PERFORM ibeseech.lock_session_account(owner_id);
  RETURN QUERY SELECT ibeseech.session_record(s, i)
    FROM ibeseech.account_sessions s JOIN ibeseech.provider_identities i ON i.id = s.identity_id
    WHERE s.account_id = owner_id AND (session_id IS NULL OR s.id = session_id)
      AND s.access_digest IS NOT NULL;
END;
$$;

CREATE FUNCTION ibeseech.save_session(record jsonb, is_new boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  principal jsonb := record->'principal';
  owner_id uuid := (record->>'accountId')::uuid;
  session_id uuid := (record->>'id')::uuid;
  identity_key uuid;
  started timestamptz := to_timestamp((record->>'createdAt')::double precision/1000);
  seen timestamptz := to_timestamp((record->>'lastActivityAt')::double precision/1000);
  new_state ibeseech."SessionState" := upper(record->>'state')::ibeseech."SessionState";
  reservation uuid := (record#>>'{refreshReservation,id}')::uuid;
  reservation_until timestamptz := to_timestamp((record#>>'{refreshReservation,until}')::double precision/1000);
  previous_reservation uuid;
BEGIN
  IF principal->>'method' IS DISTINCT FROM 'PASSWORD' THEN
    RAISE EXCEPTION 'Unapproved session method.' USING ERRCODE = '42501';
  END IF;
  PERFORM ibeseech.lock_session_account(owner_id);
  SELECT id INTO STRICT identity_key FROM ibeseech.provider_identities
    WHERE account_id = owner_id AND issuer = principal->>'issuer' AND subject = principal->>'subject';
  IF is_new THEN
    INSERT INTO ibeseech.account_sessions (
      id, account_id, identity_id, provider_session_id, original_method, environment, state,
      created_at, last_seen_at, expires_at, access_digest, refresh_digest, sealed_provider,
      provider_expires_at, absolute_deadline, idle_deadline
    ) VALUES (
      session_id, owner_id, identity_key, principal->>'providerSessionId', 'PASSWORD',
      principal->>'environment', 'ACTIVE', started, seen,
      to_timestamp((record->>'accessUntil')::double precision/1000),
      record->>'accessDigest', record->>'refreshDigest', record->>'sealedProvider',
      to_timestamp((principal->>'expiresAt')::double precision/1000),
      started + interval '2160 hours', seen + interval '720 hours'
    );
  ELSE
    SELECT s.refresh_reservation INTO previous_reservation FROM ibeseech.account_sessions s
      WHERE s.id = session_id AND s.account_id = owner_id;
    UPDATE ibeseech.account_sessions s SET
      state = new_state, last_seen_at = seen,
      expires_at = to_timestamp((record->>'accessUntil')::double precision/1000),
      revoked_at = CASE WHEN new_state = 'REVOKED' THEN greatest(clock_timestamp(), s.created_at) END,
      access_digest = record->>'accessDigest', refresh_digest = record->>'refreshDigest',
      sealed_provider = record->>'sealedProvider',
      provider_expires_at = to_timestamp((principal->>'expiresAt')::double precision/1000),
      idle_deadline = seen + interval '720 hours',
      refresh_reservation = reservation, refresh_until = reservation_until,
      refresh_version = s.refresh_version + (s.refresh_digest IS DISTINCT FROM (record->>'refreshDigest'))::int
    WHERE s.id = session_id AND s.account_id = owner_id AND s.identity_id = identity_key
      AND s.provider_session_id = principal->>'providerSessionId'
      AND s.environment = principal->>'environment' AND s.created_at = started
      AND s.state = 'ACTIVE' AND s.access_digest IS NOT NULL
      AND seen >= s.last_seen_at
      AND (s.refresh_digest = record->>'refreshDigest' OR
        (s.refresh_reservation IS NOT NULL AND reservation IS NULL));
    IF NOT FOUND THEN RAISE EXCEPTION 'Session update did not match live state.' USING ERRCODE = '40001'; END IF;
    IF new_state = 'REVOKED' THEN
      INSERT INTO ibeseech.auth_security_events (reference, reason)
        VALUES (session_id, 'local-revocation');
      IF previous_reservation IS NOT NULL THEN
        INSERT INTO ibeseech.auth_security_events (reference, reason)
          VALUES (previous_reservation, 'refresh-not-committed');
      END IF;
    END IF;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION ibeseech.find_password_account(text, text, text),
  ibeseech.registration_policy_open(text, bigint), ibeseech.registration_room(text, bigint),
  ibeseech.matches_required_legal(text[], text, jsonb),
  ibeseech.reserve_registration(text, bigint, uuid, text, text, jsonb),
  ibeseech.finish_registration(text, bigint, uuid, text, text, jsonb, text, text, text),
  ibeseech.lock_session_account(uuid),
  ibeseech.session_record(ibeseech.account_sessions, ibeseech.provider_identities),
  ibeseech.read_sessions(uuid, uuid), ibeseech.save_session(jsonb, boolean) FROM PUBLIC, ibeseech_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.find_password_account(text, text, text),
  ibeseech.registration_policy_open(text, bigint), ibeseech.registration_room(text, bigint),
  ibeseech.reserve_registration(text, bigint, uuid, text, text, jsonb),
  ibeseech.finish_registration(text, bigint, uuid, text, text, jsonb, text, text, text),
  ibeseech.read_sessions(uuid, uuid), ibeseech.save_session(jsonb, boolean) TO ibeseech_runtime;

COMMIT;
