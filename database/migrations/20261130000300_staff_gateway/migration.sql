BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'ibeseech_staff_runtime'
      AND NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication)
  ) OR pg_has_role('ibeseech_runtime', 'ibeseech_staff_runtime', 'MEMBER')
    OR pg_has_role('ibeseech_staff_runtime', 'ibeseech_runtime', 'MEMBER')
    OR pg_has_role('ibeseech_staff_runtime', 'ibeseech_migrator', 'MEMBER') THEN
    RAISE EXCEPTION 'An isolated staff runtime role and dedicated migration role are required' USING ERRCODE = '42501';
  END IF;
END
$owner$;

CREATE TABLE ibeseech.staff_credentials (
  staff_id uuid PRIMARY KEY,
  environment text NOT NULL,
  email_key text NOT NULL CHECK (email_key ~ '^[0-9a-f]{64}$'),
  password_hash text NOT NULL CHECK (length(password_hash) BETWEEN 80 AND 220),
  totp_sealed text NOT NULL CHECK (length(totp_sealed) BETWEEN 64 AND 256),
  enrolled_at timestamptz,
  disabled_at timestamptz,
  last_step bigint NOT NULL DEFAULT -1 CHECK (last_step >= -1),
  UNIQUE (environment, email_key),
  FOREIGN KEY (environment, staff_id) REFERENCES ibeseech.authorization_staff(environment, id)
);
CREATE TABLE ibeseech.staff_invitations (
  digest text PRIMARY KEY CHECK (digest ~ '^[0-9a-f]{64}$'),
  environment text NOT NULL CHECK (environment IN ('local','development','staging','production')),
  email_key text NOT NULL CHECK (email_key ~ '^[0-9a-f]{64}$'),
  initial_role text NOT NULL CHECK (initial_role IN ('founder','administrator','moderator','reviewer')),
  issuer_id uuid,
  issuer_version integer,
  department_id uuid,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  revoked_at timestamptz,
  CHECK ((initial_role = 'founder') = (issuer_id IS NULL)),
  CHECK ((issuer_id IS NULL) = (issuer_version IS NULL)),
  FOREIGN KEY (environment, issuer_id) REFERENCES ibeseech.authorization_staff(environment, id)
);
CREATE TABLE ibeseech.staff_challenges (
  digest text PRIMARY KEY CHECK (digest ~ '^[0-9a-f]{64}$'),
  environment text NOT NULL,
  staff_id uuid NOT NULL,
  browser_key text NOT NULL CHECK (browser_key ~ '^[0-9a-f]{64}$'),
  authority_version integer NOT NULL,
  stage text NOT NULL CHECK (stage IN ('enroll','mfa','recover','gateway')),
  replacement_totp text,
  verified_at timestamptz,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  CHECK ((stage = 'gateway') = (verified_at IS NOT NULL)),
  CHECK ((stage = 'recover') = (replacement_totp IS NOT NULL)),
  FOREIGN KEY (environment, staff_id) REFERENCES ibeseech.authorization_staff(environment, id)
);
CREATE INDEX staff_challenges_deadline_idx ON ibeseech.staff_challenges(environment, expires_at);
CREATE TABLE ibeseech.staff_recovery_codes (
  staff_id uuid NOT NULL REFERENCES ibeseech.staff_credentials(staff_id),
  digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
  used_at timestamptz,
  PRIMARY KEY (staff_id, digest)
);
CREATE TABLE ibeseech.staff_sessions (
  context_id uuid PRIMARY KEY REFERENCES ibeseech.authorization_contexts(id),
  digest text NOT NULL UNIQUE CHECK (digest ~ '^[0-9a-f]{64}$'),
  environment text NOT NULL,
  staff_id uuid NOT NULL,
  last_activity timestamptz NOT NULL,
  idle_seconds integer NOT NULL CHECK (idle_seconds BETWEEN 1 AND 900),
  FOREIGN KEY (environment, staff_id) REFERENCES ibeseech.authorization_staff(environment, id)
);
CREATE INDEX staff_sessions_principal_idx ON ibeseech.staff_sessions(environment, staff_id);
CREATE TABLE ibeseech.staff_rate_windows (
  environment text NOT NULL,
  bucket text NOT NULL,
  reset_at timestamptz NOT NULL,
  attempts integer NOT NULL CHECK (attempts >= 1),
  PRIMARY KEY (environment, bucket)
);

DO $rls$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY[
    'staff_credentials','staff_invitations','staff_challenges','staff_recovery_codes','staff_sessions','staff_rate_windows'
  ] LOOP
    EXECUTE format('ALTER TABLE ibeseech.%I ENABLE ROW LEVEL SECURITY', relation);
    EXECUTE format('ALTER TABLE ibeseech.%I FORCE ROW LEVEL SECURITY', relation);
    EXECUTE format('REVOKE ALL ON ibeseech.%I FROM PUBLIC, ibeseech_runtime, ibeseech_staff_runtime', relation);
    EXECUTE format('CREATE POLICY staff_owner ON ibeseech.%I TO ibeseech_migrator USING (true) WITH CHECK (true)', relation);
  END LOOP;
END
$rls$;

CREATE FUNCTION ibeseech.staff_rate(env text, bucket_key text, ceiling integer)
RETURNS boolean LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE count_attempts integer;
BEGIN
  DELETE FROM ibeseech.staff_rate_windows WHERE environment = env AND reset_at <= clock_timestamp();
  INSERT INTO ibeseech.staff_rate_windows AS windows (environment, bucket, reset_at, attempts)
  VALUES (env, bucket_key, clock_timestamp() + interval '1 minute', 1)
  ON CONFLICT (environment, bucket) DO UPDATE SET attempts = least(windows.attempts + 1, ceiling + 1)
  RETURNING attempts INTO count_attempts;
  RETURN count_attempts <= ceiling;
END
$$;

CREATE FUNCTION ibeseech.staff_live_session(env text, session_digest text)
RETURNS ibeseech.staff_sessions LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
  SELECT s.* FROM ibeseech.staff_sessions s
  CROSS JOIN LATERAL ibeseech.authorization_actor(s.environment, s.context_id) actor
  WHERE s.environment = env AND s.digest = session_digest
    AND actor.id IS NOT NULL
    AND s.last_activity + make_interval(secs => s.idle_seconds) > clock_timestamp()
$$;

CREATE FUNCTION ibeseech.staff_bootstrap(env text, invitation_digest text, email_key text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM ibeseech.authorization_lock(env);
  IF EXISTS (SELECT 1 FROM ibeseech.authorization_staff s WHERE s.environment = env AND s.primary_role = 'founder')
    OR EXISTS (SELECT 1 FROM ibeseech.staff_invitations i WHERE i.environment = env
      AND i.initial_role = 'founder' AND i.revoked_at IS NULL AND i.expires_at > clock_timestamp()) THEN
    RETURN false;
  END IF;
  INSERT INTO ibeseech.staff_invitations (digest,environment,email_key,initial_role,expires_at)
  VALUES (invitation_digest, env, email_key, 'founder', clock_timestamp() + interval '30 minutes');
  PERFORM ibeseech.authorization_append_audit(env, NULL, NULL, NULL, 'staff.bootstrap', 'invited');
  RETURN true;
END
$$;

CREATE FUNCTION ibeseech.staff_api(env text, operation text, input jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  actor ibeseech.authorization_staff;
  target ibeseech.authorization_staff;
  credentials ibeseech.staff_credentials;
  invitation ibeseech.staff_invitations;
  challenge ibeseech.staff_challenges;
  session_row ibeseech.staff_sessions;
  browser text := input->>'browser';
  requested_email_key text := input->>'email';
  next_digest text := input->>'next';
  new_role text := input->>'role';
  scope_id uuid := (input->>'department')::uuid;
  principal uuid;
  context uuid;
  step bigint;
  now_at timestamptz;
  denied constant jsonb := '{"ok": false}';
BEGIN
  PERFORM ibeseech.authorization_lock(env);
  now_at := clock_timestamp();
  IF operation IN ('enroll_lookup','password_lookup','factor_lookup','redeem') THEN
    IF NOT ibeseech.staff_rate(env, 'global-auth', 60) THEN RETURN '{"ok":false,"limited":true}'; END IF;
    DELETE FROM ibeseech.staff_challenges WHERE environment = env AND expires_at <= now_at;
  END IF;
  IF operation IN ('session','invite','revoke_invitation','disable','signout','signout_all') THEN
    session_row := ibeseech.staff_live_session(env, input->>'session');
    IF session_row.context_id IS NULL THEN RETURN denied; END IF;
    actor := ibeseech.authorization_actor(env, session_row.context_id);
  END IF;

  IF operation = 'session' THEN
    IF input->>'touch' = 'true' THEN
      UPDATE ibeseech.staff_sessions SET last_activity = now_at WHERE context_id = session_row.context_id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'role', actor.primary_role,
      'staff', actor.id, 'recent', ibeseech.authorization_recent(env, session_row.context_id));
  ELSIF operation IN ('signout','signout_all') THEN
    UPDATE ibeseech.authorization_contexts c SET revoked_at = now_at
    WHERE c.environment = env AND c.staff_id = actor.id AND c.revoked_at IS NULL
      AND (operation = 'signout_all' OR c.id = session_row.context_id);
    IF operation = 'signout_all' THEN
      UPDATE ibeseech.authorization_staff SET authority_version = authority_version + 1 WHERE id = actor.id;
    END IF;
    PERFORM ibeseech.authorization_append_audit(env, actor.id, actor.id, session_row.context_id, 'staff.' || operation, 'applied');
    RETURN '{"ok": true}';
  ELSIF operation = 'disable' THEN
    SELECT s.* INTO target FROM ibeseech.authorization_staff s
      WHERE s.environment = env AND s.id = (input->>'target')::uuid;
    IF target.id IS NOT NULL AND ibeseech.authorization_assign_role(
      env, session_row.context_id, target.id, target.primary_role, false, NULL
    ) THEN
      UPDATE ibeseech.authorization_contexts SET revoked_at = now_at
        WHERE environment = env AND staff_id = target.id AND revoked_at IS NULL;
      UPDATE ibeseech.staff_credentials SET disabled_at = now_at WHERE staff_id = target.id;
      RETURN '{"ok": true}';
    END IF;
  ELSIF operation = 'invite' THEN
    IF new_role IN ('administrator','moderator','reviewer')
      AND ibeseech.authorization_recent(env, session_row.context_id)
      AND ibeseech.authorization_governance(actor,
        CASE WHEN new_role = 'administrator' THEN 'staff.admin.appoint' ELSE 'staff.role.assign' END,
        CASE WHEN scope_id IS NULL THEN 'global' ELSE 'department' END, scope_id)
      AND NOT EXISTS (SELECT 1 FROM ibeseech.staff_credentials c
        WHERE c.environment = env AND c.email_key = requested_email_key)
    THEN
      INSERT INTO ibeseech.staff_invitations (digest,environment,email_key,initial_role,issuer_id,issuer_version,department_id,expires_at)
      VALUES (next_digest,env,requested_email_key,new_role,actor.id,actor.authority_version,scope_id,now_at + interval '24 hours');
      PERFORM ibeseech.authorization_append_audit(env, actor.id, NULL, session_row.context_id, 'staff.invite', 'applied',
        NULL, jsonb_build_object('role',new_role,'scope',scope_id));
      RETURN '{"ok": true}';
    END IF;
  ELSIF operation = 'revoke_invitation' THEN
    SELECT i.* INTO invitation FROM ibeseech.staff_invitations i
      WHERE i.environment = env AND i.digest = input->>'invitation' AND i.used_at IS NULL
        AND i.revoked_at IS NULL AND i.expires_at > now_at AND i.initial_role <> 'founder';
    IF invitation.digest IS NOT NULL AND ibeseech.authorization_recent(env, session_row.context_id)
      AND (actor.primary_role = 'founder' OR
        (actor.id = invitation.issuer_id AND ibeseech.authorization_governance(
          actor, 'staff.role.assign', 'department', invitation.department_id
        )))
    THEN
      UPDATE ibeseech.staff_invitations SET revoked_at = now_at WHERE digest = invitation.digest;
      PERFORM ibeseech.authorization_append_audit(env, actor.id, NULL, session_row.context_id,
        'staff.invite.revoke', 'applied');
      RETURN '{"ok": true}';
    END IF;
  ELSIF operation IN ('enroll_lookup','enroll') THEN
    SELECT i.* INTO invitation FROM ibeseech.staff_invitations i
    WHERE i.environment = env AND i.digest = input->>'invitation' AND i.email_key = requested_email_key
      AND i.used_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now_at;
    IF invitation.digest IS NOT NULL THEN
      SELECT s.* INTO actor FROM ibeseech.authorization_staff s
        WHERE s.environment = env AND s.id = invitation.issuer_id AND s.active
          AND s.authority_version = invitation.issuer_version AND (s.role_until IS NULL OR s.role_until > now_at);
      IF (
        (invitation.initial_role = 'founder' AND NOT EXISTS (
          SELECT 1 FROM ibeseech.authorization_staff s WHERE s.environment = env AND s.primary_role = 'founder'
        )) OR (
          actor.id IS NOT NULL AND ibeseech.authorization_governance(actor,
            CASE WHEN invitation.initial_role = 'administrator' THEN 'staff.admin.appoint' ELSE 'staff.role.assign' END,
            CASE WHEN invitation.department_id IS NULL THEN 'global' ELSE 'department' END, invitation.department_id)
        )
      ) AND NOT EXISTS (
        SELECT 1 FROM ibeseech.staff_credentials c WHERE c.environment = env AND c.email_key = requested_email_key
      ) THEN
        IF operation = 'enroll_lookup' THEN RETURN '{"ok":true}'; END IF;
        INSERT INTO ibeseech.authorization_staff (environment,primary_role,department_id)
          VALUES (env,invitation.initial_role,invitation.department_id) RETURNING id INTO principal;
        INSERT INTO ibeseech.staff_credentials (staff_id,environment,email_key,password_hash,totp_sealed)
          VALUES (principal,env,requested_email_key,input->>'password_hash',input->>'sealed');
        UPDATE ibeseech.staff_invitations SET used_at = now_at WHERE digest = invitation.digest;
        INSERT INTO ibeseech.staff_challenges (digest,environment,staff_id,browser_key,authority_version,stage,expires_at)
          VALUES (next_digest,env,principal,browser,0,'enroll',now_at + interval '5 minutes');
        PERFORM ibeseech.authorization_append_audit(env, actor.id, principal, NULL, 'staff.enroll', 'pending-mfa');
        RETURN '{"ok": true}';
      END IF;
    END IF;
  ELSIF operation IN ('password_lookup','password_complete') THEN
    SELECT c.* INTO credentials FROM ibeseech.staff_credentials c
      JOIN ibeseech.authorization_staff s ON (s.environment,s.id) = (c.environment,c.staff_id)
      WHERE c.environment = env AND c.email_key = requested_email_key
        AND c.disabled_at IS NULL AND (s.active OR c.enrolled_at IS NULL)
        AND (s.role_until IS NULL OR s.role_until > now_at);
    IF operation = 'password_lookup' THEN
      IF NOT ibeseech.staff_rate(env, 'login:' || requested_email_key, 6) THEN RETURN '{"ok":false,"limited":true}'; END IF;
      IF credentials.staff_id IS NOT NULL THEN
        RETURN jsonb_build_object('ok', true, 'password_hash', credentials.password_hash);
      END IF;
    ELSIF credentials.staff_id IS NOT NULL AND credentials.password_hash = input->>'proof' THEN
      SELECT s.* INTO actor FROM ibeseech.authorization_staff s WHERE s.id = credentials.staff_id;
      INSERT INTO ibeseech.staff_challenges (digest,environment,staff_id,browser_key,authority_version,stage,expires_at)
        VALUES (next_digest,env,actor.id,browser,actor.authority_version,
          CASE WHEN credentials.enrolled_at IS NULL THEN 'enroll' ELSE 'mfa' END,now_at + interval '5 minutes');
      PERFORM ibeseech.authorization_append_audit(env, actor.id, NULL, NULL, 'staff.password', 'pending-mfa');
      RETURN jsonb_build_object('ok',true, 'setup',credentials.enrolled_at IS NULL,
        'sealed',CASE WHEN credentials.enrolled_at IS NULL THEN credentials.totp_sealed END);
    END IF;
  ELSIF operation IN ('factor_lookup','factor_complete','recover','redeem') THEN
    SELECT c.* INTO challenge FROM ibeseech.staff_challenges c JOIN ibeseech.authorization_staff s
      ON (s.environment,s.id) = (c.environment,c.staff_id)
      JOIN ibeseech.staff_credentials credential ON credential.staff_id = s.id AND credential.disabled_at IS NULL
      WHERE c.environment = env AND c.digest = input->>'challenge' AND c.browser_key = browser
        AND c.used_at IS NULL AND c.expires_at > now_at AND c.authority_version = s.authority_version
        AND (s.active OR c.stage = 'enroll') AND (s.role_until IS NULL OR s.role_until > now_at);
    IF challenge.digest IS NOT NULL THEN
      SELECT s.* INTO actor FROM ibeseech.authorization_staff s WHERE s.id = challenge.staff_id;
      SELECT c.* INTO credentials FROM ibeseech.staff_credentials c WHERE c.staff_id = actor.id;
      IF operation = 'factor_lookup' AND challenge.stage <> 'gateway' THEN
        IF NOT ibeseech.staff_rate(env, 'factor:' || actor.id, 8) THEN RETURN denied; END IF;
        RETURN jsonb_build_object('ok', true, 'stage', challenge.stage,
          'sealed', coalesce(challenge.replacement_totp,credentials.totp_sealed));
      ELSIF operation = 'recover' AND challenge.stage = 'mfa' AND actor.primary_role <> 'founder' THEN
        IF NOT ibeseech.staff_rate(env, 'factor:' || actor.id, 8) THEN RETURN denied; END IF;
        UPDATE ibeseech.staff_recovery_codes SET used_at = now_at
          WHERE staff_id = actor.id AND digest = input->>'code' AND used_at IS NULL;
        IF FOUND THEN
          UPDATE ibeseech.staff_challenges SET used_at = now_at WHERE digest = challenge.digest;
          INSERT INTO ibeseech.staff_challenges
            (digest,environment,staff_id,browser_key,authority_version,stage,replacement_totp,expires_at)
          VALUES (next_digest,env,actor.id,browser,actor.authority_version,'recover',input->>'sealed',now_at + interval '5 minutes');
          PERFORM ibeseech.authorization_append_audit(env, actor.id, NULL, NULL, 'staff.recovery', 'pending-new-mfa');
          RETURN '{"ok": true}';
        END IF;
      ELSIF operation = 'factor_complete' AND challenge.stage <> 'gateway' THEN
        step := (input->>'step')::bigint;
        IF step BETWEEN floor(extract(epoch FROM now_at) / 30)::bigint - 1
          AND floor(extract(epoch FROM now_at) / 30)::bigint + 1
          AND (challenge.stage = 'recover' OR step > credentials.last_step)
        THEN
          UPDATE ibeseech.staff_challenges SET used_at = now_at WHERE digest = challenge.digest;
          UPDATE ibeseech.staff_credentials SET last_step = step,
            enrolled_at = coalesce(enrolled_at,now_at),totp_sealed = coalesce(challenge.replacement_totp,totp_sealed)
          WHERE staff_id = actor.id;
          IF challenge.stage IN ('enroll','recover') THEN
            IF jsonb_array_length(input->'codes') IS DISTINCT FROM 8 THEN
              RAISE EXCEPTION 'Invalid recovery code inventory' USING ERRCODE = '22023';
            END IF;
            DELETE FROM ibeseech.staff_recovery_codes WHERE staff_id = actor.id;
            INSERT INTO ibeseech.staff_recovery_codes (staff_id,digest)
              SELECT actor.id, digest FROM jsonb_array_elements_text(input->'codes') AS codes(digest);
            UPDATE ibeseech.authorization_staff SET active = true, authority_version = authority_version + 1
              WHERE id = actor.id RETURNING * INTO actor;
            UPDATE ibeseech.authorization_contexts SET revoked_at = now_at
              WHERE environment = env AND staff_id = actor.id AND revoked_at IS NULL;
          END IF;
          INSERT INTO ibeseech.staff_challenges (digest,environment,staff_id,browser_key,authority_version,stage,verified_at,expires_at)
            VALUES (next_digest,env,actor.id,browser,actor.authority_version,'gateway',now_at,
              now_at + make_interval(secs => least(300,(input->>'ttl')::integer)));
          PERFORM ibeseech.authorization_append_audit(env, actor.id, NULL, NULL, 'staff.mfa', 'verified');
          RETURN '{"ok": true}';
        END IF;
      ELSIF operation = 'redeem' AND challenge.stage = 'gateway' THEN
        UPDATE ibeseech.staff_challenges SET used_at = now_at WHERE digest = challenge.digest;
        INSERT INTO ibeseech.authorization_contexts (environment,staff_id,authority_version,authenticated_at,expires_at)
          VALUES (env,actor.id,actor.authority_version,challenge.verified_at,
            challenge.verified_at + make_interval(secs => least(28800,(input->>'lifetime')::integer)))
          RETURNING id INTO context;
        INSERT INTO ibeseech.staff_sessions (context_id,digest,environment,staff_id,last_activity,idle_seconds)
          VALUES (context,next_digest,env,actor.id,now_at,least(900,(input->>'idle')::integer));
        PERFORM ibeseech.authorization_append_audit(env, actor.id, NULL, context, 'staff.gateway', 'redeemed');
        RETURN '{"ok": true}';
      END IF;
    END IF;
  END IF;
  IF operation <> 'session' THEN
    PERFORM ibeseech.authorization_append_audit(env, actor.id, NULL, NULL, 'staff.authentication', 'denied');
  END IF;
  RETURN denied;
END
$$;

REVOKE ALL ON FUNCTION ibeseech.staff_rate(text,text,integer), ibeseech.staff_live_session(text,text),
  ibeseech.staff_bootstrap(text,text,text), ibeseech.staff_api(text,text,jsonb) FROM PUBLIC, ibeseech_runtime;
GRANT USAGE ON SCHEMA ibeseech TO ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.staff_api(text,text,jsonb) TO ibeseech_staff_runtime;

COMMIT;
