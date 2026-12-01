BEGIN;

CREATE TABLE ibeseech.staff_profiles (
  staff_id uuid PRIMARY KEY REFERENCES ibeseech.staff_credentials(staff_id),
  contact_sealed text NOT NULL CHECK (length(contact_sealed) BETWEEN 40 AND 1800),
  updated_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
ALTER TABLE ibeseech.staff_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE ibeseech.staff_profiles FORCE ROW LEVEL SECURITY;
CREATE POLICY staff_profiles_owner ON ibeseech.staff_profiles TO ibeseech_migrator USING (true) WITH CHECK (true);
REVOKE ALL ON ibeseech.staff_profiles FROM PUBLIC, ibeseech_runtime, ibeseech_staff_runtime;

CREATE FUNCTION ibeseech.staff_enroll_profile(env text, code_digest text, role_name text, input jsonb, profile_sealed text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  result jsonb;
  principal uuid;
BEGIN
  IF env IS NULL OR env NOT IN ('local','development') OR (length(profile_sealed) BETWEEN 40 AND 1800) IS NOT TRUE THEN
    RETURN '{"ok":false}';
  END IF;
  result := CASE WHEN code_digest IS NULL THEN ibeseech.staff_api(env,'enroll',input)
    ELSE ibeseech.staff_register_with_code(env,code_digest,role_name,input) END;
  IF result->'ok' = 'true'::jsonb THEN
    SELECT staff_id INTO STRICT principal FROM ibeseech.staff_credentials WHERE environment=env AND email_key=input->>'email';
    INSERT INTO ibeseech.staff_profiles(staff_id,contact_sealed) VALUES(principal,profile_sealed);
  END IF;
  RETURN result;
END;
$$;

CREATE FUNCTION ibeseech.staff_account_command(env text, session_digest text, operation text, input jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  active_session ibeseech.staff_sessions;
  actor ibeseech.authorization_staff;
  denied constant jsonb := '{"ok":false}';
  secret_hash text;
  contact text;
  contexts jsonb;
  target uuid;
  changed timestamptz;
BEGIN
  IF env IS NULL OR env NOT IN ('local','development') THEN RETURN denied; END IF;
  PERFORM ibeseech.authorization_lock(env);
  active_session := ibeseech.staff_live_session(env,session_digest);
  actor := ibeseech.authorization_actor(env,active_session.context_id);
  IF actor.id IS NULL THEN RETURN denied; END IF;
  IF operation='profile' THEN
    SELECT contact_sealed INTO contact FROM ibeseech.staff_profiles WHERE staff_id=actor.id;
    RETURN jsonb_build_object('ok',true,'sealed',contact,'role',actor.primary_role,
      'recent',ibeseech.authorization_recent(env,active_session.context_id));
  ELSIF operation='sessions' THEN
    SELECT jsonb_agg(jsonb_build_object('id',c.id,'createdAt',c.authenticated_at,'lastActivity',s.last_activity,
      'expiresAt',least(c.expires_at,s.last_activity+make_interval(secs=>s.idle_seconds)), 'current',c.id=active_session.context_id)
      ORDER BY s.last_activity DESC) INTO contexts
      FROM ibeseech.authorization_contexts c JOIN ibeseech.staff_sessions s ON c.id=s.context_id
      WHERE c.environment=env AND c.staff_id=actor.id AND c.revoked_at IS NULL AND c.authority_version=actor.authority_version
        AND least(c.expires_at,s.last_activity+make_interval(secs=>s.idle_seconds))>clock_timestamp();
    RETURN jsonb_build_object('ok',true,'sessions',coalesce(contexts,'[]'::jsonb));
  END IF;
  IF NOT coalesce(ibeseech.authorization_recent(env,active_session.context_id),false) THEN RETURN denied; END IF;
  IF operation='profile.save' THEN
    IF (length(input->>'sealed') BETWEEN 40 AND 1800) IS NOT TRUE OR NOT EXISTS (
      SELECT 1 FROM ibeseech.staff_credentials WHERE staff_id=actor.id AND environment=env AND email_key=input->>'email'
    ) THEN RETURN denied; END IF;
    INSERT INTO ibeseech.staff_profiles(staff_id,contact_sealed) VALUES(actor.id,input->>'sealed')
      ON CONFLICT(staff_id) DO UPDATE SET contact_sealed=excluded.contact_sealed,updated_at=clock_timestamp();
    PERFORM ibeseech.authorization_append_audit(env,actor.id,actor.id,active_session.context_id,'staff.profile.update','applied');
  ELSIF operation='password.lookup' THEN
    IF NOT ibeseech.staff_rate(env,'staff-password-change:'||actor.id,6) THEN RETURN denied; END IF;
    SELECT password_hash INTO secret_hash FROM ibeseech.staff_credentials WHERE staff_id=actor.id AND disabled_at IS NULL;
    IF secret_hash IS NULL THEN RETURN denied; END IF;
    RETURN jsonb_build_object('ok',true,'passwordHash',secret_hash);
  ELSIF operation='password.change' THEN
    IF (length(input->>'next') BETWEEN 80 AND 220) IS NOT TRUE THEN RETURN denied; END IF;
    UPDATE ibeseech.staff_credentials SET password_hash=input->>'next'
      WHERE staff_id=actor.id AND disabled_at IS NULL AND password_hash=input->>'proof';
    IF NOT FOUND THEN RETURN denied; END IF;
    UPDATE ibeseech.authorization_staff SET authority_version=authority_version+1 WHERE id=actor.id;
    changed := clock_timestamp();
    UPDATE ibeseech.authorization_contexts SET revoked_at=changed WHERE environment=env AND staff_id=actor.id AND revoked_at IS NULL;
    UPDATE ibeseech.staff_challenges SET used_at=changed WHERE environment=env AND staff_id=actor.id AND used_at IS NULL;
    PERFORM ibeseech.authorization_append_audit(env,actor.id,actor.id,active_session.context_id,'staff.password.change','applied');
  ELSIF operation='session.revoke' THEN
    target := (input->>'context')::uuid;
    UPDATE ibeseech.authorization_contexts SET revoked_at=clock_timestamp()
      WHERE id=target AND environment=env AND staff_id=actor.id AND revoked_at IS NULL;
    IF NOT FOUND THEN RETURN denied; END IF;
    PERFORM ibeseech.authorization_append_audit(env,actor.id,target,active_session.context_id,'staff.session.revoke','applied');
    RETURN jsonb_build_object('ok',true,'current',target=active_session.context_id);
  ELSE RETURN denied;
  END IF;
  RETURN '{"ok":true}';
EXCEPTION WHEN invalid_text_representation THEN RETURN denied;
END;
$$;

REVOKE ALL ON FUNCTION ibeseech.staff_enroll_profile(text,text,text,jsonb,text), ibeseech.staff_account_command(text,text,text,jsonb)
  FROM PUBLIC, ibeseech_runtime, ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.staff_enroll_profile(text,text,text,jsonb,text), ibeseech.staff_account_command(text,text,text,jsonb)
  TO ibeseech_staff_runtime;

COMMIT;
