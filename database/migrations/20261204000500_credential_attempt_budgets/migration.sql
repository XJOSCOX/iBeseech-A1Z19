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
  ON ibeseech.auth_credential_attempt_windows(environment,reset_at);
ALTER TABLE ibeseech.auth_credential_attempt_windows ENABLE ROW LEVEL SECURITY;
ALTER TABLE ibeseech.auth_credential_attempt_windows FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ibeseech.auth_credential_attempt_windows
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;
CREATE POLICY auth_credential_attempt_owner ON ibeseech.auth_credential_attempt_windows
  TO ibeseech_migrator USING (true) WITH CHECK (true);

CREATE FUNCTION ibeseech.auth_claim_credential_attempt(env text, action text, blinded_subject text)
RETURNS integer LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  request_at timestamptz := clock_timestamp();
  ceiling integer := CASE action WHEN 'password' THEN 5 WHEN 'register' THEN 2 END;
  deadline timestamptz;
BEGIN
  IF env IS NULL OR env NOT IN ('local','development') OR ceiling IS NULL OR
    blinded_subject IS NULL OR blinded_subject !~ '^[a-f0-9]{64}$'
  THEN RAISE EXCEPTION 'Invalid credential budget scope' USING ERRCODE='22023'; END IF;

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

  -- Only inactive windows can be removed. Row skipping bounds contention.
  WITH expired AS MATERIALIZED (
    SELECT w.ctid FROM ibeseech.auth_credential_attempt_windows w
    WHERE w.environment=env AND w.reset_at<=request_at
    ORDER BY w.reset_at LIMIT 16 FOR UPDATE SKIP LOCKED
  )
  DELETE FROM ibeseech.auth_credential_attempt_windows w USING expired e WHERE w.ctid=e.ctid;
  RETURN 0;
END
$$;
REVOKE ALL ON FUNCTION ibeseech.auth_claim_credential_attempt(text,text,text)
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.auth_claim_credential_attempt(text,text,text) TO ibeseech_runtime;

COMMIT;
