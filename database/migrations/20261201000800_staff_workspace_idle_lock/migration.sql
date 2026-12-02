BEGIN;

-- Separate ordinary workspace use from the existing fresh-MFA mutation checks.
CREATE OR REPLACE FUNCTION ibeseech.staff_admin_api(env text, session_digest text, operation text, input jsonb)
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

  IF operation = 'staff.list' THEN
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
  ELSIF (operation='staff.detail' OR (recent AND operation IN ('staff.role','staff.enable','staff.disable','staff.sessions','grant.issue'))) THEN
    SELECT s.* INTO target FROM ibeseech.authorization_staff s WHERE s.environment=env AND s.id=requested;
    IF NOT ibeseech.admin_staff_scope(actor,target) THEN RETURN '{"ok":false}'; END IF;
    dept_kind := CASE WHEN target.department_id IS NULL THEN 'global' ELSE 'department' END;
    IF operation='staff.detail' THEN
      SELECT jsonb_agg(items.item) INTO rows_json FROM (
        SELECT ibeseech.admin_grant_projection(g) || jsonb_build_object('canRevoke', recent AND actor.id<>g.staff_id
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
           SELECT CASE WHEN recent THEN ibeseech.admin_audit_projection(a)
             ELSE ibeseech.admin_audit_projection(a)-'before'-'after' END item FROM ibeseech.authorization_audit a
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
  ELSIF (operation='invitation.list' OR (recent AND operation='invitation.revoke')) THEN
    IF operation='invitation.list' THEN
      SELECT jsonb_agg(items.item) INTO rows_json FROM (
        SELECT jsonb_build_object('id',i.id,'role',i.initial_role,'expires',i.expires_at,'issuer',i.issuer_id,
          'department',i.department_id,'status',CASE WHEN i.used_at IS NOT NULL THEN 'accepted'
           WHEN i.revoked_at IS NOT NULL THEN 'revoked' WHEN i.expires_at<=clock_timestamp() THEN 'expired' ELSE 'pending' END,
          'canRevoke', recent AND i.used_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>clock_timestamp()
           AND i.initial_role <> 'founder') item
        FROM ibeseech.staff_invitations i WHERE i.environment=env AND (actor.primary_role='founder' OR
          (i.issuer_id=actor.id AND ibeseech.authorization_governance(actor,'staff.role.assign',
            CASE WHEN i.department_id IS NULL THEN 'global' ELSE 'department' END,i.department_id)))
        ORDER BY i.expires_at DESC,i.id OFFSET offset_rows LIMIT page_len+1
      ) items;
      RETURN jsonb_build_object('ok',true,'rows',coalesce(rows_json,'[]'::jsonb),
        'canInvite',recent AND (actor.primary_role='founder' OR EXISTS (
          SELECT 1 FROM ibeseech.authorization_grants g WHERE g.environment=env AND g.staff_id=actor.id
            AND g.capability_id='staff.role.assign'
            AND ibeseech.authorization_governance(actor,'staff.role.assign',g.scope_kind,g.scope_id))));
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
  ELSIF operation='catalog' THEN
    SELECT jsonb_agg(jsonb_build_object('id',c.id,'enabled',c.enabled,'roles',c.eligible_roles,
      'packageAllowed',c.package_allowed,'delegable',c.delegable,'recent',c.recent_auth) ORDER BY c.id) INTO rows_json
      FROM ibeseech.authorization_capabilities c;
    RETURN jsonb_build_object('ok',true,'rows',rows_json);
  ELSIF operation='packages.list' THEN
    SELECT jsonb_agg(items.item) INTO rows_json FROM (
      SELECT ibeseech.admin_package_projection(actor,p,recent) item FROM ibeseech.authorization_packages p
      WHERE p.environment=env AND (p.scope_kind='global' OR ibeseech.admin_has(actor,'staff.effective.view',p.scope_kind,p.scope_id)
        OR ibeseech.authorization_governance(actor,'staff.package.draft',p.scope_kind,p.scope_id))
        AND (search_term='' OR position(search_term IN p.package_key)>0)
      ORDER BY p.package_key OFFSET offset_rows LIMIT page_len+1
    ) items;
    RETURN jsonb_build_object('ok',true,'rows',coalesce(rows_json,'[]'::jsonb),
      'canCreate',recent AND (actor.primary_role='founder' OR EXISTS (SELECT 1 FROM ibeseech.authorization_grants g
        WHERE g.environment=env AND g.staff_id=actor.id AND g.capability_id='staff.package.draft'
          AND ibeseech.authorization_governance(actor,'staff.package.draft',g.scope_kind,g.scope_id))));
  ELSIF (operation='package.detail' OR (recent AND operation LIKE 'package.%')) THEN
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
  ELSIF operation='audit.list' THEN
    IF NOT (ibeseech.admin_has(actor,'audit.records.view','global',NULL) OR EXISTS (
      SELECT 1 FROM ibeseech.authorization_grants g WHERE g.environment=env AND g.staff_id=actor.id
        AND g.scope_kind='department' AND ibeseech.admin_has(actor,'audit.records.view',g.scope_kind,g.scope_id)
    )) THEN RETURN '{"ok":false}'; END IF;
    SELECT jsonb_agg(items.item) INTO rows_json FROM (
      SELECT CASE WHEN recent THEN ibeseech.admin_audit_projection(a)
        ELSE ibeseech.admin_audit_projection(a)-'before'-'after' END item FROM ibeseech.authorization_audit a
      WHERE a.environment=env AND ibeseech.admin_can_audit(actor,a)
        AND (search_term='' OR starts_with(a.operation,search_term)
          OR starts_with(a.actor_id::text,search_term) OR starts_with(a.object_id::text,search_term))
        AND (filter_status='' OR a.outcome=filter_status)
      ORDER BY a.id DESC OFFSET offset_rows LIMIT page_len+1
    ) items;
    RETURN jsonb_build_object('ok',true,'rows',coalesce(rows_json,'[]'::jsonb),
      'canVerify',ibeseech.admin_has(actor,'audit.records.view','global',NULL));
  ELSIF operation='audit.verify' AND ibeseech.admin_has(actor,'audit.records.view','global',NULL) THEN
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

CREATE OR REPLACE FUNCTION ibeseech.staff_member_admin_api(
  env text, session_digest text, operation text, input jsonb, env_maximum bigint, registration_available boolean
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  session_row ibeseech.staff_sessions;
  actor ibeseech.authorization_staff;
  reviewer ibeseech.authorization_staff;
  member ibeseech.accounts;
  policy ibeseech.admission_policy;
  proposal ibeseech.registration_policy_proposals;
  denied constant jsonb := '{"ok":false}';
  requested uuid := (input->>'id')::uuid;
  page_offset integer := greatest(0,least(coalesce((input->>'offset')::integer,0),1000000));
  search_term text := lower(left(coalesce(input->>'query',''),36));
  filter_status text := left(coalesce(input->>'status',''),40);
  rows_json jsonb;
  can_manage boolean;
  recent boolean;
  can_review boolean;
  admitted bigint;
  reserved bigint;
  policy_state jsonb;
  requested_maximum bigint;
  requested_enabled boolean;
BEGIN
  IF env IS NULL OR env NOT IN ('local','development') THEN RETURN denied; END IF;
  PERFORM ibeseech.authorization_lock(env);
  session_row := ibeseech.staff_live_session(env,session_digest);
  actor := ibeseech.authorization_actor(env,session_row.context_id);
  IF actor.id IS NULL THEN RETURN denied; END IF;
  recent := coalesce(ibeseech.authorization_recent(env,session_row.context_id),false);
  IF operation NOT IN ('member.list','member.detail','registration.status','registration.history',
      'registration.proposals','registration.preview') AND NOT recent THEN RETURN denied; END IF;

  IF operation='member.list' THEN
    IF actor.primary_role<>'founder' AND NOT EXISTS (
      SELECT 1 FROM ibeseech.authorization_resources r WHERE r.environment=env AND r.owner_account_id IS NOT NULL
        AND r.scope_kind IN ('case','resource')
        AND (r.assigned_staff_id IS NULL OR r.assigned_staff_id=actor.id)
        AND ibeseech.admin_can_view_member(actor,r.owner_account_id)
    ) THEN RETURN denied; END IF;
    SELECT jsonb_agg(results.item ORDER BY results.admitted_at DESC,results.id) INTO rows_json FROM (
      SELECT a.id,a.admitted_at,ibeseech.admin_member_projection(a) AS item FROM ibeseech.accounts a
      WHERE (search_term='' OR starts_with(a.id::text,search_term))
        AND (filter_status='' OR a.lifecycle::text=filter_status)
        AND ibeseech.admin_can_view_member(actor,a.id)
      ORDER BY a.admitted_at DESC,a.id OFFSET page_offset LIMIT 21
    ) results;
    RETURN jsonb_build_object('ok',true,'rows',coalesce(rows_json,'[]'::jsonb));
  ELSIF operation='member.detail' THEN
    SELECT a.* INTO member FROM ibeseech.accounts a WHERE a.id=requested;
    IF member.id IS NULL OR NOT ibeseech.admin_can_view_member(actor,member.id) THEN RETURN denied; END IF;
    SELECT jsonb_agg(results.item ORDER BY results.id DESC) INTO rows_json FROM (
      SELECT a.id,jsonb_build_object('actor',a.actor_id,'action',a.operation,'outcome',a.outcome,'at',a.recorded_at) AS item
      FROM ibeseech.authorization_audit a WHERE a.environment=env AND a.object_id=requested
        AND a.operation IN ('moderation.restriction.apply','moderation.suspension.apply','moderation.permanent-ban.issue')
        AND ibeseech.admin_can_audit(actor,a)
      ORDER BY a.id DESC OFFSET page_offset LIMIT 21
    ) results;
    RETURN jsonb_build_object('ok',true,'member',ibeseech.admin_member_projection(member),
      'rows',coalesce(rows_json,'[]'::jsonb));
  END IF;

  can_manage := ibeseech.admin_has(actor,'registration.capacity.manage','global',NULL);
  can_review := ibeseech.admin_has(actor,'registration.capacity.approve','global',NULL);
  IF NOT (can_manage OR can_review OR ibeseech.admin_has(actor,'registration.capacity.view','global',NULL)) THEN
    RETURN denied;
  END IF;
  -- Reserve, finish and publish take this same row lock before viewing the admission count.
  IF operation='registration.publish' AND can_manage THEN
    SELECT p.* INTO policy FROM ibeseech.admission_policy p WHERE p.id AND p.environment=env FOR UPDATE;
  ELSE
    SELECT p.* INTO policy FROM ibeseech.admission_policy p WHERE p.id AND p.environment=env;
  END IF;
  SELECT count(*) INTO admitted FROM ibeseech.accounts;
  SELECT count(*) INTO reserved FROM ibeseech.registration_attempts a
    WHERE a.environment=env AND a.state='pending' AND a.reserved_until>clock_timestamp();
  policy_state := jsonb_build_object('operationalMaximum',policy.operational_maximum,'enabled',policy.enabled,
    'revision',policy.revision::text,'lastChangeAt',policy.published_at,'lastChangedBy',policy.published_by);

  IF operation='registration.status' THEN
    RETURN jsonb_build_object('ok',true,'policy',policy_state,'environmentMaximum',env_maximum,
      'canManage',recent AND can_manage AND policy.id IS NOT NULL AND env_maximum IS NOT NULL,
      'canReview',recent AND can_review AND env_maximum IS NOT NULL,
      'effectiveOpen',coalesce(registration_available AND ibeseech.registration_policy_open(env,env_maximum),false))
      || ibeseech.admin_capacity_projection(CASE WHEN env_maximum IS NOT NULL
        AND policy.operational_maximum IS NOT NULL THEN least(env_maximum,policy.operational_maximum) END,admitted,reserved);
  ELSIF operation='registration.history' THEN
    SELECT jsonb_agg(results.item ORDER BY results.id DESC) INTO rows_json FROM (
      SELECT a.id,ibeseech.admin_audit_projection(a) AS item FROM ibeseech.authorization_audit a
      WHERE a.environment=env AND a.operation='registration.publish'
      ORDER BY a.id DESC OFFSET page_offset LIMIT 21
    ) results;
    RETURN jsonb_build_object('ok',true,'rows',coalesce(rows_json,'[]'::jsonb));
  ELSIF operation='registration.proposals' THEN
    SELECT jsonb_agg(results.item ORDER BY results.created_at DESC,results.id) INTO rows_json FROM (
      SELECT p.id,p.created_at,jsonb_build_object('id',p.id,'author',p.author,'reviewer',p.reviewer,
          'createdAt',p.created_at,'enabled',p.enabled,'status',CASE WHEN p.published_at IS NOT NULL THEN 'Published'
            WHEN p.base_revision<>policy.revision OR p.environment_maximum IS DISTINCT FROM env_maximum
              OR p.created_at+interval '24 hours'<=clock_timestamp() THEN 'Stale'
            WHEN p.reviewer IS NOT NULL THEN 'Approved' ELSE 'Pending review' END,
          'canApprove',recent AND can_review AND actor.id<>p.author AND p.reviewer IS NULL,
          'canPublish',recent AND can_manage AND p.reviewer IS NOT NULL)
          || ibeseech.admin_capacity_projection(p.operational_maximum,admitted,reserved) AS item
      FROM ibeseech.registration_policy_proposals p WHERE p.environment=env
      ORDER BY p.created_at DESC,p.id OFFSET page_offset LIMIT 21
    ) results;
    RETURN jsonb_build_object('ok',true,'rows',coalesce(rows_json,'[]'::jsonb));
  END IF;

  IF policy.id IS NULL OR env_maximum IS NULL OR env_maximum<0 THEN RETURN denied; END IF;
  IF operation IN ('registration.preview','registration.propose') AND can_manage THEN
    IF jsonb_typeof(input->'enabled') IS DISTINCT FROM 'boolean'
      OR jsonb_typeof(input->'maximum') IS DISTINCT FROM 'number' THEN RETURN denied; END IF;
    requested_maximum := (input->>'maximum')::bigint;
    requested_enabled := (input->>'enabled')::boolean;
    IF requested_maximum NOT BETWEEN 0 AND env_maximum THEN RETURN denied; END IF;
    IF operation='registration.preview' THEN
      RETURN jsonb_build_object('ok',true,'revision',policy.revision::text)
        || ibeseech.admin_capacity_projection(requested_maximum,admitted,reserved);
    END IF;
    IF input->>'revision' IS DISTINCT FROM policy.revision::text OR
      (requested_maximum IS NOT DISTINCT FROM policy.operational_maximum AND requested_enabled=policy.enabled)
    THEN RETURN denied; END IF;
    INSERT INTO ibeseech.registration_policy_proposals(environment,base_revision,environment_maximum,operational_maximum,enabled,author)
      VALUES(env,policy.revision,env_maximum,requested_maximum,requested_enabled,actor.id) RETURNING * INTO proposal;
    PERFORM ibeseech.authorization_append_audit(env,actor.id,proposal.id,session_row.context_id,
      'registration.propose','allowed',policy_state,jsonb_build_object('maximum',requested_maximum,'enabled',requested_enabled));
    RETURN '{"ok":true}';
  END IF;

  SELECT p.* INTO proposal FROM ibeseech.registration_policy_proposals p WHERE p.id=requested AND p.environment=env FOR UPDATE;
  IF proposal.id IS NULL OR proposal.published_at IS NOT NULL OR proposal.base_revision<>policy.revision
    OR proposal.environment_maximum<>env_maximum OR proposal.created_at+interval '24 hours'<=clock_timestamp()
  THEN RETURN denied; END IF;

  IF operation='registration.approve' AND can_review AND proposal.author<>actor.id AND proposal.reviewer IS NULL THEN
    UPDATE ibeseech.registration_policy_proposals SET reviewer=actor.id,reviewer_authority_version=actor.authority_version,
      approved_at=clock_timestamp() WHERE id=proposal.id;
    PERFORM ibeseech.authorization_append_audit(env,actor.id,proposal.id,session_row.context_id,'registration.approve','allowed');
    RETURN '{"ok":true}';
  ELSIF operation='registration.publish' AND can_manage AND proposal.reviewer IS NOT NULL THEN
    SELECT s.* INTO reviewer FROM ibeseech.authorization_staff s WHERE s.id=proposal.reviewer AND s.environment=env
      AND s.active AND s.authority_version=proposal.reviewer_authority_version
      AND (s.role_until IS NULL OR s.role_until>clock_timestamp());
    IF proposal.approved_at+interval '24 hours'<=clock_timestamp()
      OR NOT ibeseech.admin_has(reviewer,'registration.capacity.approve','global',NULL) THEN RETURN denied; END IF;
    UPDATE ibeseech.admission_policy SET operational_maximum=proposal.operational_maximum,enabled=proposal.enabled,
      revision=revision+1,published_at=clock_timestamp(),published_by=actor.id WHERE id AND environment=env;
    UPDATE ibeseech.registration_policy_proposals SET published_at=clock_timestamp() WHERE id=proposal.id;
    PERFORM ibeseech.authorization_append_audit(env,actor.id,proposal.id,session_row.context_id,'registration.publish','allowed',policy_state,
      jsonb_build_object('operationalMaximum',proposal.operational_maximum,'enabled',proposal.enabled,
        'revision',(policy.revision+1)::text,'approvedBy',proposal.reviewer,'admitted',admitted));
    RETURN '{"ok":true}';
  END IF;
  RETURN denied;
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RETURN denied;
END
$$;

CREATE OR REPLACE FUNCTION ibeseech.staff_navigation(env text, session_digest text, maximum bigint, registration_open boolean)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  active_session ibeseech.staff_sessions;
  actor ibeseech.authorization_staff;
  areas text[] := ARRAY['','account','system-status','settings'];
  result jsonb;
BEGIN
  IF env IS NULL OR env NOT IN ('local','development') THEN RETURN '{"ok":false}'; END IF;
  PERFORM ibeseech.authorization_lock(env);
  active_session := ibeseech.staff_live_session(env,session_digest);
  actor := ibeseech.authorization_actor(env,active_session.context_id);
  IF actor.id IS NULL THEN RETURN '{"ok":false}'; END IF;
  result := ibeseech.staff_admin_api(env,session_digest,'staff.list','{}');
  IF result->'ok' = 'true'::jsonb AND (actor.primary_role='founder' OR jsonb_array_length(result->'rows')>0) THEN
    areas := array_append(areas,'staff'); END IF;
  result := ibeseech.staff_admin_api(env,session_digest,'invitation.list','{}');
  IF result->'ok' = 'true'::jsonb AND (actor.primary_role='founder' OR result->'canInvite'='true'::jsonb OR jsonb_array_length(result->'rows')>0) THEN
    areas := array_append(areas,'invitations'); END IF;
  result := ibeseech.staff_admin_api(env,session_digest,'packages.list','{}');
  IF result->'ok' = 'true'::jsonb THEN areas := array_append(areas,'packages'); END IF;
  result := ibeseech.staff_admin_api(env,session_digest,'audit.list','{}');
  IF result->'ok' = 'true'::jsonb THEN areas := array_append(areas,'audit-logs'); END IF;
  result := ibeseech.staff_member_admin_api(env,session_digest,'member.list','{}',maximum,registration_open);
  IF result->'ok' = 'true'::jsonb THEN areas := array_append(areas,'members'); END IF;
  result := ibeseech.staff_member_admin_api(env,session_digest,'registration.status','{}',maximum,registration_open);
  IF result->'ok' = 'true'::jsonb THEN areas := array_append(areas,'configuration'); END IF;
  RETURN jsonb_build_object('ok',true,'areas',areas);
END;
$$;

CREATE OR REPLACE FUNCTION ibeseech.staff_onboarding_configuration_api(
  env text, session_digest text, operation text, input jsonb
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  active_session ibeseech.staff_sessions;
  actor ibeseech.authorization_staff;
  draft ibeseech.onboarding_configuration_draft;
  source ibeseech.onboarding_configuration_versions;
  applied ibeseech.onboarding_configuration_versions;
  current_revision integer;
  proposed jsonb;
  errors text[];
  reason text;
  transition boolean;
  denied constant jsonb := '{"ok":false}';
BEGIN
  IF env IS NULL OR env NOT IN ('local','development') OR jsonb_typeof(input) IS DISTINCT FROM 'object'
    OR octet_length(input::text)>27000 THEN RETURN denied; END IF;
  PERFORM ibeseech.authorization_lock(env);
  active_session := ibeseech.staff_live_session(env,session_digest);
  actor := ibeseech.authorization_actor(env,active_session.context_id);
  IF actor.id IS NULL OR NOT ibeseech.admin_has(actor,'onboarding.configuration.view','global',NULL) THEN
    RETURN denied;
  END IF;
  IF operation IN ('onboarding.publish','onboarding.rollback') THEN
    IF NOT coalesce(ibeseech.authorization_recent(env,active_session.context_id),false) THEN
      RETURN '{"ok":false,"error":"recent_mfa_required"}';
    END IF;
    -- Serialize publication with authenticated member operations, including media reservations.
    PERFORM pg_advisory_xact_lock(61924,1);
  END IF;
  current_revision := ibeseech.onboarding_configuration_current();
  SELECT * INTO draft FROM ibeseech.onboarding_configuration_draft WHERE singleton;
  IF operation='onboarding.state' THEN
    RETURN jsonb_build_object('ok',true,'revision',current_revision,
      'published',ibeseech.onboarding_configuration(current_revision),'draft',to_jsonb(draft),
      'supported',ibeseech.onboarding_configuration(1),
      'canEdit',ibeseech.admin_has(actor,'onboarding.configuration.edit','global',NULL),
      'canPublish',ibeseech.admin_has(actor,'onboarding.configuration.publish','global',NULL));
  END IF;
  IF operation='onboarding.history' THEN
    RETURN jsonb_build_object('ok',true,'versions',coalesce((
      SELECT jsonb_agg(to_jsonb(v)-'settings' ORDER BY v.revision DESC)
      FROM (SELECT * FROM ibeseech.onboarding_configuration_versions
        WHERE revision<coalesce((input->>'before')::integer,2147483647) ORDER BY revision DESC LIMIT 50) v
    ),'[]'::jsonb));
  END IF;
  IF operation='onboarding.preview' THEN
    SELECT * INTO source FROM ibeseech.onboarding_configuration_versions WHERE revision=(input->>'restore')::integer;
    proposed := coalesce(input->'settings',source.settings,draft.settings);
    RETURN jsonb_build_object('ok',true,'revision',current_revision,'settings',proposed,
      'errors',to_jsonb(ibeseech.onboarding_configuration_errors(proposed)),
      'cohorts',(SELECT jsonb_build_object('incomplete',count(*) FILTER (WHERE onboarding_completed_at IS NULL),
        'completed',count(*) FILTER (WHERE onboarding_completed_at IS NOT NULL))
        FROM ibeseech.accounts WHERE lifecycle='ACTIVE'));
  END IF;
  IF input->>'revision' IS DISTINCT FROM current_revision::text THEN
    RETURN '{"ok":false,"error":"conflict"}';
  END IF;
  IF operation='onboarding.save' THEN
    IF NOT ibeseech.admin_has(actor,'onboarding.configuration.edit','global',NULL) THEN RETURN denied; END IF;
    IF input->>'draftId' IS DISTINCT FROM draft.id::text
      OR input->>'generation' IS DISTINCT FROM draft.generation::text THEN RETURN '{"ok":false,"error":"conflict"}'; END IF;
    errors := ibeseech.onboarding_configuration_errors(input->'settings');
    IF cardinality(errors)>0 THEN RETURN jsonb_build_object('ok',false,'errors',errors); END IF;
    INSERT INTO ibeseech.onboarding_configuration_draft(base_revision,generation,settings,changed_by)
      VALUES(current_revision,1,input->'settings',actor.id)
      ON CONFLICT (singleton) DO UPDATE SET base_revision=excluded.base_revision,
        generation=onboarding_configuration_draft.generation+1,settings=excluded.settings,changed_by=excluded.changed_by
      RETURNING * INTO draft;
    PERFORM ibeseech.authorization_append_audit(env,actor.id,draft.id,active_session.context_id,operation,'allowed',
      NULL,jsonb_build_object('revision',current_revision,'generation',draft.generation));
    RETURN jsonb_build_object('ok',true,'draft',to_jsonb(draft));
  END IF;
  IF operation NOT IN ('onboarding.publish','onboarding.rollback')
    OR NOT ibeseech.admin_has(actor,'onboarding.configuration.publish','global',NULL) THEN RETURN denied; END IF;
  reason := btrim(input->>'reason');
  IF reason IS NULL OR char_length(reason) NOT BETWEEN 1 AND 200 OR reason ~ '[[:cntrl:]]'
    OR jsonb_typeof(input->'transitionIncomplete') IS DISTINCT FROM 'boolean' THEN RETURN denied; END IF;
  transition := (input->>'transitionIncomplete')::boolean;
  IF operation='onboarding.publish' THEN
    IF draft.id IS NULL OR input->>'draftId' IS DISTINCT FROM draft.id::text
      OR input->>'generation' IS DISTINCT FROM draft.generation::text
      OR draft.base_revision<>current_revision THEN RETURN '{"ok":false,"error":"conflict"}'; END IF;
    proposed := draft.settings;
  ELSE
    SELECT * INTO source FROM ibeseech.onboarding_configuration_versions WHERE revision=(input->>'restore')::integer;
    IF source.revision IS NULL OR source.revision=current_revision THEN RETURN denied; END IF;
    proposed := source.settings;
  END IF;
  errors := ibeseech.onboarding_configuration_errors(proposed);
  IF cardinality(errors)>0 THEN RETURN jsonb_build_object('ok',false,'errors',errors); END IF;
  INSERT INTO ibeseech.onboarding_configuration_versions(settings,previous_revision,restored_from,published_by,reason,transitioned_incomplete)
    VALUES(proposed,current_revision,source.revision,actor.id,reason,transition) RETURNING * INTO applied;
  UPDATE ibeseech.onboarding_configuration_head SET revision=applied.revision WHERE singleton;
  IF transition THEN
    INSERT INTO ibeseech.onboarding_configuration_assignments(account_id,revision)
      SELECT id,applied.revision FROM ibeseech.accounts WHERE lifecycle='ACTIVE' AND onboarding_completed_at IS NULL
      ON CONFLICT (account_id) DO UPDATE SET revision=excluded.revision;
  END IF;
  IF operation='onboarding.publish' THEN DELETE FROM ibeseech.onboarding_configuration_draft WHERE singleton; END IF;
  PERFORM ibeseech.authorization_append_audit(env,actor.id,applied.id,active_session.context_id,operation,'allowed',
    jsonb_build_object('revision',current_revision),jsonb_build_object('revision',applied.revision,
      'restoredFrom',source.revision,'transitionedIncomplete',transition,'reason',reason));
  RETURN jsonb_build_object('ok',true,'revision',applied.revision);
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RETURN denied;
END
$$;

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
  IF operation IN ('applications','navigation','capacity','admin','member','onboarding','account') THEN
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
        RETURN result || jsonb_build_object('lockRemainingMs',
          greatest(0, floor(extract(epoch FROM (lock_at-clock_timestamp()))*1000)));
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

COMMIT;
