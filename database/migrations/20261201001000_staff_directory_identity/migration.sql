BEGIN;

-- Return encrypted contact only to the new signed server command. The legacy
-- admin command retains its original projection during the deployment transition.
CREATE FUNCTION ibeseech.staff_directory_identity(actor ibeseech.authorization_staff, subject_id uuid)
RETURNS jsonb LANGUAGE sql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce((
    SELECT jsonb_strip_nulls(jsonb_build_object(
      'contactSealed', profile.contact_sealed,
      'lastSignInAt', (SELECT max(c.authenticated_at) FROM ibeseech.authorization_contexts c
        WHERE c.environment=subject.environment AND c.staff_id=subject.id)
    ))
    FROM ibeseech.authorization_staff subject
    LEFT JOIN ibeseech.staff_profiles profile ON profile.staff_id=subject.id
    WHERE subject.id=subject_id
      AND ibeseech.admin_staff_scope(actor,subject)
      AND (actor.id=subject.id OR actor.primary_role='founder' OR (
        actor.primary_role='administrator' AND subject.primary_role IN ('moderator','reviewer')
        AND ibeseech.authorization_governance(actor,'staff.role.assign',
          CASE WHEN subject.department_id IS NULL THEN 'global' ELSE 'department' END,subject.department_id)
      ))
  ),'{}'::jsonb)
$$;

CREATE FUNCTION ibeseech.staff_directory(live ibeseech.staff_sessions, operation text, input jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  actor ibeseech.authorization_staff;
  result jsonb;
BEGIN
  IF (operation IN ('staff.list','staff.detail')) IS NOT TRUE THEN RETURN '{"ok":false}'; END IF;
  result := ibeseech.staff_admin_api(live.environment,live.digest,operation,input);
  IF result->>'ok' IS DISTINCT FROM 'true'
    OR NOT ibeseech.authorization_recent(live.environment,live.context_id) THEN
    RETURN result;
  END IF;
  actor := ibeseech.authorization_actor(live.environment,live.context_id);
  IF operation='staff.detail' THEN
    RETURN jsonb_set(result,'{staff}',(result->'staff') ||
      ibeseech.staff_directory_identity(actor,(result->'staff'->>'id')::uuid));
  END IF;
  RETURN jsonb_set(result,'{rows}',coalesce((
    SELECT jsonb_agg(item || ibeseech.staff_directory_identity(actor,(item->>'id')::uuid) ORDER BY position)
    FROM jsonb_array_elements(result->'rows') WITH ORDINALITY AS directory(item,position)
  ),'[]'::jsonb));
END;
$$;

REVOKE ALL ON FUNCTION ibeseech.staff_directory_identity(ibeseech.authorization_staff,uuid),
  ibeseech.staff_directory(ibeseech.staff_sessions,text,jsonb)
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;

CREATE OR REPLACE FUNCTION ibeseech.staff_database_command(raw text, signature text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  request jsonb;
  env text;
  operation text;
  args jsonb;
  action text;
  command_input jsonb;
  session_digest text;
  live ibeseech.staff_sessions;
  lock_at timestamptz;
  mfa_at timestamptz;
  workspace_idle_limit constant interval := interval '5 minutes';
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
  -- Check the lock after validating the signed command and before any activity touch.
  -- Sign-out remains available, including while the session is locked.
  IF operation IN ('applications','navigation','capacity','admin','member','onboarding','account',
      'mfa.renew.lookup','mfa.renew.complete','staff.directory') THEN
    session_digest := args->>'session';
  ELSIF operation='staff' AND args->>'action' IN ('session','invite','revoke_invitation','disable') THEN
    session_digest := args->'input'->>'session';
  END IF;
  IF session_digest IS NOT NULL THEN
    PERFORM ibeseech.authorization_lock(env);
    live := ibeseech.staff_live_session(env,session_digest);
    IF live.context_id IS NULL THEN RETURN denied; END IF;
    lock_at := live.last_activity + workspace_idle_limit;
    IF lock_at <= clock_timestamp() THEN RETURN '{"ok":false,"locked":true}'; END IF;
  END IF;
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
      IF action='session' AND result->>'ok'='true' THEN
        SELECT s.last_activity + workspace_idle_limit INTO lock_at
          FROM ibeseech.staff_sessions s WHERE s.context_id=live.context_id;
        SELECT coalesce(c.mfa_renewed_at,c.authenticated_at) INTO mfa_at
          FROM ibeseech.authorization_contexts c WHERE c.id=live.context_id;
        RETURN result || jsonb_build_object('lockRemainingMs',
          greatest(0, floor(extract(epoch FROM (lock_at-clock_timestamp()))*1000)),
          'mfaRemainingMs',greatest(0, floor(extract(epoch FROM
            (mfa_at+interval '5 minutes'-clock_timestamp()))*1000)));
      END IF;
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
    WHEN 'staff.directory' THEN
      IF live.context_id IS NULL THEN RETURN denied; END IF;
      RETURN ibeseech.staff_directory(live,args->>'action',args->'input');
    WHEN 'member' THEN RETURN ibeseech.staff_member_profile_admin_api(env,args->>'session',args->>'action',args->'input',
      (args->>'maximum')::bigint,(args->>'available')::boolean);
    WHEN 'onboarding' THEN
      IF to_regprocedure('ibeseech.staff_onboarding_configuration_api(text,text,text,jsonb)') IS NULL THEN
        RETURN denied;
      END IF;
      RETURN ibeseech.staff_onboarding_configuration_api(env,args->>'session',args->>'action',args->'input');
    WHEN 'mfa.renew.lookup' THEN
      IF live.context_id IS NULL OR NOT ibeseech.staff_rate(env,'factor:' || live.staff_id,8) THEN
        RETURN denied;
      END IF;
      RETURN (SELECT jsonb_build_object('ok',true,'sealed',totp_sealed)
        FROM ibeseech.staff_credentials WHERE staff_id=live.staff_id);
    WHEN 'mfa.renew.complete' THEN
      IF live.context_id IS NULL THEN RETURN denied; END IF;
      RETURN ibeseech.staff_finish_mfa_renewal(live,(args->>'step')::bigint,args->>'sealed');
    WHEN 'account' THEN RETURN ibeseech.staff_account_command(env,args->>'session',args->>'action',args->'input');
    WHEN 'claim' THEN RETURN jsonb_build_object('ok',ibeseech.claim_staff_request_nonce(
      args->>'client',args->>'keyId',args->>'nonce',(args->>'signedAt')::bigint));
    ELSE RETURN denied;
  END CASE;
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RETURN denied;
END;
$$;

COMMIT;
