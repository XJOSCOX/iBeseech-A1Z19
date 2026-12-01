BEGIN;

CREATE TABLE ibeseech.staff_registration_code_uses (
  environment text NOT NULL CHECK (environment IN ('local','development')),
  digest text NOT NULL CHECK (digest ~ '^[a-f0-9]{64}$'),
  staff_id uuid REFERENCES ibeseech.authorization_staff(id),
  revoked_at timestamptz,
  recorded_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (environment, digest),
  CHECK ((staff_id IS NULL) <> (revoked_at IS NULL))
);

CREATE TABLE ibeseech.staff_registration_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  environment text NOT NULL CHECK (environment IN ('local','development')),
  email_key text NOT NULL CHECK (email_key ~ '^[a-f0-9]{64}$'),
  contact_sealed text NOT NULL CHECK (length(contact_sealed) BETWEEN 40 AND 1800),
  applied_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  UNIQUE (environment, email_key)
);

ALTER TABLE ibeseech.staff_registration_code_uses ENABLE ROW LEVEL SECURITY;
ALTER TABLE ibeseech.staff_registration_code_uses FORCE ROW LEVEL SECURITY;
ALTER TABLE ibeseech.staff_registration_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE ibeseech.staff_registration_applications FORCE ROW LEVEL SECURITY;
CREATE POLICY staff_registration_code_uses_owner ON ibeseech.staff_registration_code_uses TO ibeseech_migrator USING (true) WITH CHECK (true);
CREATE POLICY staff_registration_applications_owner ON ibeseech.staff_registration_applications TO ibeseech_migrator USING (true) WITH CHECK (true);
REVOKE ALL ON ibeseech.staff_registration_code_uses, ibeseech.staff_registration_applications FROM PUBLIC, ibeseech_runtime, ibeseech_staff_runtime;

CREATE FUNCTION ibeseech.staff_check_registration_code(env text, code_digest text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  IF env IS NULL OR env NOT IN ('local','development') OR (code_digest ~ '^[a-f0-9]{64}$') IS NOT TRUE THEN RETURN false; END IF;
  PERFORM ibeseech.authorization_lock(env);
  RETURN ibeseech.staff_rate(env,'authorization-code',24) AND NOT EXISTS (
    SELECT 1 FROM ibeseech.staff_registration_code_uses WHERE environment=env AND digest=code_digest
  );
END;
$$;

CREATE FUNCTION ibeseech.staff_register_with_code(env text, code_digest text, role_name text, input jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  founder ibeseech.authorization_staff;
  enrolled uuid;
  result jsonb;
  denied constant jsonb := '{"ok":false}';
BEGIN
  IF env IS NULL OR env NOT IN ('local','development')
    OR (role_name IN ('founder','administrator','moderator','reviewer')) IS NOT TRUE
    OR (code_digest ~ '^[a-f0-9]{64}$') IS NOT TRUE THEN RETURN denied; END IF;
  PERFORM ibeseech.authorization_lock(env);
  IF EXISTS (SELECT 1 FROM ibeseech.staff_registration_code_uses WHERE environment=env AND digest=code_digest) THEN RETURN denied; END IF;
  SELECT s.* INTO founder FROM ibeseech.authorization_staff s WHERE s.environment=env AND s.primary_role='founder';
  IF role_name='founder' THEN
    IF founder.id IS NOT NULL OR EXISTS (
      SELECT 1 FROM ibeseech.staff_invitations WHERE environment=env AND initial_role='founder'
        AND revoked_at IS NULL AND expires_at>clock_timestamp()
    ) THEN RETURN denied; END IF;
  ELSIF founder.id IS NULL OR NOT founder.active OR (founder.role_until IS NOT NULL AND founder.role_until<=clock_timestamp()) THEN
    RETURN denied;
  END IF;

  -- Reuse the governed invitation enrollment, including its inactive-before-MFA state.
  -- A failed enrollment rolls back the internal invitation, leaving the code unconsumed.
  BEGIN
    INSERT INTO ibeseech.staff_invitations(digest,environment,email_key,initial_role,issuer_id,issuer_version,expires_at)
      VALUES(input->>'invitation',env,input->>'email',role_name,founder.id,founder.authority_version,clock_timestamp()+interval '1 minute');
    result := ibeseech.staff_api(env,'enroll',input);
    IF result->'ok' IS DISTINCT FROM 'true'::jsonb THEN RAISE SQLSTATE 'P6B01'; END IF;
    SELECT staff_id INTO STRICT enrolled FROM ibeseech.staff_credentials WHERE environment=env AND email_key=input->>'email';
    INSERT INTO ibeseech.staff_registration_code_uses(environment,digest,staff_id) VALUES(env,code_digest,enrolled);
    PERFORM ibeseech.authorization_append_audit(env,founder.id,enrolled,NULL,'staff.registration.code','applied',NULL,jsonb_build_object('role',role_name));
    RETURN result;
  EXCEPTION WHEN SQLSTATE 'P6B01' OR integrity_constraint_violation THEN RETURN denied;
  END;
END;
$$;

CREATE FUNCTION ibeseech.revoke_staff_registration_code(env text, code_digest text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  IF env IS NULL OR env NOT IN ('local','development') OR (code_digest ~ '^[a-f0-9]{64}$') IS NOT TRUE THEN RETURN false; END IF;
  PERFORM ibeseech.authorization_lock(env);
  INSERT INTO ibeseech.staff_registration_code_uses(environment,digest,revoked_at) VALUES(env,code_digest,clock_timestamp()) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM ibeseech.authorization_append_audit(env,NULL,NULL,NULL,'staff.registration.code.revoke','applied');
  RETURN true;
END;
$$;

CREATE FUNCTION ibeseech.staff_apply(env text, email_digest text, sealed_contact text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE application uuid;
BEGIN
  IF env IS NULL OR env NOT IN ('local','development') OR (email_digest ~ '^[a-f0-9]{64}$') IS NOT TRUE THEN RETURN false; END IF;
  PERFORM ibeseech.authorization_lock(env);
  IF NOT ibeseech.staff_rate(env,'staff-application',20) THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM ibeseech.staff_credentials WHERE environment=env AND email_key=email_digest) THEN RETURN true; END IF;
  INSERT INTO ibeseech.staff_registration_applications(environment,email_key,contact_sealed)
    VALUES(env,email_digest,sealed_contact) ON CONFLICT DO NOTHING RETURNING id INTO application;
  IF application IS NOT NULL THEN
    PERFORM ibeseech.authorization_append_audit(env,NULL,application,NULL,'staff.registration.application','received');
  END IF;
  RETURN true;
END;
$$;

CREATE FUNCTION ibeseech.staff_list_applications(env text, session_digest text, page_offset integer)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  session_row ibeseech.staff_sessions;
  actor ibeseech.authorization_staff;
BEGIN
  IF env IS NULL OR env NOT IN ('local','development') THEN RETURN '{"ok":false}'; END IF;
  PERFORM ibeseech.authorization_lock(env);
  session_row := ibeseech.staff_live_session(env,session_digest);
  actor := ibeseech.authorization_actor(env,session_row.context_id);
  IF actor.primary_role IS DISTINCT FROM 'founder' OR NOT coalesce(ibeseech.authorization_recent(env,session_row.context_id),false) THEN
    RETURN '{"ok":false}';
  END IF;
  PERFORM ibeseech.authorization_append_audit(env,actor.id,NULL,session_row.context_id,'staff.registration.application.list','allowed');
  RETURN jsonb_build_object('ok',true,'rows',coalesce((SELECT jsonb_agg(item) FROM (
    SELECT jsonb_build_object('id',a.id,'sealed',a.contact_sealed,'appliedAt',a.applied_at) AS item
    FROM ibeseech.staff_registration_applications a WHERE a.environment=env AND NOT EXISTS (
      SELECT 1 FROM ibeseech.staff_credentials c WHERE c.environment=env AND c.email_key=a.email_key
    ) ORDER BY a.applied_at DESC,a.id OFFSET greatest(0,least(page_offset,1000000)) LIMIT 21
  ) listed),'[]'::jsonb));
END;
$$;

REVOKE ALL ON FUNCTION ibeseech.staff_check_registration_code(text,text), ibeseech.staff_register_with_code(text,text,text,jsonb), ibeseech.revoke_staff_registration_code(text,text),
  ibeseech.staff_apply(text,text,text), ibeseech.staff_list_applications(text,text,integer) FROM PUBLIC, ibeseech_runtime, ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.staff_check_registration_code(text,text), ibeseech.staff_register_with_code(text,text,text,jsonb), ibeseech.staff_apply(text,text,text),
  ibeseech.staff_list_applications(text,text,integer) TO ibeseech_staff_runtime;

COMMIT;
