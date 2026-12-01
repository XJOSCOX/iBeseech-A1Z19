BEGIN;

CREATE TABLE ibeseech.staff_database_keys (
  environment text PRIMARY KEY CHECK (environment IN ('local','development','production')),
  signing_key bytea NOT NULL CHECK (octet_length(signing_key)=32)
);
CREATE TABLE ibeseech.staff_database_nonces (
  environment text NOT NULL,
  nonce text NOT NULL CHECK (nonce ~ '^[a-f0-9]{32}$'),
  expires_at bigint NOT NULL,
  PRIMARY KEY (environment, nonce)
);
CREATE INDEX staff_database_nonces_expiry ON ibeseech.staff_database_nonces(expires_at);
ALTER TABLE ibeseech.staff_database_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE ibeseech.staff_database_keys FORCE ROW LEVEL SECURITY;
ALTER TABLE ibeseech.staff_database_nonces ENABLE ROW LEVEL SECURITY;
ALTER TABLE ibeseech.staff_database_nonces FORCE ROW LEVEL SECURITY;
CREATE POLICY staff_database_keys_owner ON ibeseech.staff_database_keys TO ibeseech_migrator USING (true) WITH CHECK (true);
CREATE POLICY staff_database_nonces_owner ON ibeseech.staff_database_nonces TO ibeseech_migrator USING (true) WITH CHECK (true);
REVOKE ALL ON ibeseech.staff_database_keys, ibeseech.staff_database_nonces FROM PUBLIC, ibeseech_runtime, ibeseech_staff_runtime;

ALTER TABLE ibeseech.staff_credentials ADD COLUMN onboarding_recovery_challenge text;

CREATE OR REPLACE FUNCTION ibeseech.staff_live_session(env text, session_digest text)
RETURNS ibeseech.staff_sessions LANGUAGE sql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
  SELECT s.* FROM ibeseech.staff_sessions s
  CROSS JOIN LATERAL ibeseech.authorization_actor(s.environment,s.context_id) actor
  JOIN ibeseech.staff_credentials credential ON credential.staff_id=s.staff_id
  WHERE s.environment=env AND s.digest=session_digest AND actor.id IS NOT NULL
    AND NOT credential.profile_required AND credential.disabled_at IS NULL
    AND s.last_activity + make_interval(secs=>s.idle_seconds)>clock_timestamp()
$$;

-- RFC 2104 with a 32-byte key, using PostgreSQL's built-in SHA-256.
CREATE FUNCTION ibeseech.staff_database_mac(secret bytea, message bytea)
RETURNS bytea LANGUAGE plpgsql IMMUTABLE STRICT SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  inner_pad bytea := decode(repeat('36',64),'hex');
  outer_pad bytea := decode(repeat('5c',64),'hex');
BEGIN
  FOR i IN 0..31 LOOP
    inner_pad := set_byte(inner_pad,i,54 # get_byte(secret,i));
    outer_pad := set_byte(outer_pad,i,92 # get_byte(secret,i));
  END LOOP;
  RETURN sha256(outer_pad || sha256(inner_pad || message));
END;
$$;

CREATE FUNCTION ibeseech.staff_database_command(raw text, signature text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  request jsonb;
  env text;
  operation text;
  args jsonb;
  action text;
  command_input jsonb;
  result jsonb;
  secret bytea;
  expected bytea;
  presented bytea;
  mismatch integer := 0;
  signed_at bigint;
  now_at bigint;
  denied constant jsonb := '{"ok":false}';
BEGIN
  IF (octet_length(raw) BETWEEN 1 AND 24000 AND signature ~ '^[a-f0-9]{64}$') IS NOT TRUE THEN
    RETURN denied;
  END IF;
  request := raw::jsonb;
  env := request->>'environment';
  SELECT signing_key INTO secret FROM ibeseech.staff_database_keys k WHERE k.environment=env;
  IF secret IS NULL THEN RETURN denied; END IF;
  expected := ibeseech.staff_database_mac(secret,convert_to(raw,'UTF8'));
  presented := decode(signature,'hex');
  FOR i IN 0..31 LOOP
    mismatch := mismatch | (get_byte(expected,i) # get_byte(presented,i));
  END LOOP;
  IF mismatch <> 0 THEN RETURN denied; END IF;

  operation := request->>'operation';
  args := request->'args';
  signed_at := (request->>'time')::bigint;
  now_at := floor(extract(epoch FROM clock_timestamp()))::bigint;
  IF (signed_at BETWEEN now_at-30 AND now_at+30 AND request->>'nonce' ~ '^[a-f0-9]{32}$') IS NOT TRUE THEN
    RETURN denied;
  END IF;
  WITH expired AS (
    SELECT environment, nonce FROM ibeseech.staff_database_nonces
      WHERE expires_at<=now_at ORDER BY expires_at LIMIT 128 FOR UPDATE SKIP LOCKED
  )
  DELETE FROM ibeseech.staff_database_nonces n USING expired
    WHERE (n.environment,n.nonce)=(expired.environment,expired.nonce);
  INSERT INTO ibeseech.staff_database_nonces(environment,nonce,expires_at)
    VALUES(env,request->>'nonce',signed_at+31) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN denied; END IF;

  -- Every callable operation runs with the signed policy, even if the login role
  -- has assigned its own custom PostgreSQL setting on the connection.
  PERFORM set_config('ibeseech.staff_policy',(request->'policy')::text,true);
  CASE operation
    WHEN 'staff' THEN
      action := args->>'action';
      command_input := args->'input';
      IF action IN ('factor_complete','profile.acknowledge') THEN
        PERFORM ibeseech.authorization_lock(env);
      END IF;
      IF action='profile.acknowledge' AND EXISTS (
        SELECT 1 FROM ibeseech.staff_challenges c JOIN ibeseech.staff_credentials a ON a.staff_id=c.staff_id
        WHERE c.environment=env AND c.digest=command_input->>'challenge' AND a.profile_required
          AND NOT a.onboarding_recovery_ack
          AND a.onboarding_recovery_challenge IS DISTINCT FROM c.digest
      ) THEN RETURN denied; END IF;
      result := ibeseech.staff_api(env,action,command_input);
      IF action='factor_complete' AND result->>'ok'='true' AND jsonb_array_length(command_input->'codes')=8 THEN
        UPDATE ibeseech.staff_credentials a SET onboarding_recovery_challenge=c.digest
          FROM ibeseech.staff_challenges c
          WHERE c.environment=env AND c.digest=command_input->>'next' AND a.staff_id=c.staff_id
            AND a.profile_required AND NOT a.onboarding_recovery_ack;
      END IF;
      RETURN result;
    WHEN 'code.check' THEN RETURN jsonb_build_object('ok',ibeseech.staff_check_registration_code(env,args->>'digest'));
    WHEN 'code.register' THEN
      PERFORM ibeseech.authorization_lock(env);
      IF args->>'role'<>'founder' AND EXISTS (
        SELECT 1 FROM ibeseech.authorization_staff s JOIN ibeseech.staff_credentials a ON a.staff_id=s.id
        WHERE s.environment=env AND s.primary_role='founder' AND a.profile_required
      ) THEN RETURN denied; END IF;
      RETURN ibeseech.staff_register_with_code(env,args->>'digest',args->>'role',args->'input');
    WHEN 'mode' THEN RETURN jsonb_build_object('ok',true,'mode',ibeseech.staff_registration_mode(env));
    WHEN 'apply' THEN RETURN jsonb_build_object('ok',ibeseech.staff_apply(env,args->>'email',args->>'sealed'));
    WHEN 'applications' THEN RETURN ibeseech.staff_list_applications(env,args->>'session',(args->>'offset')::integer);
    WHEN 'navigation' THEN RETURN ibeseech.staff_navigation(env,args->>'session',(args->>'maximum')::bigint,(args->>'available')::boolean);
    WHEN 'capacity' THEN RETURN ibeseech.staff_capacity_command(env,args->>'session',args->>'action',args->'input');
    WHEN 'admin' THEN RETURN ibeseech.staff_admin_api(env,args->>'session',args->>'action',args->'input');
    WHEN 'member' THEN RETURN ibeseech.staff_member_profile_admin_api(env,args->>'session',args->>'action',args->'input',
      (args->>'maximum')::bigint,(args->>'available')::boolean);
    WHEN 'onboarding' THEN
      IF to_regprocedure('ibeseech.staff_onboarding_configuration_api(text,text,text,jsonb)') IS NULL THEN
        RETURN denied;
      END IF;
      RETURN ibeseech.staff_onboarding_configuration_api(env,args->>'session',args->>'action',args->'input');
    WHEN 'account' THEN RETURN ibeseech.staff_account_command(env,args->>'session',args->>'action',args->'input');
    WHEN 'claim' THEN RETURN jsonb_build_object('ok',ibeseech.claim_staff_request_nonce(
      args->>'client',args->>'keyId',args->>'nonce',(args->>'signedAt')::bigint));
    ELSE RETURN denied;
  END CASE;
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RETURN denied;
END;
$$;

REVOKE EXECUTE ON FUNCTION
  ibeseech.staff_database_mac(bytea,bytea),
  ibeseech.staff_database_command(text,text),
  ibeseech.staff_api(text,text,jsonb),
  ibeseech.staff_live_session(text,text),
  ibeseech.staff_check_registration_code(text,text),
  ibeseech.staff_register_with_code(text,text,text,jsonb),
  ibeseech.staff_registration_mode(text),
  ibeseech.staff_apply(text,text,text),
  ibeseech.staff_list_applications(text,text,integer),
  ibeseech.staff_navigation(text,text,bigint,boolean),
  ibeseech.staff_capacity_command(text,text,text,jsonb),
  ibeseech.staff_admin_api(text,text,text,jsonb),
  ibeseech.staff_member_admin_api(text,text,text,jsonb,bigint,boolean),
  ibeseech.staff_member_profile_admin_api(text,text,text,jsonb,bigint,boolean),
  ibeseech.staff_account_command(text,text,text,jsonb),
  ibeseech.claim_staff_request_nonce(text,text,text,bigint)
FROM PUBLIC, ibeseech_runtime, ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.staff_database_command(text,text) TO ibeseech_staff_runtime;

COMMIT;
