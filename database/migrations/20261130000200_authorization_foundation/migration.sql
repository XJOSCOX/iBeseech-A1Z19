BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles
    WHERE rolname = current_user AND (rolsuper OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'Authorization objects require the dedicated migration role' USING ERRCODE = '42501';
  END IF;
END
$owner$;

-- Staff principals are separate from member accounts, which P4 counts for admission.
CREATE TABLE ibeseech.authorization_staff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  environment text NOT NULL CHECK (environment IN ('local', 'development', 'staging', 'production')),
  primary_role text NOT NULL CHECK (primary_role IN ('founder', 'administrator', 'moderator', 'reviewer')),
  department_id uuid,
  active boolean NOT NULL DEFAULT false,
  role_until timestamptz CHECK (isfinite(role_until)),
  authority_version integer NOT NULL DEFAULT 0 CHECK (authority_version >= 0),
  UNIQUE (environment, id)
);

-- Internal reference to an MFA-verified staff session. No bearer material is stored here.
CREATE TABLE ibeseech.authorization_contexts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  environment text NOT NULL,
  staff_id uuid NOT NULL,
  authority_version integer NOT NULL CHECK (authority_version >= 0),
  authenticated_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  CHECK (isfinite(authenticated_at) AND isfinite(expires_at)
    AND authenticated_at < expires_at AND expires_at <= authenticated_at + interval '8 hours'),
  FOREIGN KEY (environment, staff_id) REFERENCES ibeseech.authorization_staff(environment, id)
);

CREATE TABLE ibeseech.authorization_capabilities (
  id text PRIMARY KEY CHECK (id ~ '^[a-z][a-z0-9.-]{1,79}$'),
  enabled boolean NOT NULL DEFAULT false,
  eligible_roles text[] NOT NULL CHECK (
    cardinality(eligible_roles) > 0 AND array_position(eligible_roles, NULL) IS NULL
    AND eligible_roles <@ ARRAY['founder', 'administrator', 'moderator', 'reviewer']
  ),
  recent_auth boolean NOT NULL,
  delegable boolean NOT NULL DEFAULT false,
  package_allowed boolean NOT NULL DEFAULT false
);

CREATE TABLE ibeseech.authorization_packages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  environment text NOT NULL CHECK (environment IN ('local', 'development', 'staging', 'production')),
  package_key text NOT NULL CHECK (package_key ~ '^[a-z][a-z0-9-]{1,63}$'),
  scope_kind text NOT NULL,
  scope_id uuid,
  archived_at timestamptz,
  CONSTRAINT authorization_packages_scope CHECK (
    (scope_kind = 'global' AND scope_id IS NULL) OR
    (scope_kind IN ('region', 'department', 'case', 'operation', 'resource') AND scope_id IS NOT NULL)
  ),
  UNIQUE (environment, id),
  UNIQUE (environment, package_key)
);

CREATE TABLE ibeseech.authorization_package_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  environment text NOT NULL,
  package_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  capability_ids text[] NOT NULL CHECK (
    cardinality(capability_ids) BETWEEN 1 AND 64 AND array_position(capability_ids, NULL) IS NULL
  ),
  drafted_by uuid NOT NULL,
  published_at timestamptz,
  retired_at timestamptz,
  UNIQUE (package_id, version),
  UNIQUE (environment, id),
  FOREIGN KEY (environment, package_id) REFERENCES ibeseech.authorization_packages(environment, id),
  FOREIGN KEY (environment, drafted_by) REFERENCES ibeseech.authorization_staff(environment, id),
  CHECK (retired_at IS NULL OR (published_at IS NOT NULL AND retired_at >= published_at))
);

-- The approval issuer and policy are owned by the later staff-governance task.
CREATE TABLE ibeseech.authorization_publication_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  environment text NOT NULL,
  package_version_id uuid NOT NULL,
  approved_by uuid NOT NULL,
  policy_reference uuid NOT NULL,
  expires_at timestamptz NOT NULL CHECK (isfinite(expires_at)),
  CONSTRAINT authorization_publication_approval_version_key UNIQUE (environment, package_version_id),
  FOREIGN KEY (environment, package_version_id)
    REFERENCES ibeseech.authorization_package_versions(environment, id),
  FOREIGN KEY (environment, approved_by) REFERENCES ibeseech.authorization_staff(environment, id)
);

CREATE TABLE ibeseech.authorization_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  environment text NOT NULL,
  staff_id uuid NOT NULL,
  capability_id text REFERENCES ibeseech.authorization_capabilities(id),
  package_version_id uuid,
  scope_kind text NOT NULL,
  scope_id uuid,
  starts_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz,
  revoked_at timestamptz,
  granted_by uuid NOT NULL,
  management_grant_id uuid,
  parent_grant_id uuid,
  may_delegate boolean NOT NULL DEFAULT false,
  UNIQUE (environment, id),
  FOREIGN KEY (environment, staff_id) REFERENCES ibeseech.authorization_staff(environment, id),
  FOREIGN KEY (environment, granted_by) REFERENCES ibeseech.authorization_staff(environment, id),
  FOREIGN KEY (environment, package_version_id) REFERENCES ibeseech.authorization_package_versions(environment, id),
  FOREIGN KEY (environment, management_grant_id) REFERENCES ibeseech.authorization_grants(environment, id),
  FOREIGN KEY (environment, parent_grant_id) REFERENCES ibeseech.authorization_grants(environment, id),
  CHECK (num_nonnulls(capability_id, package_version_id) = 1 AND staff_id <> granted_by),
  CHECK (isfinite(starts_at) AND (expires_at IS NULL OR (isfinite(expires_at) AND expires_at > starts_at))),
  CHECK (revoked_at IS NULL OR revoked_at >= starts_at),
  CHECK ((parent_grant_id IS NULL) = (management_grant_id IS NULL)),
  CHECK (parent_grant_id IS NULL OR NOT may_delegate),
  CONSTRAINT authorization_grants_scope CHECK (
    (scope_kind = 'global' AND scope_id IS NULL) OR
    (scope_kind IN ('region', 'department', 'case', 'operation', 'resource') AND scope_id IS NOT NULL)
  )
);
CREATE INDEX authorization_grants_principal_idx ON ibeseech.authorization_grants(environment, staff_id);

-- Module-owned resource facts are written by approved server operations, never by the decision caller.
CREATE TABLE ibeseech.authorization_resources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  environment text NOT NULL CHECK (environment IN ('local', 'development', 'staging', 'production')),
  scope_kind text NOT NULL CHECK (scope_kind IN ('region', 'department', 'case', 'operation', 'resource')),
  scope_id uuid NOT NULL,
  owner_account_id uuid REFERENCES ibeseech.accounts(id),
  assigned_staff_id uuid,
  independent_reviewer_id uuid,
  enforcement_started_at timestamptz CHECK (isfinite(enforcement_started_at)),
  UNIQUE (environment, id),
  FOREIGN KEY (environment, assigned_staff_id) REFERENCES ibeseech.authorization_staff(environment, id),
  FOREIGN KEY (environment, independent_reviewer_id) REFERENCES ibeseech.authorization_staff(environment, id)
);

CREATE TABLE ibeseech.authorization_conflicts (
  environment text NOT NULL,
  resource_id uuid NOT NULL,
  staff_id uuid NOT NULL,
  PRIMARY KEY (environment, resource_id, staff_id),
  FOREIGN KEY (environment, resource_id) REFERENCES ibeseech.authorization_resources(environment, id),
  FOREIGN KEY (environment, staff_id) REFERENCES ibeseech.authorization_staff(environment, id)
);

CREATE TABLE ibeseech.authorization_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  environment text NOT NULL CHECK (environment IN ('local', 'development', 'staging', 'production')),
  actor_id uuid,
  object_id uuid,
  authority_id uuid,
  operation text NOT NULL,
  outcome text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  before_state jsonb,
  after_state jsonb,
  previous_hash bytea NOT NULL,
  event_hash bytea NOT NULL,
  CHECK (length(previous_hash) = 32 AND length(event_hash) = 32)
);
CREATE INDEX authorization_audit_environment_idx ON ibeseech.authorization_audit(environment, id);

DO $rls$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'authorization_staff', 'authorization_contexts', 'authorization_capabilities',
    'authorization_packages', 'authorization_package_versions', 'authorization_publication_approvals', 'authorization_grants',
    'authorization_resources', 'authorization_conflicts', 'authorization_audit'
  ] LOOP
    EXECUTE format('ALTER TABLE ibeseech.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE ibeseech.%I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('REVOKE ALL ON ibeseech.%I FROM PUBLIC, ibeseech_runtime', table_name);
    IF table_name = 'authorization_audit' THEN
      EXECUTE 'CREATE POLICY audit_read ON ibeseech.authorization_audit FOR SELECT TO ibeseech_migrator USING (true)';
      EXECUTE 'CREATE POLICY audit_append ON ibeseech.authorization_audit FOR INSERT TO ibeseech_migrator WITH CHECK (true)';
    ELSE
      EXECUTE format('CREATE POLICY authorization_owner ON ibeseech.%I TO ibeseech_migrator USING (true) WITH CHECK (true)', table_name);
    END IF;
  END LOOP;
END
$rls$;

CREATE FUNCTION ibeseech.authorization_scope_contains(
  outer_kind text, outer_id uuid, inner_kind text, inner_id uuid
) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT CASE
    WHEN inner_kind = 'global' AND inner_id IS NULL THEN outer_kind = 'global' AND outer_id IS NULL
    WHEN inner_kind IN ('region', 'department', 'case', 'operation', 'resource') AND inner_id IS NOT NULL
      THEN (outer_kind = 'global' AND outer_id IS NULL) OR (outer_kind = inner_kind AND outer_id = inner_id)
    ELSE false
  END IS TRUE
$$;

CREATE FUNCTION ibeseech.authorization_lock(env text) RETURNS void
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF env IS NULL OR env NOT IN ('local', 'development', 'staging', 'production')
    OR current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Invalid authorization transaction' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ibeseech.authorization:' || env, 0));
END
$$;

CREATE FUNCTION ibeseech.authorization_actor(env text, context_id uuid)
RETURNS ibeseech.authorization_staff LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
  SELECT s.* FROM ibeseech.authorization_staff s
  JOIN ibeseech.authorization_contexts c
    ON c.environment = s.environment AND c.staff_id = s.id
  WHERE s.environment = env AND c.id = context_id AND s.active
    AND (s.role_until IS NULL OR s.role_until > clock_timestamp())
    AND c.revoked_at IS NULL AND c.authority_version = s.authority_version
    AND c.authenticated_at <= clock_timestamp() AND c.expires_at > clock_timestamp()
$$;

CREATE FUNCTION ibeseech.authorization_effective_grants(
  env text, principal uuid, capability text, requested_kind text, requested_id uuid
) RETURNS SETOF ibeseech.authorization_grants
LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
  SELECT g.* FROM ibeseech.authorization_grants g
  JOIN ibeseech.authorization_staff s ON (s.environment, s.id) = (g.environment, g.staff_id)
  JOIN ibeseech.authorization_capabilities c ON c.id = capability AND c.enabled
    AND s.primary_role = ANY(c.eligible_roles)
  LEFT JOIN ibeseech.authorization_package_versions v ON (v.environment, v.id) = (g.environment, g.package_version_id)
  LEFT JOIN ibeseech.authorization_packages p ON (p.environment, p.id) = (v.environment, v.package_id)
  LEFT JOIN ibeseech.authorization_grants parent ON (parent.environment, parent.id) = (g.environment, g.parent_grant_id)
  LEFT JOIN ibeseech.authorization_grants management
    ON (management.environment, management.id) = (g.environment, g.management_grant_id)
  LEFT JOIN ibeseech.authorization_staff delegator ON (delegator.environment, delegator.id) = (g.environment, g.granted_by)
  WHERE g.environment = env AND g.staff_id = principal AND s.active
    AND (s.role_until IS NULL OR s.role_until > clock_timestamp())
    AND ibeseech.authorization_scope_contains(g.scope_kind, g.scope_id, requested_kind, requested_id)
    AND g.revoked_at IS NULL AND g.starts_at <= clock_timestamp()
    AND (g.expires_at IS NULL OR g.expires_at > clock_timestamp())
    AND (
      g.capability_id = capability OR (
        c.package_allowed AND capability = ANY(v.capability_ids)
        AND v.published_at <= clock_timestamp() AND v.retired_at IS NULL AND p.archived_at IS NULL
        AND ibeseech.authorization_scope_contains(p.scope_kind, p.scope_id, requested_kind, requested_id)
      )
    )
    AND (g.parent_grant_id IS NULL OR (
      delegator.active AND delegator.primary_role = 'administrator'
      AND (delegator.role_until IS NULL OR delegator.role_until > clock_timestamp())
      AND delegator.primary_role = ANY(c.eligible_roles)
      AND c.delegable
      AND parent.staff_id = delegator.id AND parent.revoked_at IS NULL AND parent.may_delegate
      AND parent.starts_at <= clock_timestamp() AND (parent.expires_at IS NULL OR parent.expires_at > clock_timestamp())
      AND parent.parent_grant_id IS NULL
      AND parent.capability_id IS NOT DISTINCT FROM g.capability_id
      AND parent.package_version_id IS NOT DISTINCT FROM g.package_version_id
      AND ibeseech.authorization_scope_contains(parent.scope_kind, parent.scope_id, g.scope_kind, g.scope_id)
      AND management.staff_id = delegator.id AND management.capability_id = 'staff.grant.manage'
      AND management.parent_grant_id IS NULL AND management.revoked_at IS NULL
      AND management.starts_at <= clock_timestamp()
      AND (management.expires_at IS NULL OR management.expires_at > clock_timestamp())
      AND ibeseech.authorization_scope_contains(management.scope_kind, management.scope_id, g.scope_kind, g.scope_id)
    ))
  ORDER BY (g.capability_id IS NULL), g.id
$$;

CREATE FUNCTION ibeseech.authorization_recent(env text, context_id uuid) RETURNS boolean
LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM ibeseech.authorization_contexts c
    WHERE c.environment = env AND c.id = context_id
      AND c.authenticated_at > clock_timestamp() - interval '5 minutes')
$$;

CREATE FUNCTION ibeseech.authorization_audit_digest(event ibeseech.authorization_audit)
RETURNS bytea LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT sha256(convert_to(jsonb_build_array(
    encode(event.previous_hash, 'hex'), event.id, event.environment, event.actor_id, event.object_id,
    event.authority_id, event.operation, event.outcome, extract(epoch FROM event.recorded_at),
    event.before_state, event.after_state
  )::text, 'UTF8'))
$$;

CREATE FUNCTION ibeseech.authorization_append_audit(
  env text, actor uuid, object uuid, authority uuid, action_name text, result text,
  previous_state jsonb DEFAULT NULL, resulting_state jsonb DEFAULT NULL
) RETURNS void LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE event ibeseech.authorization_audit;
BEGIN
  PERFORM ibeseech.authorization_lock(env);
  SELECT a.event_hash INTO event.previous_hash FROM ibeseech.authorization_audit a
    WHERE a.environment = env ORDER BY a.id DESC LIMIT 1;
  event.previous_hash := coalesce(event.previous_hash, decode(repeat('00', 32), 'hex'));
  event.id := nextval('ibeseech.authorization_audit_id_seq');
  event.environment := env;
  event.actor_id := actor;
  event.object_id := object;
  event.authority_id := authority;
  event.operation := action_name;
  event.outcome := result;
  event.recorded_at := clock_timestamp();
  event.before_state := previous_state;
  event.after_state := resulting_state;
  event.event_hash := ibeseech.authorization_audit_digest(event);
  INSERT INTO ibeseech.authorization_audit OVERRIDING SYSTEM VALUE SELECT (event).*;
END
$$;

CREATE FUNCTION ibeseech.authorization_audit_checkpoint(env text)
RETURNS TABLE (event_id bigint, event_hash bytea)
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT a.id, a.event_hash FROM ibeseech.authorization_audit a
  WHERE a.environment = env ORDER BY a.id DESC LIMIT 1
$$;

CREATE FUNCTION ibeseech.authorization_verify_audit(
  env text, expected_id bigint DEFAULT NULL, expected_hash bytea DEFAULT NULL
) RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT env IN ('local', 'development', 'staging', 'production')
    AND num_nonnulls(expected_id, expected_hash) IN (0, 2)
    AND (expected_id IS NULL OR EXISTS (SELECT 1 FROM ibeseech.authorization_audit a
      WHERE a.environment = env AND a.id = expected_id AND a.event_hash = expected_hash))
    AND NOT EXISTS (
      SELECT 1 FROM (
        SELECT a AS event, lag(a.event_hash, 1, decode(repeat('00', 32), 'hex')) OVER (ORDER BY a.id) AS predecessor
        FROM ibeseech.authorization_audit a WHERE a.environment = env
      ) chain
      WHERE (chain.event).previous_hash <> chain.predecessor
        OR (chain.event).event_hash <> ibeseech.authorization_audit_digest(chain.event)
    )
$$;

CREATE FUNCTION ibeseech.authorization_reject_audit_change() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'Authorization audit is append-only' USING ERRCODE = '42501';
END
$$;
CREATE TRIGGER authorization_audit_immutable
  BEFORE UPDATE OR DELETE OR TRUNCATE ON ibeseech.authorization_audit
  FOR EACH STATEMENT EXECUTE FUNCTION ibeseech.authorization_reject_audit_change();

CREATE FUNCTION ibeseech.authorization_governance(
  actor ibeseech.authorization_staff, capability text, scope_kind text, scope_id uuid
) RETURNS boolean LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
  SELECT actor.id IS NOT NULL AND (
    actor.primary_role = 'founder' OR (
      actor.primary_role = 'administrator' AND capability <> 'staff.admin.appoint'
      AND EXISTS (SELECT 1 FROM ibeseech.authorization_effective_grants(
        actor.environment, actor.id, capability, scope_kind, scope_id
      ) g WHERE g.capability_id = capability AND g.parent_grant_id IS NULL)
    )
  )
$$;

-- Governance commands derive targets and scopes on the server and write evidence in the same transaction.
CREATE FUNCTION ibeseech.authorization_assign_role(
  env text, context_id uuid, target_id uuid, new_role text, active_role boolean, role_expiry timestamptz
) RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  actor ibeseech.authorization_staff;
  target ibeseech.authorization_staff;
  capability text;
  allowed boolean;
BEGIN
  PERFORM ibeseech.authorization_lock(env);
  actor := ibeseech.authorization_actor(env, context_id);
  SELECT s.* INTO target FROM ibeseech.authorization_staff s WHERE s.environment = env AND s.id = target_id;
  capability := CASE WHEN 'administrator' IN (target.primary_role, new_role)
    THEN 'staff.admin.appoint' ELSE 'staff.role.assign' END;
  allowed := target.id IS NOT NULL AND actor.id <> target.id AND active_role IS NOT NULL
    AND target.primary_role <> 'founder' AND new_role IN ('administrator', 'moderator', 'reviewer')
    AND (active_role OR (new_role = target.primary_role AND role_expiry IS NULL))
    AND (role_expiry IS NULL OR (isfinite(role_expiry) AND role_expiry > clock_timestamp()))
    AND ibeseech.authorization_recent(env, context_id)
    AND ibeseech.authorization_governance(actor, capability,
      CASE WHEN target.department_id IS NULL THEN 'global' ELSE 'department' END, target.department_id)
    AND (actor.primary_role = 'founder' OR NOT active_role OR (
      (actor.role_until IS NULL OR role_expiry <= actor.role_until)
      AND EXISTS (SELECT 1 FROM ibeseech.authorization_effective_grants(
        env, actor.id, capability, CASE WHEN target.department_id IS NULL THEN 'global' ELSE 'department' END,
        target.department_id
      ) g WHERE g.capability_id = capability AND g.parent_grant_id IS NULL
        AND (g.expires_at IS NULL OR role_expiry <= g.expires_at))
    ));
  IF allowed IS NOT TRUE THEN
    PERFORM ibeseech.authorization_append_audit(env, actor.id, NULL, NULL, 'staff.role.assign', 'denied');
    RETURN false;
  END IF;
  IF (new_role, active_role, role_expiry) IS NOT DISTINCT FROM (target.primary_role, target.active, target.role_until) THEN
    RETURN true;
  END IF;
  UPDATE ibeseech.authorization_staff SET primary_role = new_role, active = active_role,
    role_until = role_expiry, authority_version = authority_version + 1 WHERE id = target.id;
  UPDATE ibeseech.authorization_grants SET revoked_at = clock_timestamp()
    WHERE environment = env AND staff_id = target.id AND revoked_at IS NULL;
  PERFORM ibeseech.authorization_append_audit(env, actor.id, target.id, NULL, capability, 'applied',
    jsonb_build_object('role', target.primary_role, 'active', target.active, 'expires', extract(epoch FROM target.role_until)),
    jsonb_build_object('role', new_role, 'active', active_role, 'expires', extract(epoch FROM role_expiry)));
  RETURN true;
END
$$;

CREATE FUNCTION ibeseech.authorization_issue_grant(
  env text, context_id uuid, target_id uuid, requested_capability text, package_version uuid,
  requested_kind text, requested_scope uuid, expiry timestamptz, allow_delegation boolean
) RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  actor ibeseech.authorization_staff;
  target ibeseech.authorization_staff;
  management ibeseech.authorization_grants;
  parent ibeseech.authorization_grants;
  capabilities text[];
  new_id uuid;
BEGIN
  PERFORM ibeseech.authorization_lock(env);
  actor := ibeseech.authorization_actor(env, context_id);
  SELECT s.* INTO target FROM ibeseech.authorization_staff s
    WHERE s.environment = env AND s.id = target_id AND s.active
      AND (s.role_until IS NULL OR s.role_until > clock_timestamp());
  IF requested_capability IS NOT NULL AND package_version IS NULL THEN
    capabilities := ARRAY[requested_capability];
  ELSIF package_version IS NOT NULL AND requested_capability IS NULL THEN
    SELECT v.capability_ids INTO capabilities
    FROM ibeseech.authorization_package_versions v JOIN ibeseech.authorization_packages p ON p.id = v.package_id
    WHERE v.id = package_version AND v.environment = env AND v.published_at <= clock_timestamp()
      AND v.retired_at IS NULL AND p.archived_at IS NULL
      AND ibeseech.authorization_scope_contains(p.scope_kind, p.scope_id, requested_kind, requested_scope);
  END IF;

  IF actor.primary_role = 'administrator' THEN
    SELECT g.* INTO management FROM ibeseech.authorization_effective_grants(
      env, actor.id, 'staff.grant.manage', requested_kind, requested_scope
    ) g WHERE g.capability_id = 'staff.grant.manage' AND g.parent_grant_id IS NULL
      AND (g.expires_at IS NULL OR expiry <= g.expires_at)
    LIMIT 1;
    SELECT g.* INTO parent FROM ibeseech.authorization_effective_grants(
      env, actor.id, capabilities[1], requested_kind, requested_scope
    ) g WHERE g.capability_id IS NOT DISTINCT FROM requested_capability
      AND g.package_version_id IS NOT DISTINCT FROM package_version AND g.may_delegate
      AND g.parent_grant_id IS NULL AND (g.expires_at IS NULL OR expiry <= g.expires_at)
    LIMIT 1;
  END IF;

  IF (
    actor.id IS NOT NULL AND target.id IS NOT NULL AND actor.id <> target.id
    AND target.primary_role <> 'founder' AND allow_delegation IS NOT NULL
    AND (expiry IS NULL OR (isfinite(expiry) AND expiry > clock_timestamp()))
    AND (target.role_until IS NULL OR expiry <= target.role_until)
    AND ibeseech.authorization_scope_contains('global', NULL, requested_kind, requested_scope)
    AND ibeseech.authorization_recent(env, context_id)
    AND (
      actor.primary_role = 'founder' OR (
        actor.primary_role = 'administrator' AND NOT allow_delegation
        AND management.id IS NOT NULL AND parent.id IS NOT NULL
        AND (actor.role_until IS NULL OR expiry <= actor.role_until)
      )
    )
    AND capabilities IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM unnest(capabilities) AS candidate(id)
      LEFT JOIN ibeseech.authorization_capabilities c ON c.id = candidate.id
      WHERE c.enabled IS DISTINCT FROM true OR NOT (target.primary_role = ANY(c.eligible_roles))
        OR (package_version IS NOT NULL AND NOT c.package_allowed)
        OR (allow_delegation AND NOT c.delegable)
        OR (actor.primary_role = 'administrator' AND
          (NOT c.delegable OR NOT ('administrator' = ANY(c.eligible_roles))))
    )
  ) IS NOT TRUE THEN
    PERFORM ibeseech.authorization_append_audit(env, actor.id, NULL, NULL, 'staff.grant.issue', 'denied');
    RETURN NULL;
  END IF;
  INSERT INTO ibeseech.authorization_grants (
    environment, staff_id, capability_id, package_version_id, scope_kind, scope_id,
    expires_at, granted_by, management_grant_id, parent_grant_id, may_delegate
  ) VALUES (
    env, target.id, requested_capability, package_version, requested_kind, requested_scope,
    expiry, actor.id, management.id, parent.id, allow_delegation
  ) RETURNING id INTO new_id;
  PERFORM ibeseech.authorization_append_audit(env, actor.id, target.id, management.id, 'staff.grant.issue', 'applied',
    NULL, jsonb_build_object('grant', new_id, 'capability', requested_capability, 'package_version', package_version,
      'scope_kind', requested_kind, 'scope_id', requested_scope, 'expires', extract(epoch FROM expiry),
      'may_delegate', allow_delegation, 'parent_grant', parent.id));
  RETURN new_id;
END
$$;

CREATE FUNCTION ibeseech.authorization_revoke_grant(env text, context_id uuid, grant_id uuid)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  actor ibeseech.authorization_staff;
  target_grant ibeseech.authorization_grants;
BEGIN
  PERFORM ibeseech.authorization_lock(env);
  actor := ibeseech.authorization_actor(env, context_id);
  SELECT g.* INTO target_grant FROM ibeseech.authorization_grants g WHERE g.environment = env AND g.id = grant_id;
  IF (actor.id <> target_grant.staff_id AND target_grant.id IS NOT NULL
    AND ibeseech.authorization_recent(env, context_id)
    AND (actor.primary_role = 'founder' OR (
      actor.primary_role = 'administrator' AND actor.id = target_grant.granted_by
      AND ibeseech.authorization_governance(actor, 'staff.grant.manage', target_grant.scope_kind, target_grant.scope_id)
    ))) IS NOT TRUE THEN
    PERFORM ibeseech.authorization_append_audit(env, actor.id, NULL, NULL, 'staff.grant.revoke', 'denied');
    RETURN false;
  END IF;
  IF target_grant.revoked_at IS NULL THEN
    UPDATE ibeseech.authorization_grants SET revoked_at = clock_timestamp() WHERE id = target_grant.id;
    PERFORM ibeseech.authorization_append_audit(env, actor.id, target_grant.staff_id, target_grant.id,
      'staff.grant.revoke', 'applied', jsonb_build_object('revoked', false), jsonb_build_object('revoked', true));
  END IF;
  RETURN true;
END
$$;

CREATE FUNCTION ibeseech.authorization_draft_package(
  env text, context_id uuid, requested_key text, requested_kind text, requested_scope uuid, requested_capabilities text[]
) RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  actor ibeseech.authorization_staff;
  target_package ibeseech.authorization_packages;
  new_version integer;
  new_id uuid;
BEGIN
  PERFORM ibeseech.authorization_lock(env);
  actor := ibeseech.authorization_actor(env, context_id);
  SELECT p.* INTO target_package FROM ibeseech.authorization_packages p
    WHERE p.environment = env AND p.package_key = requested_key;
  IF (requested_key ~ '^[a-z][a-z0-9-]{1,63}$'
    AND cardinality(requested_capabilities) BETWEEN 1 AND 64
    AND cardinality(requested_capabilities) = (SELECT count(DISTINCT id) FROM unnest(requested_capabilities) AS ids(id))
    AND ibeseech.authorization_scope_contains('global', NULL, requested_kind, requested_scope)
    AND (target_package.id IS NULL OR (
      target_package.archived_at IS NULL AND target_package.scope_kind = requested_kind
      AND target_package.scope_id IS NOT DISTINCT FROM requested_scope
    ))
    AND ibeseech.authorization_recent(env, context_id)
    AND ibeseech.authorization_governance(actor, 'staff.package.draft', requested_kind, requested_scope)
    AND NOT EXISTS (SELECT 1 FROM unnest(requested_capabilities) AS candidate(id)
      LEFT JOIN ibeseech.authorization_capabilities c ON c.id = candidate.id
      WHERE c.package_allowed IS DISTINCT FROM true)
  ) IS NOT TRUE THEN
    PERFORM ibeseech.authorization_append_audit(env, actor.id, NULL, NULL, 'staff.package.draft', 'denied');
    RETURN NULL;
  END IF;
  IF target_package.id IS NULL THEN
    INSERT INTO ibeseech.authorization_packages (environment, package_key, scope_kind, scope_id)
      VALUES (env, requested_key, requested_kind, requested_scope) RETURNING * INTO target_package;
  END IF;
  SELECT coalesce(max(v.version), 0) + 1 INTO new_version FROM ibeseech.authorization_package_versions v
    WHERE v.environment = env AND v.package_id = target_package.id;
  INSERT INTO ibeseech.authorization_package_versions (environment, package_id, version, capability_ids, drafted_by)
    VALUES (env, target_package.id, new_version, requested_capabilities, actor.id) RETURNING id INTO new_id;
  PERFORM ibeseech.authorization_append_audit(env, actor.id, target_package.id, new_id, 'staff.package.draft', 'applied',
    NULL, jsonb_build_object('version', new_version, 'capabilities', to_jsonb(requested_capabilities)));
  RETURN new_id;
END
$$;

CREATE FUNCTION ibeseech.authorization_publish_package(env text, context_id uuid, approval_id uuid)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  actor ibeseech.authorization_staff;
  version_row ibeseech.authorization_package_versions;
  approval ibeseech.authorization_publication_approvals;
BEGIN
  PERFORM ibeseech.authorization_lock(env);
  actor := ibeseech.authorization_actor(env, context_id);
  SELECT a.* INTO approval FROM ibeseech.authorization_publication_approvals a
    JOIN ibeseech.authorization_staff reviewer ON (reviewer.environment, reviewer.id) = (a.environment, a.approved_by)
    WHERE a.environment = env AND a.id = approval_id AND a.expires_at > clock_timestamp()
      AND reviewer.active AND (reviewer.role_until IS NULL OR reviewer.role_until > clock_timestamp());
  SELECT v.* INTO version_row FROM ibeseech.authorization_package_versions v
    JOIN ibeseech.authorization_packages p ON (p.environment, p.id) = (v.environment, v.package_id)
    WHERE v.environment = env AND v.id = approval.package_version_id AND p.archived_at IS NULL;
  IF (actor.primary_role = 'founder' AND ibeseech.authorization_recent(env, context_id)
    AND version_row.id IS NOT NULL AND version_row.published_at IS NULL AND version_row.retired_at IS NULL
    AND approval.approved_by <> version_row.drafted_by
    AND NOT EXISTS (
      SELECT 1 FROM unnest(version_row.capability_ids) AS candidate(id)
      LEFT JOIN ibeseech.authorization_capabilities c ON c.id = candidate.id
      WHERE c.enabled IS DISTINCT FROM true OR c.package_allowed IS DISTINCT FROM true
    )
  ) IS NOT TRUE THEN
    PERFORM ibeseech.authorization_append_audit(env, actor.id, NULL, NULL, 'staff.package.publish', 'denied');
    RETURN false;
  END IF;
  UPDATE ibeseech.authorization_package_versions SET published_at = clock_timestamp() WHERE id = version_row.id;
  PERFORM ibeseech.authorization_append_audit(env, actor.id, version_row.id, approval.id,
    'staff.package.publish', 'applied', jsonb_build_object('published', false),
    jsonb_build_object('published', true, 'policy_reference', approval.policy_reference, 'approved_by', approval.approved_by));
  RETURN true;
END
$$;

-- Call in the transaction that will perform the authorized database operation.
-- The environment lock protects the decision through commit. Request input supplies
-- only identifiers. Resource scope, ownership, assignment and conflicts come from stored facts.
CREATE FUNCTION ibeseech.authorization_check(
  env text, context_id uuid, requested_capability text, resource_id uuid,
  target_account_id uuid, effect_until timestamptz
) RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  actor ibeseech.authorization_staff;
  resource ibeseech.authorization_resources;
  capability ibeseech.authorization_capabilities;
  authority uuid;
  effect_start timestamptz;
  allowed boolean := false;
BEGIN
  PERFORM ibeseech.authorization_lock(env);
  -- Clear stale context even if a service checks more than one principal per transaction.
  PERFORM set_config('ibeseech.authorization_actor', '', true);
  PERFORM set_config('ibeseech.authorization_environment', '', true);
  actor := ibeseech.authorization_actor(env, context_id);
  SELECT r.* INTO resource FROM ibeseech.authorization_resources r WHERE r.environment = env AND r.id = resource_id;
  SELECT c.* INTO capability FROM ibeseech.authorization_capabilities c
    WHERE c.id = requested_capability AND c.enabled AND c.id NOT LIKE 'staff.%';
  IF actor.id IS NOT NULL AND capability.id IS NOT NULL AND resource.id IS NOT NULL
    AND target_account_id IS NOT DISTINCT FROM resource.owner_account_id
    AND (resource.assigned_staff_id IS NULL OR resource.assigned_staff_id = actor.id)
    AND NOT EXISTS (SELECT 1 FROM ibeseech.authorization_conflicts f
      WHERE f.environment = env AND f.resource_id = resource.id AND f.staff_id = actor.id)
    AND (NOT capability.recent_auth OR ibeseech.authorization_recent(env, context_id))
  THEN
    SELECT g.id INTO authority FROM ibeseech.authorization_effective_grants(
      env, actor.id, capability.id, resource.scope_kind, resource.scope_id
    ) g LIMIT 1;
    allowed := authority IS NOT NULL OR (
      capability.id = 'moderation.permanent-ban.issue' AND actor.primary_role = 'founder'
      AND actor.primary_role = ANY(capability.eligible_roles)
    );
    IF capability.id IN ('moderation.restriction.apply', 'moderation.suspension.apply') THEN
      effect_start := least(resource.enforcement_started_at, clock_timestamp());
      allowed := allowed AND resource.owner_account_id IS NOT NULL
        AND isfinite(effect_until) AND effect_until > clock_timestamp()
        AND CASE actor.primary_role
          WHEN 'founder' THEN true
          WHEN 'administrator' THEN effect_until <= effect_start + interval '2160 hours'
          WHEN 'moderator' THEN effect_until <= effect_start + interval '168 hours'
          ELSE false
        END;
    ELSIF capability.id IN ('moderation.permanent-ban.issue', 'appeal.case.review', 'screening.dispute.review') THEN
      allowed := allowed AND EXISTS (SELECT 1 FROM ibeseech.authorization_staff reviewer
        WHERE reviewer.environment = env AND reviewer.id = resource.independent_reviewer_id
          AND reviewer.id <> actor.id AND reviewer.active
          AND (reviewer.role_until IS NULL OR reviewer.role_until > clock_timestamp())
          AND NOT EXISTS (SELECT 1 FROM ibeseech.authorization_conflicts f
            WHERE f.environment = env AND f.resource_id = resource.id AND f.staff_id = reviewer.id))
        AND (capability.id <> 'moderation.permanent-ban.issue' OR actor.primary_role = 'founder')
        AND effect_until IS NULL;
    ELSIF capability.id IN ('moderation.notice.issue', 'moderation.content.remove') THEN
      allowed := allowed AND actor.primary_role IN ('administrator', 'moderator') AND effect_until IS NULL;
    ELSE
      allowed := allowed AND effect_until IS NULL;
    END IF;
  END IF;
  IF allowed IS NOT TRUE THEN
    PERFORM ibeseech.authorization_append_audit(env, actor.id, NULL, NULL, 'authorization.check', 'denied');
    RETURN false;
  END IF;
  PERFORM set_config('ibeseech.authorization_actor', actor.id::text, true);
  PERFORM set_config('ibeseech.authorization_environment', env, true);
  PERFORM ibeseech.authorization_append_audit(env, actor.id, resource.id, authority,
    capability.id, 'authorized');
  RETURN true;
END
$$;

-- No current runtime role can call these entry points. A separately reviewed staff
-- runtime receives EXECUTE on the specific operations it owns, with no table access.
DO $acl$
DECLARE routine record;
BEGIN
  FOR routine IN SELECT p.oid::regprocedure AS signature
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'ibeseech' AND starts_with(p.proname, 'authorization_')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, ibeseech_runtime', routine.signature);
  END LOOP;
END
$acl$;

-- Register the approved governance primitives and retain later catalog IDs as inert reference data.
INSERT INTO ibeseech.authorization_capabilities
  (id, enabled, eligible_roles, recent_auth, delegable, package_allowed)
VALUES
  ('overview.view', false, ARRAY['founder','administrator','moderator','reviewer'], false, true, true),
  ('member.view', false, ARRAY['founder','administrator','moderator','reviewer'], true, true, true),
  ('staff.role.assign', true, ARRAY['founder','administrator'], true, false, false),
  ('staff.admin.appoint', true, ARRAY['founder'], true, false, false),
  ('staff.grant.manage', true, ARRAY['founder','administrator'], true, true, false),
  ('staff.package.draft', true, ARRAY['founder','administrator'], true, false, false),
  ('staff.package.publish', true, ARRAY['founder'], true, false, false),
  ('staff.effective.view', false, ARRAY['founder','administrator','moderator','reviewer'], true, true, false),
  ('auth.policy.draft', false, ARRAY['founder','administrator','moderator','reviewer'], true, true, true),
  ('auth.policy.publish', false, ARRAY['founder'], true, false, false),
  ('location.policy.draft', false, ARRAY['founder','administrator','moderator','reviewer'], true, true, true),
  ('moderation.case.review', false, ARRAY['founder','administrator','moderator','reviewer'], true, true, true),
  ('moderation.notice.issue', false, ARRAY['administrator','moderator'], true, true, false),
  ('moderation.content.remove', false, ARRAY['administrator','moderator'], true, true, false),
  ('content.case.review', false, ARRAY['founder','administrator','moderator','reviewer'], true, true, true),
  ('moderation.restriction.apply', false, ARRAY['founder','administrator','moderator'], true, true, false),
  ('moderation.suspension.apply', false, ARRAY['founder','administrator','moderator'], true, true, false),
  ('moderation.permanent-ban.issue', false, ARRAY['founder'], true, false, false),
  ('verification.photo.review', false, ARRAY['founder','administrator','moderator','reviewer'], true, true, true),
  ('verification.identity.review', false, ARRAY['founder','administrator','moderator','reviewer'], true, true, true),
  ('verification.age.review', false, ARRAY['founder','administrator','moderator','reviewer'], true, true, true),
  ('screening.result.review', false, ARRAY['founder','administrator','moderator','reviewer'], true, true, true),
  ('screening.evidence.request', false, ARRAY['founder','administrator','moderator','reviewer'], true, true, true),
  ('screening.match.dismiss', false, ARRAY['founder','administrator','moderator','reviewer'], true, true, true),
  ('screening.enforcement.recommend', false, ARRAY['founder','administrator','moderator','reviewer'], true, true, true),
  ('screening.dispute.review', false, ARRAY['founder','administrator','moderator','reviewer'], true, true, true),
  ('appeal.case.review', false, ARRAY['founder','administrator','moderator','reviewer'], true, true, true),
  ('events.operations.monitor', false, ARRAY['founder','administrator','moderator','reviewer'], false, true, true),
  ('events.operations.manage', false, ARRAY['founder','administrator','moderator','reviewer'], true, true, true),
  ('events.session.cancel', false, ARRAY['founder','administrator','moderator','reviewer'], true, true, true),
  ('membership.entitlement.view', false, ARRAY['founder','administrator','moderator','reviewer'], true, true, true),
  ('finance.refund.authorize', false, ARRAY['founder','administrator','moderator','reviewer'], true, true, true),
  ('finance.records.export', false, ARRAY['founder','administrator','moderator','reviewer'], true, true, true),
  ('market.config.draft', false, ARRAY['founder','administrator','moderator','reviewer'], true, true, true),
  ('market.activation.publish', false, ARRAY['founder'], true, false, false),
  ('localization.content.manage', false, ARRAY['founder','administrator','moderator','reviewer'], true, true, true),
  ('localization.language.activate', false, ARRAY['founder'], true, false, false),
  ('rules.config.draft', false, ARRAY['founder','administrator','moderator','reviewer'], true, true, true),
  ('rules.policy.publish', false, ARRAY['founder'], true, false, false),
  ('features.rollout.manage', false, ARRAY['founder','administrator','moderator','reviewer'], true, true, true),
  ('matching.policy.draft', false, ARRAY['founder','administrator','moderator','reviewer'], true, true, true),
  ('notifications.template.manage', false, ARRAY['founder','administrator','moderator','reviewer'], true, true, true),
  ('support.case.manage', false, ARRAY['founder','administrator','moderator','reviewer'], true, true, true),
  ('analytics.aggregate.view', false, ARRAY['founder','administrator','moderator','reviewer'], false, true, true),
  ('legal.policy.review', false, ARRAY['founder','administrator','moderator','reviewer'], true, true, true),
  ('audit.records.view', false, ARRAY['founder','administrator','moderator','reviewer'], true, true, true),
  ('health.status.view', false, ARRAY['founder','administrator','moderator','reviewer'], false, true, true),
  ('security.session.revoke', false, ARRAY['founder','administrator'], true, true, true),
  ('security.emergency.invoke', false, ARRAY['founder','administrator','moderator','reviewer'], true, false, false),
  ('privacy.request.process', false, ARRAY['founder','administrator','moderator','reviewer'], true, true, true);

-- The fifteen names are approved. No package-to-capability mappings or staff grants are seeded.
INSERT INTO ibeseech.authorization_packages (environment, package_key, scope_kind)
SELECT env, package_key, 'global'
FROM unnest(ARRAY['local', 'development', 'staging', 'production']) AS environments(env)
CROSS JOIN unnest(ARRAY['support-agent', 'event-manager', 'finance-manager', 'auditor', 'photo-reviewer', 'identity-reviewer', 'age-reviewer', 'appeals-reviewer', 'safety-reviewer', 'content-reviewer', 'analytics-access', 'notification-manager', 'localization-manager', 'legal-manager', 'safety-screening-reviewer']) AS packages(package_key);

COMMIT;
