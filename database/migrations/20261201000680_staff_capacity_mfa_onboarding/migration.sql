BEGIN;

ALTER TABLE ibeseech.staff_credentials
  ADD COLUMN profile_required boolean NOT NULL DEFAULT false,
  ADD COLUMN onboarding_recovery_ack boolean NOT NULL DEFAULT false;
UPDATE ibeseech.staff_credentials SET profile_required = true WHERE enrolled_at IS NULL;

CREATE TABLE ibeseech.staff_operational_policy (
  environment text PRIMARY KEY CHECK (environment IN ('local','development','staging','production')),
  mode text NOT NULL CHECK (mode IN ('closed','invite_only','open')),
  limits jsonb NOT NULL CHECK (jsonb_typeof(limits) = 'object')
);
ALTER TABLE ibeseech.staff_operational_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE ibeseech.staff_operational_policy FORCE ROW LEVEL SECURITY;
CREATE POLICY staff_operational_policy_owner ON ibeseech.staff_operational_policy
  TO ibeseech_migrator USING (true) WITH CHECK (true);
REVOKE ALL ON ibeseech.staff_operational_policy FROM PUBLIC, ibeseech_runtime, ibeseech_staff_runtime;

CREATE FUNCTION ibeseech.staff_policy(env text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  platform jsonb := nullif(current_setting('ibeseech.staff_policy', true), '')::jsonb;
  operational ibeseech.staff_operational_policy;
  ceiling jsonb;
  limits jsonb;
  modes constant text[] := ARRAY['closed','invite_only','open'];
  platform_mode integer;
BEGIN
  SELECT p.* INTO operational FROM ibeseech.staff_operational_policy p WHERE p.environment=env;
  platform_mode := coalesce(array_position(modes, platform->>'mode'), 1);
  ceiling := coalesce(platform->'limits', '{"total":0,"founder":0,"administrator":0,"moderator":0,"reviewer":0}');
  SELECT jsonb_object_agg(role, least((ceiling->>role)::integer, (operational.limits->>role)::integer))
    INTO limits FROM unnest(ARRAY['total','founder','administrator','moderator','reviewer']) AS t(role);
  RETURN jsonb_build_object(
    'mode', modes[least(platform_mode, array_position(modes, operational.mode))],
    'maximumMode', modes[platform_mode], 'limits', limits, 'ceilings', ceiling
  );
END;
$$;

CREATE FUNCTION ibeseech.staff_registration_mode(env text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT ibeseech.staff_policy(env)->>'mode'
$$;

CREATE FUNCTION ibeseech.staff_enforce_capacity()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  limits jsonb;
  existing_total bigint;
  existing_role bigint;
  reactivating boolean := false;
BEGIN
  IF TG_OP='UPDATE' THEN
    reactivating := NOT OLD.active AND NEW.active AND EXISTS (
      SELECT 1 FROM ibeseech.staff_credentials c WHERE c.staff_id=NEW.id AND c.disabled_at IS NOT NULL
    );
    IF NEW.primary_role=OLD.primary_role AND NOT reactivating THEN RETURN NEW; END IF;
  END IF;
  PERFORM ibeseech.authorization_lock(NEW.environment);
  limits := ibeseech.staff_policy(NEW.environment)->'limits';
  SELECT count(*), count(*) FILTER (WHERE primary_role=NEW.primary_role) INTO existing_total,existing_role
    FROM ibeseech.authorization_staff WHERE environment=NEW.environment;
  IF (TG_OP='INSERT' AND (existing_total >= (limits->>'total')::integer
      OR existing_role >= (limits->>NEW.primary_role)::integer))
    OR (TG_OP='UPDATE' AND NEW.primary_role<>OLD.primary_role AND existing_role >= (limits->>NEW.primary_role)::integer)
    OR (reactivating AND (existing_total > (limits->>'total')::integer
      OR existing_role > (limits->>NEW.primary_role)::integer)) THEN
    RAISE EXCEPTION 'Staff capacity exceeded' USING ERRCODE='23514', CONSTRAINT='staff_capacity_limit';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER staff_capacity_guard BEFORE INSERT OR UPDATE OF primary_role,active
ON ibeseech.authorization_staff FOR EACH ROW EXECUTE FUNCTION ibeseech.staff_enforce_capacity();

CREATE FUNCTION ibeseech.staff_capacity_command(env text, session_digest text, operation text, input jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  live ibeseech.staff_sessions;
  actor ibeseech.authorization_staff;
  policy jsonb;
  limits jsonb := input->'limits';
  mode text := input->>'mode';
  kinds constant text[] := ARRAY['total','administrator','moderator','reviewer'];
  modes constant text[] := ARRAY['closed','invite_only','open'];
  occupancy jsonb;
  denied constant jsonb := '{"ok":false}';
BEGIN
  PERFORM ibeseech.authorization_lock(env);
  live := ibeseech.staff_live_session(env,session_digest);
  actor := ibeseech.authorization_actor(env,live.context_id);
  IF actor.primary_role IS DISTINCT FROM 'founder' THEN RETURN denied; END IF;
  policy := ibeseech.staff_policy(env);
  IF operation='capacity.save' THEN
    IF NOT coalesce(ibeseech.authorization_recent(env,live.context_id),false)
      OR (array_position(modes, mode) <= array_position(modes, policy->>'maximumMode')) IS NOT TRUE
      OR jsonb_typeof(limits) IS DISTINCT FROM 'object' THEN RETURN denied; END IF;
    IF EXISTS (SELECT 1 FROM unnest(kinds) AS t(kind) WHERE
      (jsonb_typeof(limits->kind)='number' AND limits->>kind ~ '^[0-9]{1,10}$'
       AND (limits->>kind)::numeric <= (policy->'ceilings'->>kind)::integer) IS NOT TRUE
    ) OR (SELECT count(*) FROM jsonb_object_keys(limits)) <> cardinality(kinds) THEN RETURN denied; END IF;
    INSERT INTO ibeseech.staff_operational_policy(environment, mode, limits)
      VALUES(env,mode,limits) ON CONFLICT (environment) DO UPDATE
      SET mode=EXCLUDED.mode, limits=EXCLUDED.limits;
    PERFORM ibeseech.authorization_append_audit(env,actor.id,NULL,live.context_id,
      'staff.capacity.save','applied',policy,ibeseech.staff_policy(env));
    policy := ibeseech.staff_policy(env);
  ELSIF operation <> 'capacity.view' THEN RETURN denied;
  END IF;
  SELECT jsonb_build_object('total',count(*),
    'founder',count(*) FILTER (WHERE primary_role='founder'),
    'administrator',count(*) FILTER (WHERE primary_role='administrator'),
    'moderator',count(*) FILTER (WHERE primary_role='moderator'),
    'reviewer',count(*) FILTER (WHERE primary_role='reviewer'))
    INTO occupancy FROM ibeseech.authorization_staff WHERE environment=env;
  RETURN policy || jsonb_build_object('ok',true,'occupancy',occupancy,
    'recent',ibeseech.authorization_recent(env,live.context_id));
END;
$$;

ALTER FUNCTION ibeseech.staff_apply(text,text,text) RENAME TO staff_apply_before_policy;
REVOKE ALL ON FUNCTION ibeseech.staff_apply_before_policy(text,text,text) FROM PUBLIC, ibeseech_runtime, ibeseech_staff_runtime;
CREATE FUNCTION ibeseech.staff_apply(env text, email_digest text, sealed_contact text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  PERFORM ibeseech.authorization_lock(env);
  IF ibeseech.staff_registration_mode(env)<>'open' THEN RETURN false; END IF;
  RETURN ibeseech.staff_apply_before_policy(env,email_digest,sealed_contact);
END;
$$;

ALTER FUNCTION ibeseech.staff_api(text,text,jsonb) RENAME TO staff_api_before_onboarding;
REVOKE ALL ON FUNCTION ibeseech.staff_api_before_onboarding(text,text,jsonb),
  ibeseech.staff_enroll_profile(text,text,text,jsonb,text) FROM PUBLIC, ibeseech_runtime, ibeseech_staff_runtime;

CREATE FUNCTION ibeseech.staff_api(env text, operation text, input jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  credential ibeseech.staff_credentials;
  challenge ibeseech.staff_challenges;
  live ibeseech.staff_sessions;
  actor ibeseech.authorization_staff;
  result jsonb;
  hours integer;
  violation text;
  now_at timestamptz;
  denied constant jsonb := '{"ok":false}';
BEGIN
  IF operation IN ('enroll_lookup','enroll','invite','factor_lookup','factor_complete',
    'redeem','profile.acknowledge','profile.complete') THEN
    PERFORM ibeseech.authorization_lock(env);
    now_at := clock_timestamp();
  END IF;
  IF operation IN ('enroll_lookup','enroll') AND ibeseech.staff_registration_mode(env)='closed' THEN
    RETURN denied;
  END IF;
  IF operation IN ('factor_lookup','factor_complete','redeem','profile.acknowledge','profile.complete') THEN
    SELECT c.* INTO challenge FROM ibeseech.staff_challenges c
      JOIN ibeseech.authorization_staff s ON (s.environment,s.id)=(c.environment,c.staff_id)
      JOIN ibeseech.staff_credentials a ON a.staff_id=s.id AND a.disabled_at IS NULL
      WHERE c.environment=env AND c.digest=input->>'challenge' AND c.browser_key=input->>'browser'
        AND c.used_at IS NULL AND c.expires_at>now_at AND c.authority_version=s.authority_version
        AND (s.active OR c.stage='enroll') AND (s.role_until IS NULL OR s.role_until>now_at);
    SELECT a.* INTO credential FROM ibeseech.staff_credentials a WHERE a.staff_id=challenge.staff_id;
  END IF;

  IF operation IN ('redeem','profile.acknowledge','profile.complete')
      AND challenge.stage='gateway' AND credential.profile_required THEN
    IF NOT ibeseech.staff_rate(env,'staff-profile:' || credential.staff_id,12) THEN RETURN denied; END IF;
    IF operation='redeem' THEN
      RETURN jsonb_build_object('ok',false,'profileRequired',credential.onboarding_recovery_ack);
    ELSIF operation='profile.acknowledge' THEN
      UPDATE ibeseech.staff_credentials SET onboarding_recovery_ack=true WHERE staff_id=credential.staff_id;
      RETURN '{"ok":false,"profileRequired":true}';
    ELSIF NOT credential.onboarding_recovery_ack OR credential.email_key IS DISTINCT FROM input->>'email'
      OR (length(input->>'profile') BETWEEN 40 AND 1800) IS NOT TRUE THEN RETURN denied;
    END IF;
    BEGIN
      INSERT INTO ibeseech.staff_profiles(staff_id, contact_sealed)
        VALUES(credential.staff_id,input->>'profile') ON CONFLICT (staff_id) DO UPDATE
        SET contact_sealed=EXCLUDED.contact_sealed, updated_at=now_at;
      UPDATE ibeseech.staff_credentials SET profile_required=false WHERE staff_id=credential.staff_id;
      result := ibeseech.staff_api_before_onboarding(env,'redeem',input);
      IF result->'ok' IS DISTINCT FROM 'true'::jsonb THEN RAISE SQLSTATE 'P6C01'; END IF;
      PERFORM ibeseech.authorization_append_audit(env,credential.staff_id,credential.staff_id,NULL,
        'staff.profile.complete','applied');
      RETURN result;
    EXCEPTION WHEN SQLSTATE 'P6C01' THEN RETURN denied;
    END;
  ELSIF operation='profile.complete' THEN RETURN denied;
  ELSIF operation='profile.acknowledge' THEN
    -- Existing staff can continue from a recovery-code rotation without onboarding.
    operation := 'redeem';
  END IF;

  IF operation='invite' THEN
    IF input ? 'expiresHours' AND (input->>'expiresHours' ~ '^[0-9]{1,3}$') IS NOT TRUE THEN RETURN denied; END IF;
    hours := coalesce((input->>'expiresHours')::integer,24);
    IF hours NOT BETWEEN 1 AND 168 THEN RETURN denied; END IF;
  END IF;

  result := ibeseech.staff_api_before_onboarding(env,operation,input);
  IF result->'ok' IS DISTINCT FROM 'true'::jsonb THEN RETURN result; END IF;
  IF operation='enroll' THEN
    UPDATE ibeseech.staff_credentials SET profile_required=true
      WHERE environment=env AND email_key=input->>'email';
  ELSIF operation='factor_lookup' AND credential.profile_required AND NOT credential.onboarding_recovery_ack THEN
    RETURN result || '{"showRecovery":true}';
  ELSIF operation='factor_complete' AND challenge.stage='mfa'
      AND credential.profile_required AND NOT credential.onboarding_recovery_ack THEN
    IF jsonb_array_length(input->'codes') IS DISTINCT FROM 8 THEN RAISE SQLSTATE '22023'; END IF;
    DELETE FROM ibeseech.staff_recovery_codes WHERE staff_id=credential.staff_id;
    INSERT INTO ibeseech.staff_recovery_codes(staff_id,digest)
      SELECT credential.staff_id,digest FROM jsonb_array_elements_text(input->'codes') AS codes(digest);
  ELSIF operation='invite' AND hours<>24 THEN
    live := ibeseech.staff_live_session(env,input->>'session');
    actor := ibeseech.authorization_actor(env,live.context_id);
    UPDATE ibeseech.staff_invitations i SET expires_at=least(
      now_at + make_interval(hours=>hours),
      CASE WHEN actor.primary_role='administrator' THEN ibeseech.admin_role_lease(actor,i.department_id) END
    ) WHERE i.environment=env AND i.digest=input->>'next';
    PERFORM ibeseech.authorization_append_audit(env,actor.id,NULL,live.context_id,
      'staff.invite.expiry','applied',NULL,jsonb_build_object('hours',hours));
  END IF;
  RETURN result;
EXCEPTION WHEN check_violation THEN
  IF operation='enroll' THEN
    GET STACKED DIAGNOSTICS violation = CONSTRAINT_NAME;
    IF violation = 'staff_capacity_limit' THEN RETURN denied; END IF;
  END IF;
  RAISE;
END;
$$;

REVOKE ALL ON FUNCTION ibeseech.staff_policy(text), ibeseech.staff_enforce_capacity(),
  ibeseech.staff_registration_mode(text), ibeseech.staff_capacity_command(text,text,text,jsonb),
  ibeseech.staff_api(text,text,jsonb), ibeseech.staff_apply(text,text,text)
  FROM PUBLIC, ibeseech_runtime, ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.staff_registration_mode(text),
  ibeseech.staff_capacity_command(text,text,text,jsonb), ibeseech.staff_api(text,text,jsonb),
  ibeseech.staff_apply(text,text,text) TO ibeseech_staff_runtime;

COMMIT;
