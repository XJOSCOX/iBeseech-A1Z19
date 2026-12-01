BEGIN;

CREATE TABLE ibeseech.staff_request_nonces (
  client_id text NOT NULL CHECK (client_id = 'founder-center'),
  nonce text NOT NULL CHECK (nonce ~ '^[0-9a-f]{32}$'),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (client_id, nonce)
);
CREATE INDEX staff_request_nonces_expiry_idx ON ibeseech.staff_request_nonces(expires_at);

CREATE TABLE ibeseech.staff_signing_revocations (
  client_id text NOT NULL CHECK (client_id = 'founder-center'),
  key_id text NOT NULL CHECK (key_id ~ '^[a-z0-9][a-z0-9_-]{0,31}$'),
  revoked_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (client_id, key_id)
);

ALTER TABLE ibeseech.staff_request_nonces ENABLE ROW LEVEL SECURITY;
ALTER TABLE ibeseech.staff_request_nonces FORCE ROW LEVEL SECURITY;
ALTER TABLE ibeseech.staff_signing_revocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ibeseech.staff_signing_revocations FORCE ROW LEVEL SECURITY;
CREATE POLICY staff_request_nonces_owner ON ibeseech.staff_request_nonces TO ibeseech_migrator USING (true) WITH CHECK (true);
CREATE POLICY staff_signing_revocations_owner ON ibeseech.staff_signing_revocations TO ibeseech_migrator USING (true) WITH CHECK (true);
REVOKE ALL ON ibeseech.staff_request_nonces, ibeseech.staff_signing_revocations FROM PUBLIC, ibeseech_runtime, ibeseech_staff_runtime;

CREATE FUNCTION ibeseech.claim_staff_request_nonce(p_client text, p_key text, p_nonce text, p_signed_at bigint)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  current_second bigint;
BEGIN
  IF p_client IS DISTINCT FROM 'founder-center' OR (p_key ~ '^[a-z0-9][a-z0-9_-]{0,31}$') IS NOT TRUE
    OR (p_nonce ~ '^[0-9a-f]{32}$') IS NOT TRUE OR (p_signed_at BETWEEN 1000000000 AND 9999999999) IS NOT TRUE THEN
    RETURN false;
  END IF;
  PERFORM pg_advisory_xact_lock_shared(36251, hashtext(p_key));
  current_second := floor(extract(epoch FROM clock_timestamp()))::bigint;
  IF abs(current_second - p_signed_at) > 60 OR EXISTS (
    SELECT FROM ibeseech.staff_signing_revocations WHERE client_id = p_client AND key_id = p_key
  ) THEN RETURN false; END IF;

  -- Retain a nonce for the entire period during which the signed timestamp can be accepted.
  WITH expired AS (
    SELECT client_id, nonce FROM ibeseech.staff_request_nonces
    WHERE expires_at <= to_timestamp(current_second)
    ORDER BY expires_at LIMIT 128 FOR UPDATE SKIP LOCKED
  )
  DELETE FROM ibeseech.staff_request_nonces n USING expired
    WHERE (n.client_id, n.nonce) = (expired.client_id, expired.nonce);

  INSERT INTO ibeseech.staff_request_nonces (client_id, nonce, expires_at)
    VALUES (p_client, p_nonce, to_timestamp(p_signed_at + 61)) ON CONFLICT DO NOTHING;
  RETURN FOUND;
END;
$$;

CREATE FUNCTION ibeseech.revoke_staff_signing_key(p_client text, p_key text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF p_client IS DISTINCT FROM 'founder-center' OR (p_key ~ '^[a-z0-9][a-z0-9_-]{0,31}$') IS NOT TRUE THEN
    RETURN false;
  END IF;
  PERFORM pg_advisory_xact_lock(36251, hashtext(p_key));
  INSERT INTO ibeseech.staff_signing_revocations (client_id, key_id)
    VALUES (p_client, p_key) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM ibeseech.authorization_append_audit('development', NULL, NULL, NULL,
    'staff.transport-key.revoke', 'applied', NULL, jsonb_build_object('client', p_client, 'keyId', p_key));
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION ibeseech.claim_staff_request_nonce(text,text,text,bigint),
  ibeseech.revoke_staff_signing_key(text,text) FROM PUBLIC, ibeseech_runtime, ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.claim_staff_request_nonce(text,text,text,bigint) TO ibeseech_staff_runtime;

COMMIT;
