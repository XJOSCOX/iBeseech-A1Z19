BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'Staff administration requires the dedicated migration owner' USING ERRCODE = '42501';
  END IF;
END
$owner$;

ALTER TABLE ibeseech.staff_invitations ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE;
ALTER TABLE ibeseech.authorization_packages ADD COLUMN disabled_at timestamptz;
ALTER TABLE ibeseech.authorization_publication_approvals ADD COLUMN reviewer_authority_version integer;
ALTER TABLE ibeseech.authorization_publication_approvals ADD COLUMN cancelled_at timestamptz;
UPDATE ibeseech.authorization_capabilities SET enabled = true
  WHERE id IN ('staff.effective.view','audit.records.view','security.session.revoke');
INSERT INTO ibeseech.authorization_capabilities (id,enabled,eligible_roles,recent_auth,delegable,package_allowed)
VALUES ('staff.package.approve',true,ARRAY['founder','administrator'],true,false,false);

-- The existing engine remains the authority for eligibility, scope, activation,
-- provenance, parent delegation, expiry, and revocation.
CREATE FUNCTION ibeseech.admin_has(
  actor ibeseech.authorization_staff, capability text, scope_kind text, scope_id uuid
) RETURNS boolean LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
  SELECT actor.id IS NOT NULL AND (actor.primary_role = 'founder' OR EXISTS (
    SELECT 1 FROM ibeseech.authorization_effective_grants(
      actor.environment, actor.id, capability, scope_kind, scope_id
    )
  ))
$$;

CREATE FUNCTION ibeseech.admin_staff_scope(
  actor ibeseech.authorization_staff, target ibeseech.authorization_staff
) RETURNS boolean LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
  SELECT target.id IS NOT NULL AND target.environment = actor.environment AND (
    target.id = actor.id OR EXISTS (
      SELECT 1 FROM unnest(ARRAY['staff.effective.view','staff.role.assign','staff.grant.manage','security.session.revoke']) AS ids(capability)
      WHERE ibeseech.admin_has(actor, ids.capability,
        CASE WHEN target.department_id IS NULL THEN 'global' ELSE 'department' END, target.department_id)
    )
  )
$$;

CREATE FUNCTION ibeseech.admin_role_lease(actor ibeseech.authorization_staff, department uuid)
RETURNS timestamptz LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
  SELECT least(actor.role_until,g.expires_at)
  FROM ibeseech.authorization_effective_grants(actor.environment,actor.id,'staff.role.assign',
    CASE WHEN department IS NULL THEN 'global' ELSE 'department' END,department) g
  WHERE g.capability_id='staff.role.assign' AND g.parent_grant_id IS NULL
  ORDER BY least(actor.role_until,g.expires_at) DESC NULLS FIRST LIMIT 1
$$;

CREATE FUNCTION ibeseech.admin_staff_projection(
  actor ibeseech.authorization_staff, subject ibeseech.authorization_staff, recent boolean
) RETURNS jsonb LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
  SELECT jsonb_build_object(
    'id', subject.id, 'role', subject.primary_role, 'department', subject.department_id,
    'status', CASE WHEN subject.role_until <= clock_timestamp() THEN 'expired'
      WHEN subject.active THEN 'active' WHEN credential.enrolled_at IS NULL AND credential.disabled_at IS NULL THEN 'pending'
      ELSE 'disabled' END,
    'roleUntil', subject.role_until, 'enrolledAt', credential.enrolled_at,
    'canRole', recent AND actor.id <> subject.id AND subject.primary_role <> 'founder'
      AND credential.enrolled_at IS NOT NULL AND ibeseech.authorization_governance(actor,
        CASE WHEN subject.primary_role = 'administrator' THEN 'staff.admin.appoint' ELSE 'staff.role.assign' END,
        CASE WHEN subject.department_id IS NULL THEN 'global' ELSE 'department' END, subject.department_id),
    'canGrant', recent AND actor.id <> subject.id AND subject.primary_role <> 'founder'
      AND subject.active AND ibeseech.authorization_governance(actor, 'staff.grant.manage',
        CASE WHEN subject.department_id IS NULL THEN 'global' ELSE 'department' END, subject.department_id),
    'canRevokeSessions', recent AND actor.id <> subject.id AND subject.primary_role <> 'founder'
      AND (actor.primary_role = 'founder' OR (
        actor.primary_role = 'administrator' AND subject.primary_role IN ('moderator','reviewer')
        AND ibeseech.admin_has(actor, 'security.session.revoke',
          CASE WHEN subject.department_id IS NULL THEN 'global' ELSE 'department' END, subject.department_id)))
  )
  FROM (SELECT 1) singleton LEFT JOIN ibeseech.staff_credentials credential ON credential.staff_id = subject.id
$$;

CREATE FUNCTION ibeseech.admin_grant_projection(grant_row ibeseech.authorization_grants)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT jsonb_build_object(
    'id', grant_row.id, 'staff', grant_row.staff_id, 'capability', grant_row.capability_id,
    'version', grant_row.package_version_id, 'scope', grant_row.scope_kind, 'scopeId', grant_row.scope_id,
    'grantedBy', grant_row.granted_by, 'parent', grant_row.parent_grant_id, 'management', grant_row.management_grant_id,
    'mayDelegate', grant_row.may_delegate, 'startsAt', grant_row.starts_at, 'expiresAt', grant_row.expires_at,
    'revokedAt', grant_row.revoked_at
  )
$$;

CREATE FUNCTION ibeseech.admin_audit_projection(event ibeseech.authorization_audit)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT jsonb_build_object(
    'id', event.id::text, 'actor', event.actor_id, 'target', event.object_id,
    'action', event.operation, 'outcome', event.outcome, 'at', event.recorded_at,
    'before', event.before_state, 'after', event.after_state, 'authority', event.authority_id
  )
$$;

CREATE FUNCTION ibeseech.admin_can_audit(actor ibeseech.authorization_staff, event ibeseech.authorization_audit)
RETURNS boolean LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
  SELECT event.environment = actor.environment AND (
    ibeseech.admin_has(actor, 'audit.records.view', 'global', NULL) OR EXISTS (
      SELECT 1 FROM ibeseech.authorization_staff subject JOIN ibeseech.authorization_staff author
        ON author.id = event.actor_id AND author.environment = event.environment
          AND author.department_id = subject.department_id
      WHERE subject.id = event.object_id AND subject.environment = event.environment AND subject.department_id IS NOT NULL
        AND ibeseech.admin_has(actor, 'audit.records.view', 'department', subject.department_id)
    )
  )
$$;

CREATE FUNCTION ibeseech.admin_package_projection(
  actor ibeseech.authorization_staff, package_row ibeseech.authorization_packages, recent boolean
) RETURNS jsonb LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
  SELECT jsonb_build_object(
    'id', package_row.id, 'key', package_row.package_key, 'scope', package_row.scope_kind,
    'scopeId', package_row.scope_id, 'archived', package_row.archived_at IS NOT NULL,
    'disabled', package_row.disabled_at IS NOT NULL,
    'predefined', package_row.package_key = ANY(ARRAY[
      'support-agent','event-manager','finance-manager','auditor','photo-reviewer','identity-reviewer',
      'age-reviewer','appeals-reviewer','safety-reviewer','content-reviewer','analytics-access',
      'notification-manager','localization-manager','legal-manager','safety-screening-reviewer']),
    'mapping', CASE WHEN package_row.package_key = 'auditor' THEN jsonb_build_array('audit.records.view') ELSE '[]'::jsonb END,
    'canEdit', recent AND package_row.archived_at IS NULL
      AND (starts_with(package_row.package_key,'custom-') OR (package_row.package_key='auditor' AND actor.primary_role='founder'))
      AND ibeseech.authorization_governance(actor,'staff.package.draft',package_row.scope_kind,package_row.scope_id),
    'hasCurrentVersion', EXISTS (SELECT 1 FROM ibeseech.authorization_package_versions v
      WHERE v.environment=package_row.environment AND v.package_id=package_row.id
        AND v.published_at IS NOT NULL AND v.retired_at IS NULL),
    'canApprove', recent AND package_row.archived_at IS NULL
      AND ibeseech.admin_has(actor,'staff.package.approve',package_row.scope_kind,package_row.scope_id),
    'canPublish', recent AND package_row.archived_at IS NULL AND actor.primary_role = 'founder'
  )
$$;

CREATE FUNCTION ibeseech.staff_admin_api(env text, session_digest text, operation text, input jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  session_row ibeseech.staff_sessions;
  actor ibeseech.authorization_staff;
  target ibeseech.authorization_staff;
  grant_row ibeseech.authorization_grants;
  invitation ibeseech.staff_invitations;
  package_row ibeseech.authorization_packages;
  version_row ibeseech.authorization_package_versions;
  approval ibeseech.authorization_publication_approvals;
  recent boolean;
  requested uuid := (input->>'id')::uuid;
  scope_kind text := coalesce(input->>'scope','global');
  scope_id uuid := (input->>'scopeId')::uuid;
  dept_kind text;
  filter_status text := left(coalesce(input->>'status',''),40);
  search_term text := lower(left(coalesce(input->>'query',''),120));
  email_digest text := input->>'emailDigest';
  offset_rows integer := greatest(0,least(coalesce((input->>'offset')::integer,0),1000000));
  page_len constant integer := 20;
  rows_json jsonb;
  output jsonb;
  capabilities text[];
  new_key text;
  changed_id uuid;
  audit_hash text;
  audit_position text;
BEGIN
  PERFORM ibeseech.authorization_lock(env);
  session_row := ibeseech.staff_live_session(env,session_digest);
  actor := ibeseech.authorization_actor(env,session_row.context_id);
  IF actor.id IS NULL THEN RETURN '{"ok":false}'; END IF;
  recent := ibeseech.authorization_recent(env,session_row.context_id);

  IF operation = 'staff.list' AND recent THEN
    SELECT jsonb_agg(result.item ORDER BY result.id) INTO rows_json FROM (
      SELECT s.id, computed.item FROM ibeseech.authorization_staff s
      LEFT JOIN ibeseech.staff_credentials c ON c.staff_id=s.id
      CROSS JOIN LATERAL (SELECT ibeseech.admin_staff_projection(actor,s,recent) AS item) computed
      WHERE s.environment=env AND ibeseech.admin_staff_scope(actor,s)
        AND (filter_status='' OR computed.item->>'status'=filter_status)
        AND (search_term='' OR starts_with(s.id::text,search_term) OR starts_with(s.primary_role,search_term)
          OR email_digest=c.email_key)
      ORDER BY s.id OFFSET offset_rows LIMIT page_len+1
    ) result;
    RETURN jsonb_build_object('ok',true,'rows',coalesce(rows_json,'[]'::jsonb));
  ELSIF operation IN ('staff.detail','staff.role','staff.enable','staff.disable','staff.sessions','grant.issue') AND recent THEN
    SELECT s.* INTO target FROM ibeseech.authorization_staff s WHERE s.environment=env AND s.id=requested;
    IF NOT ibeseech.admin_staff_scope(actor,target) THEN RETURN '{"ok":false}'; END IF;
    dept_kind := CASE WHEN target.department_id IS NULL THEN 'global' ELSE 'department' END;
    IF operation='staff.detail' THEN
      SELECT jsonb_agg(items.item) INTO rows_json FROM (
        SELECT ibeseech.admin_grant_projection(g) || jsonb_build_object('canRevoke', actor.id<>g.staff_id
          AND g.revoked_at IS NULL AND (actor.primary_role='founder' OR (
            actor.primary_role='administrator' AND g.granted_by=actor.id
            AND ibeseech.authorization_governance(actor,'staff.grant.manage',g.scope_kind,g.scope_id)))) AS item
        FROM ibeseech.authorization_grants g WHERE g.environment=env AND g.staff_id=target.id
        ORDER BY g.starts_at DESC,g.id OFFSET offset_rows LIMIT page_len+1
      ) items;
      SELECT jsonb_agg(items.item) INTO output FROM (
        SELECT DISTINCT jsonb_build_object(
          'capability', c.id,'grant',proven.id,'scope',proven.scope_kind,'scopeId',proven.scope_id,
          'source',CASE WHEN proven.package_version_id IS NULL THEN 'direct' ELSE 'package' END,
          'version',proven.package_version_id,'expiresAt',proven.expires_at
        ) AS item
        FROM ibeseech.authorization_grants candidate CROSS JOIN ibeseech.authorization_capabilities c
        CROSS JOIN LATERAL ibeseech.authorization_effective_grants(env,target.id,c.id,candidate.scope_kind,candidate.scope_id) proven
        WHERE candidate.environment=env AND candidate.staff_id=target.id AND c.enabled
        ORDER BY item LIMIT 200
      ) items;
      RETURN jsonb_build_object('ok',true,'staff',ibeseech.admin_staff_projection(actor,target,recent),
        'grants',coalesce(rows_json,'[]'::jsonb),'effective',coalesce(output,'[]'::jsonb),
        'history',coalesce((SELECT jsonb_agg(items.item) FROM (
           SELECT ibeseech.admin_audit_projection(a) item FROM ibeseech.authorization_audit a
           WHERE a.environment=env AND a.object_id=target.id
             AND (starts_with(a.operation,'staff.') OR a.operation='security.session.revoke')
           ORDER BY a.id DESC LIMIT 20) items),'[]'::jsonb));
    END IF;
    IF target.id=actor.id OR target.primary_role='founder' THEN RETURN '{"ok":false}'; END IF;
    IF operation='grant.issue' AND ibeseech.authorization_governance(actor,'staff.grant.manage',dept_kind,target.department_id) THEN
      changed_id := ibeseech.authorization_issue_grant(env,session_row.context_id,target.id,
        nullif(input->>'capability',''),(input->>'version')::uuid,scope_kind,scope_id,
        (input->>'expiresAt')::timestamptz,coalesce((input->>'mayDelegate')::boolean,false));
      RETURN jsonb_build_object('ok',changed_id IS NOT NULL);
    ELSIF operation='staff.sessions'
      AND (actor.primary_role='founder' OR (actor.primary_role='administrator'
        AND target.primary_role IN ('moderator','reviewer')
        AND ibeseech.admin_has(actor,'security.session.revoke',dept_kind,target.department_id)))
    THEN
      UPDATE ibeseech.authorization_staff SET authority_version=authority_version+1 WHERE id=target.id;
      UPDATE ibeseech.authorization_contexts SET revoked_at=clock_timestamp()
        WHERE environment=env AND staff_id=target.id AND revoked_at IS NULL;
      PERFORM ibeseech.authorization_append_audit(env,actor.id,target.id,session_row.context_id,'security.session.revoke','applied');
      RETURN '{"ok":true}';
    ELSIF operation IN ('staff.role','staff.enable','staff.disable')
      AND (operation <> 'staff.role' OR target.active) AND EXISTS (
      SELECT 1 FROM ibeseech.staff_credentials c WHERE c.staff_id=target.id AND c.enrolled_at IS NOT NULL
    ) AND ibeseech.authorization_assign_role(env,session_row.context_id,target.id,
      CASE WHEN operation='staff.role' THEN input->>'role' ELSE target.primary_role END,
      operation <> 'staff.disable', (input->>'expiresAt')::timestamptz)
    THEN
      IF operation IN ('staff.enable','staff.disable') THEN
        UPDATE ibeseech.staff_credentials SET disabled_at=CASE WHEN operation='staff.disable' THEN clock_timestamp() ELSE NULL END
          WHERE staff_id=target.id;
      END IF;
      UPDATE ibeseech.authorization_contexts SET revoked_at=clock_timestamp()
        WHERE environment=env AND staff_id=target.id AND revoked_at IS NULL;
      RETURN '{"ok":true}';
    END IF;
  ELSIF operation IN ('invitation.list','invitation.revoke') AND recent THEN
    IF operation='invitation.list' THEN
      SELECT jsonb_agg(items.item) INTO rows_json FROM (
        SELECT jsonb_build_object('id',i.id,'role',i.initial_role,'expires',i.expires_at,'issuer',i.issuer_id,
          'department',i.department_id,'status',CASE WHEN i.used_at IS NOT NULL THEN 'accepted'
           WHEN i.revoked_at IS NOT NULL THEN 'revoked' WHEN i.expires_at<=clock_timestamp() THEN 'expired' ELSE 'pending' END,
          'canRevoke', i.used_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>clock_timestamp()
           AND i.initial_role <> 'founder') item
        FROM ibeseech.staff_invitations i WHERE i.environment=env AND (actor.primary_role='founder' OR
          (i.issuer_id=actor.id AND ibeseech.authorization_governance(actor,'staff.role.assign',
            CASE WHEN i.department_id IS NULL THEN 'global' ELSE 'department' END,i.department_id)))
        ORDER BY i.expires_at DESC,i.id OFFSET offset_rows LIMIT page_len+1
      ) items;
      RETURN jsonb_build_object('ok',true,'rows',coalesce(rows_json,'[]'::jsonb),
        'canInvite',actor.primary_role='founder' OR EXISTS (
          SELECT 1 FROM ibeseech.authorization_grants g WHERE g.environment=env AND g.staff_id=actor.id
            AND g.capability_id='staff.role.assign'
            AND ibeseech.authorization_governance(actor,'staff.role.assign',g.scope_kind,g.scope_id)));
    END IF;
    SELECT i.* INTO invitation FROM ibeseech.staff_invitations i WHERE i.environment=env AND i.id=requested
      AND i.used_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>clock_timestamp() AND i.initial_role <> 'founder';
    IF invitation.id IS NOT NULL AND (actor.primary_role='founder' OR
      (invitation.issuer_id=actor.id AND ibeseech.authorization_governance(actor,'staff.role.assign',
        CASE WHEN invitation.department_id IS NULL THEN 'global' ELSE 'department' END,invitation.department_id)))
    THEN
      UPDATE ibeseech.staff_invitations SET revoked_at=clock_timestamp() WHERE id=invitation.id;
      PERFORM ibeseech.authorization_append_audit(env,actor.id,invitation.id,session_row.context_id,'staff.invite.revoke','applied');
      RETURN '{"ok":true}';
    END IF;
  ELSIF operation='grant.revoke' AND recent THEN
    SELECT s.* INTO target FROM ibeseech.authorization_grants g JOIN ibeseech.authorization_staff s ON s.id=g.staff_id
      WHERE g.environment=env AND g.id=requested;
    IF ibeseech.admin_staff_scope(actor,target) THEN
      RETURN jsonb_build_object('ok',ibeseech.authorization_revoke_grant(env,session_row.context_id,requested));
    END IF;
  ELSIF operation='catalog' AND recent THEN
    SELECT jsonb_agg(jsonb_build_object('id',c.id,'enabled',c.enabled,'roles',c.eligible_roles,
      'packageAllowed',c.package_allowed,'delegable',c.delegable,'recent',c.recent_auth) ORDER BY c.id) INTO rows_json
      FROM ibeseech.authorization_capabilities c;
    RETURN jsonb_build_object('ok',true,'rows',rows_json);
  ELSIF operation='packages.list' AND recent THEN
    SELECT jsonb_agg(items.item) INTO rows_json FROM (
      SELECT ibeseech.admin_package_projection(actor,p,recent) item FROM ibeseech.authorization_packages p
      WHERE p.environment=env AND (p.scope_kind='global' OR ibeseech.admin_has(actor,'staff.effective.view',p.scope_kind,p.scope_id)
        OR ibeseech.authorization_governance(actor,'staff.package.draft',p.scope_kind,p.scope_id))
        AND (search_term='' OR position(search_term IN p.package_key)>0)
      ORDER BY p.package_key OFFSET offset_rows LIMIT page_len+1
    ) items;
    RETURN jsonb_build_object('ok',true,'rows',coalesce(rows_json,'[]'::jsonb),
      'canCreate',actor.primary_role='founder' OR EXISTS (SELECT 1 FROM ibeseech.authorization_grants g
        WHERE g.environment=env AND g.staff_id=actor.id AND g.capability_id='staff.package.draft'
          AND ibeseech.authorization_governance(actor,'staff.package.draft',g.scope_kind,g.scope_id)));
  ELSIF (operation LIKE 'package.%') AND recent THEN
    SELECT p.* INTO package_row FROM ibeseech.authorization_packages p WHERE p.environment=env AND p.id=requested;
    IF operation='package.draft' AND requested IS NULL THEN
      new_key := input->>'key';
      IF new_key !~ '^custom-[a-z0-9-]{1,56}$'
        OR EXISTS (SELECT 1 FROM ibeseech.authorization_packages p WHERE p.environment=env AND p.package_key=new_key) THEN
        RETURN '{"ok":false}';
      END IF;
      SELECT ARRAY(SELECT jsonb_array_elements_text(input->'capabilities')) INTO capabilities;
      changed_id := ibeseech.authorization_draft_package(env,session_row.context_id,new_key,scope_kind,scope_id,capabilities);
      RETURN jsonb_build_object('ok',changed_id IS NOT NULL);
    END IF;
    IF package_row.id IS NULL OR NOT (package_row.scope_kind='global'
      OR ibeseech.admin_has(actor,'staff.effective.view',package_row.scope_kind,package_row.scope_id)
      OR ibeseech.authorization_governance(actor,'staff.package.draft',package_row.scope_kind,package_row.scope_id)
      OR ibeseech.admin_has(actor,'staff.package.approve',package_row.scope_kind,package_row.scope_id)) THEN
      RETURN '{"ok":false}';
    END IF;
    IF operation='package.detail' THEN
      SELECT jsonb_agg(items.item) INTO rows_json FROM (
        SELECT jsonb_build_object('id',v.id,'version',v.version,'capabilities',v.capability_ids,
           'draftedBy',v.drafted_by,'publishedAt',v.published_at,'retiredAt',v.retired_at,
           'approval',a.id,'approvedBy',a.approved_by,'previewOnly',true) item
        FROM ibeseech.authorization_package_versions v LEFT JOIN ibeseech.authorization_publication_approvals a
          ON a.environment=env AND a.package_version_id=v.id AND a.expires_at>clock_timestamp() AND a.cancelled_at IS NULL
        WHERE v.package_id=package_row.id AND v.environment=env ORDER BY v.version DESC LIMIT 40
      ) items;
      SELECT jsonb_agg(items.item) INTO output FROM (
        SELECT ibeseech.admin_grant_projection(g) item FROM ibeseech.authorization_grants g
        JOIN ibeseech.authorization_package_versions v ON v.id=g.package_version_id
        JOIN ibeseech.authorization_staff s ON s.id=g.staff_id
        WHERE g.environment=env AND v.package_id=package_row.id AND ibeseech.admin_staff_scope(actor,s)
        ORDER BY g.starts_at DESC,g.id OFFSET offset_rows LIMIT page_len+1
      ) items;
      RETURN jsonb_build_object('ok',true,'package',ibeseech.admin_package_projection(actor,package_row,recent),
        'versions',coalesce(rows_json,'[]'::jsonb),'assignments',coalesce(output,'[]'::jsonb),
        'pinnedStaff',(SELECT count(DISTINCT g.staff_id) FROM ibeseech.authorization_grants g
          JOIN ibeseech.authorization_package_versions v ON v.id=g.package_version_id
          JOIN ibeseech.authorization_staff s ON s.id=g.staff_id
          WHERE g.environment=env AND v.package_id=package_row.id AND v.retired_at IS NULL AND g.revoked_at IS NULL
           AND (g.expires_at IS NULL OR g.expires_at>clock_timestamp()) AND ibeseech.admin_staff_scope(actor,s)));
    END IF;
    IF operation='package.draft' THEN
      SELECT ARRAY(SELECT jsonb_array_elements_text(input->'capabilities')) INTO capabilities;
      IF (starts_with(package_row.package_key,'custom-') OR
        (package_row.package_key='auditor' AND actor.primary_role='founder' AND capabilities=ARRAY['audit.records.view'])) THEN
        changed_id := ibeseech.authorization_draft_package(env,session_row.context_id,package_row.package_key,
          package_row.scope_kind,package_row.scope_id,capabilities);
        RETURN jsonb_build_object('ok',changed_id IS NOT NULL);
      END IF;
    ELSIF operation='package.duplicate' THEN
      new_key := input->>'key';
      SELECT v.capability_ids INTO capabilities FROM ibeseech.authorization_package_versions v
        WHERE v.environment=env AND v.package_id=package_row.id AND v.id=(input->>'version')::uuid;
      IF new_key ~ '^custom-[a-z0-9-]{1,56}$' AND capabilities IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM ibeseech.authorization_packages p WHERE p.environment=env AND p.package_key=new_key)
      THEN
        changed_id := ibeseech.authorization_draft_package(env,session_row.context_id,new_key,
          package_row.scope_kind,package_row.scope_id,capabilities);
        RETURN jsonb_build_object('ok',changed_id IS NOT NULL);
      END IF;
    ELSIF operation IN ('package.approve','package.publish') THEN
      SELECT v.* INTO version_row FROM ibeseech.authorization_package_versions v WHERE v.environment=env
        AND v.package_id=package_row.id AND v.id=(input->>'version')::uuid AND v.published_at IS NULL;
      IF version_row.id IS NULL OR package_row.archived_at IS NOT NULL OR EXISTS (
        SELECT 1 FROM unnest(version_row.capability_ids) AS candidate(id)
        LEFT JOIN ibeseech.authorization_capabilities c ON c.id=candidate.id
        WHERE c.enabled IS DISTINCT FROM true OR c.package_allowed IS DISTINCT FROM true
      ) THEN RETURN '{"ok":false}'; END IF;
      IF operation='package.approve' AND actor.id<>version_row.drafted_by
        AND ibeseech.admin_has(actor,'staff.package.approve',package_row.scope_kind,package_row.scope_id)
      THEN
        INSERT INTO ibeseech.authorization_publication_approvals
          (environment,package_version_id,approved_by,policy_reference,expires_at,reviewer_authority_version)
        VALUES (env,version_row.id,actor.id,version_row.id,clock_timestamp()+interval '24 hours',actor.authority_version)
        ON CONFLICT (environment,package_version_id) DO UPDATE SET approved_by=EXCLUDED.approved_by,
          expires_at=EXCLUDED.expires_at,reviewer_authority_version=EXCLUDED.reviewer_authority_version,cancelled_at=NULL
        RETURNING id INTO changed_id;
        PERFORM ibeseech.authorization_append_audit(env,actor.id,version_row.id,changed_id,'staff.package.approve','applied');
        RETURN '{"ok":true}';
      ELSIF operation='package.publish' AND actor.primary_role='founder' THEN
        SELECT a.* INTO approval FROM ibeseech.authorization_publication_approvals a
          JOIN ibeseech.authorization_staff reviewer ON reviewer.id=a.approved_by AND reviewer.environment=env
            AND reviewer.authority_version=a.reviewer_authority_version AND reviewer.active
            AND (reviewer.role_until IS NULL OR reviewer.role_until > clock_timestamp())
          WHERE a.environment=env AND a.package_version_id=version_row.id AND a.cancelled_at IS NULL
            AND a.approved_by<>version_row.drafted_by
            AND a.expires_at>clock_timestamp()
            AND ibeseech.admin_has(reviewer,'staff.package.approve',package_row.scope_kind,package_row.scope_id);
        IF approval.id IS NOT NULL AND ibeseech.authorization_publish_package(env,session_row.context_id,approval.id) THEN
          UPDATE ibeseech.authorization_packages SET disabled_at=NULL WHERE id=package_row.id;
          RETURN '{"ok":true}';
        END IF;
      END IF;
    ELSIF operation IN ('package.disable','package.archive') AND package_row.archived_at IS NULL
      AND (starts_with(package_row.package_key,'custom-') OR (package_row.package_key='auditor' AND actor.primary_role='founder'))
      AND (operation <> 'package.archive' OR starts_with(package_row.package_key,'custom-'))
      AND ibeseech.authorization_governance(actor,'staff.package.draft',package_row.scope_kind,package_row.scope_id)
    THEN
      UPDATE ibeseech.authorization_packages SET disabled_at=clock_timestamp(),
        archived_at=CASE WHEN operation='package.archive' THEN clock_timestamp() END WHERE id=package_row.id;
      UPDATE ibeseech.authorization_package_versions SET retired_at=clock_timestamp()
        WHERE environment=env AND package_id=package_row.id AND published_at IS NOT NULL AND retired_at IS NULL;
      UPDATE ibeseech.authorization_publication_approvals a SET cancelled_at=clock_timestamp()
        FROM ibeseech.authorization_package_versions v WHERE a.package_version_id=v.id AND v.environment=env AND v.package_id=package_row.id;
      PERFORM ibeseech.authorization_append_audit(env,actor.id,package_row.id,session_row.context_id,
        'staff.' || operation,'applied',jsonb_build_object('disabled',package_row.disabled_at IS NOT NULL),
        jsonb_build_object('disabled',true,'archived',operation='package.archive'));
      RETURN '{"ok":true}';
    END IF;
  ELSIF operation='audit.list' AND recent THEN
    IF NOT (ibeseech.admin_has(actor,'audit.records.view','global',NULL) OR EXISTS (
      SELECT 1 FROM ibeseech.authorization_grants g WHERE g.environment=env AND g.staff_id=actor.id
        AND g.scope_kind='department' AND ibeseech.admin_has(actor,'audit.records.view',g.scope_kind,g.scope_id)
    )) THEN RETURN '{"ok":false}'; END IF;
    SELECT jsonb_agg(items.item) INTO rows_json FROM (
      SELECT ibeseech.admin_audit_projection(a) item FROM ibeseech.authorization_audit a
      WHERE a.environment=env AND ibeseech.admin_can_audit(actor,a)
        AND (search_term='' OR starts_with(a.operation,search_term)
          OR starts_with(a.actor_id::text,search_term) OR starts_with(a.object_id::text,search_term))
        AND (filter_status='' OR a.outcome=filter_status)
      ORDER BY a.id DESC OFFSET offset_rows LIMIT page_len+1
    ) items;
    RETURN jsonb_build_object('ok',true,'rows',coalesce(rows_json,'[]'::jsonb),
      'canVerify',ibeseech.admin_has(actor,'audit.records.view','global',NULL));
  ELSIF operation='audit.verify' AND recent AND ibeseech.admin_has(actor,'audit.records.view','global',NULL) THEN
    SELECT checkpoint.event_id::text, encode(checkpoint.event_hash,'hex') INTO audit_position,audit_hash
      FROM ibeseech.authorization_audit_checkpoint(env) checkpoint;
    RETURN jsonb_build_object('ok',true,'verified',ibeseech.authorization_verify_audit(env,
      nullif(input->>'checkpointId','')::bigint,decode(nullif(input->>'checkpointHash',''),'hex')),
      'checkpointId',audit_position,'checkpointHash',audit_hash);
  END IF;
  PERFORM ibeseech.authorization_append_audit(env,actor.id,NULL,session_row.context_id,'staff.admin','denied');
  RETURN '{"ok":false}';
END
$$;

-- Rebind the existing invitation path to T001 delegated role horizons.
CREATE OR REPLACE FUNCTION ibeseech.staff_api(env text, operation text, input jsonb)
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
      VALUES (next_digest,env,requested_email_key,new_role,actor.id,actor.authority_version,scope_id,least(now_at + interval '24 hours', CASE WHEN actor.primary_role='administrator' THEN ibeseech.admin_role_lease(actor,scope_id) END));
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
          actor, 'staff.role.assign',
          CASE WHEN invitation.department_id IS NULL THEN 'global' ELSE 'department' END, invitation.department_id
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
        INSERT INTO ibeseech.authorization_staff (environment,primary_role,department_id,role_until)
          VALUES (env,invitation.initial_role,invitation.department_id,
            CASE WHEN actor.primary_role='administrator' THEN ibeseech.admin_role_lease(actor,invitation.department_id) END)
          RETURNING id INTO principal;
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

REVOKE ALL ON FUNCTION ibeseech.admin_has(ibeseech.authorization_staff,text,text,uuid),
  ibeseech.admin_staff_scope(ibeseech.authorization_staff,ibeseech.authorization_staff),
  ibeseech.admin_role_lease(ibeseech.authorization_staff,uuid),
  ibeseech.admin_staff_projection(ibeseech.authorization_staff,ibeseech.authorization_staff,boolean),
  ibeseech.admin_grant_projection(ibeseech.authorization_grants), ibeseech.admin_audit_projection(ibeseech.authorization_audit),
  ibeseech.admin_can_audit(ibeseech.authorization_staff,ibeseech.authorization_audit),
  ibeseech.admin_package_projection(ibeseech.authorization_staff,ibeseech.authorization_packages,boolean),
  ibeseech.staff_admin_api(text,text,text,jsonb) FROM PUBLIC, ibeseech_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.staff_admin_api(text,text,text,jsonb) TO ibeseech_staff_runtime;
COMMIT;
