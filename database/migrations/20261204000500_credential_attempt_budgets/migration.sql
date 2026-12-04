BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN RAISE EXCEPTION 'Credential budgets require the dedicated migrator' USING ERRCODE='42501'; END IF;
END
$owner$;

CREATE TABLE ibeseech.auth_credential_attempt_windows (
  environment text NOT NULL CHECK (environment IN ('local','development')),
  operation text NOT NULL CHECK (operation IN ('password','register')),
  subject_digest text NOT NULL CHECK (subject_digest ~ '^[a-f0-9]{64}$'),
  reset_at timestamptz NOT NULL,
  attempts integer NOT NULL CHECK (attempts BETWEEN 1 AND 5),
  PRIMARY KEY (environment,operation,subject_digest)
);
CREATE INDEX auth_credential_attempt_expiry
  ON ibeseech.auth_credential_attempt_windows(reset_at,environment);
ALTER TABLE ibeseech.auth_credential_attempt_windows ENABLE ROW LEVEL SECURITY;
ALTER TABLE ibeseech.auth_credential_attempt_windows FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ibeseech.auth_credential_attempt_windows
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;
CREATE POLICY auth_credential_attempt_owner ON ibeseech.auth_credential_attempt_windows
  TO ibeseech_migrator USING (true) WITH CHECK (true);

-- Only a domain-separated commitment is stored. The root key remains in
-- the existing application secret custody and is never a database parameter.
CREATE TABLE ibeseech.auth_credential_attempt_roots (
  environment text PRIMARY KEY CHECK (environment IN ('local','development')),
  commitment text NOT NULL CHECK (commitment ~ '^[a-f0-9]{64}$')
);
ALTER TABLE ibeseech.auth_credential_attempt_roots ENABLE ROW LEVEL SECURITY;
ALTER TABLE ibeseech.auth_credential_attempt_roots FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ibeseech.auth_credential_attempt_roots
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;
CREATE POLICY auth_credential_attempt_root_owner ON ibeseech.auth_credential_attempt_roots
  TO ibeseech_migrator USING (true) WITH CHECK (true);

CREATE FUNCTION ibeseech.auth_prune_credential_attempt_windows(cutoff timestamptz, batch_size integer)
RETURNS integer LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
DECLARE removed integer;
BEGIN
  WITH expired AS MATERIALIZED (
    SELECT w.ctid FROM ibeseech.auth_credential_attempt_windows w
    WHERE w.reset_at<=cutoff ORDER BY w.reset_at
    LIMIT batch_size FOR UPDATE SKIP LOCKED
  )
  DELETE FROM ibeseech.auth_credential_attempt_windows w USING expired e WHERE w.ctid=e.ctid;
  GET DIAGNOSTICS removed = ROW_COUNT;
  RETURN removed;
END
$$;
REVOKE ALL ON FUNCTION ibeseech.auth_prune_credential_attempt_windows(timestamptz,integer)
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;

CREATE FUNCTION ibeseech.auth_credential_attempt_sweep()
RETURNS TABLE(outcome text, deleted_rows integer, oldest_eligible_age_seconds integer, batch_saturated boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE cutoff timestamptz; oldest timestamptz; batch_size constant integer := 128;
BEGIN
  IF NOT pg_try_advisory_xact_lock(19269,1) THEN
    outcome := 'busy';
    RETURN NEXT;
    RETURN;
  END IF;
  cutoff := clock_timestamp();
  deleted_rows := ibeseech.auth_prune_credential_attempt_windows(cutoff,batch_size);
  SELECT w.reset_at INTO oldest FROM ibeseech.auth_credential_attempt_windows w
    WHERE w.reset_at<=cutoff ORDER BY w.reset_at LIMIT 1;
  oldest_eligible_age_seconds := least(2147483647,floor(extract(epoch FROM cutoff-oldest)))::integer;
  IF oldest IS NULL THEN oldest_eligible_age_seconds := NULL; END IF;
  batch_saturated := deleted_rows=batch_size;
  outcome := 'ok';
  RETURN NEXT;
END
$$;
REVOKE ALL ON FUNCTION ibeseech.auth_credential_attempt_sweep()
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.auth_credential_attempt_sweep() TO ibeseech_runtime;

-- Registration-binding root replacement is separate from ordinary session
-- key rotation. Wait for in-flight shared holders, then refuse to rebind until
-- every window that could still enforce the old allowance has expired.
CREATE FUNCTION ibeseech.auth_rebind_credential_attempt_root(env text, expected text, replacement text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
DECLARE stored text;
BEGIN
  IF replacement IS NULL OR replacement !~ '^[a-f0-9]{64}$' OR replacement=expected THEN RETURN false; END IF;
  SELECT r.commitment INTO stored FROM ibeseech.auth_credential_attempt_roots r
    WHERE r.environment=env FOR UPDATE;
  IF NOT FOUND OR stored IS DISTINCT FROM expected OR EXISTS (
    SELECT FROM ibeseech.auth_credential_attempt_windows w
    WHERE w.environment=env AND w.reset_at>clock_timestamp()
  ) THEN RETURN false; END IF;
  UPDATE ibeseech.auth_credential_attempt_roots r SET commitment=replacement WHERE r.environment=env;
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION ibeseech.auth_rebind_credential_attempt_root(text,text,text)
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;

CREATE FUNCTION ibeseech.auth_claim_credential_attempt(env text, action text, blinded_subject text, root_commitment text)
RETURNS integer LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  request_at timestamptz;
  stored_root text;
  ceiling integer := CASE action WHEN 'password' THEN 5 WHEN 'register' THEN 2 END;
  deadline timestamptz;
BEGIN
  IF env IS NULL OR env NOT IN ('local','development') OR ceiling IS NULL OR
    blinded_subject IS NULL OR blinded_subject !~ '^[a-f0-9]{64}$' OR
    root_commitment IS NULL OR root_commitment !~ '^[a-f0-9]{64}$'
  THEN RAISE EXCEPTION 'Invalid credential budget scope' USING ERRCODE='22023'; END IF;

  SELECT r.commitment INTO stored_root FROM ibeseech.auth_credential_attempt_roots r
    WHERE r.environment=env FOR SHARE;
  IF NOT FOUND THEN
    INSERT INTO ibeseech.auth_credential_attempt_roots VALUES (env,root_commitment)
      ON CONFLICT (environment) DO NOTHING;
    SELECT r.commitment INTO STRICT stored_root FROM ibeseech.auth_credential_attempt_roots r
      WHERE r.environment=env FOR SHARE;
  END IF;
  IF stored_root IS DISTINCT FROM root_commitment THEN RETURN NULL; END IF;
  request_at := clock_timestamp();

  -- The row, including the expired-window reset, is serialized by the upsert.
  INSERT INTO ibeseech.auth_credential_attempt_windows AS w
    VALUES (env,action,blinded_subject,request_at+interval '60 seconds',1)
  ON CONFLICT (environment,operation,subject_digest) DO UPDATE SET
    attempts=CASE WHEN w.reset_at<=request_at THEN 1 ELSE w.attempts+1 END,
    reset_at=CASE WHEN w.reset_at<=request_at THEN excluded.reset_at ELSE w.reset_at END
  WHERE w.reset_at<=request_at OR w.attempts<ceiling
  RETURNING w.reset_at INTO deadline;

  IF NOT FOUND THEN
    SELECT w.reset_at INTO STRICT deadline FROM ibeseech.auth_credential_attempt_windows w
      WHERE w.environment=env AND w.operation=action AND w.subject_digest=blinded_subject;
    RETURN greatest(1,ceil(extract(epoch FROM deadline-clock_timestamp()))::integer);
  END IF;

  -- Keep active traffic ahead of expiry arrivals, while the minute worker
  -- handles quiet periods. Re-check row expiry after acquiring each row lock.
  PERFORM ibeseech.auth_prune_credential_attempt_windows(request_at,16);
  RETURN 0;
END
$$;
REVOKE ALL ON FUNCTION ibeseech.auth_claim_credential_attempt(text,text,text,text)
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.auth_claim_credential_attempt(text,text,text,text) TO ibeseech_runtime;

COMMIT;
