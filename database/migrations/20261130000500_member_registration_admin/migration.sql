BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'Member administration requires the dedicated migration owner' USING ERRCODE = '42501';
  END IF;
END
$owner$;

ALTER TABLE ibeseech.admission_policy ADD COLUMN revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0);
ALTER TABLE ibeseech.admission_policy ADD COLUMN published_at timestamptz;
ALTER TABLE ibeseech.admission_policy ADD COLUMN published_by uuid;
CREATE TABLE ibeseech.registration_policy_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  environment text NOT NULL CHECK (environment = 'local'),
  base_revision bigint NOT NULL CHECK (base_revision >= 0),
  environment_maximum bigint NOT NULL CHECK (environment_maximum >= 0),
  operational_maximum bigint NOT NULL CHECK (operational_maximum BETWEEN 0 AND environment_maximum),
  enabled boolean NOT NULL,
  author uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reviewer uuid CHECK (reviewer <> author),
  reviewer_authority_version integer,
  approved_at timestamptz,
  published_at timestamptz,
  FOREIGN KEY (environment,author) REFERENCES ibeseech.authorization_staff(environment,id),
  FOREIGN KEY (environment,reviewer) REFERENCES ibeseech.authorization_staff(environment,id)
);
CREATE INDEX registration_proposal_revision_idx ON ibeseech.registration_policy_proposals(environment,base_revision,created_at DESC);
ALTER TABLE ibeseech.registration_policy_proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE ibeseech.registration_policy_proposals FORCE ROW LEVEL SECURITY;
CREATE POLICY registration_proposals_owner ON ibeseech.registration_policy_proposals TO ibeseech_migrator USING (true) WITH CHECK (true);
REVOKE ALL ON ibeseech.registration_policy_proposals FROM PUBLIC, ibeseech_runtime, ibeseech_staff_runtime;

UPDATE ibeseech.authorization_capabilities SET enabled=true WHERE id='member.view';
INSERT INTO ibeseech.authorization_capabilities (id,enabled,eligible_roles,recent_auth,delegable,package_allowed)
VALUES ('registration.capacity.view',true,ARRAY['founder','administrator'],true,false,false),
       ('registration.capacity.manage',true,ARRAY['founder','administrator'],true,false,false),
       ('registration.capacity.approve',true,ARRAY['founder','administrator'],true,false,false);

CREATE FUNCTION ibeseech.admin_can_view_member(actor ibeseech.authorization_staff, account_id uuid)
RETURNS boolean LANGUAGE sql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM ibeseech.authorization_resources r
    JOIN ibeseech.authorization_conflicts c ON c.environment=r.environment AND c.resource_id=r.id
    WHERE r.environment=actor.environment AND r.owner_account_id=account_id AND c.staff_id=actor.id
  ) AND (actor.primary_role='founder' OR EXISTS (
    SELECT 1 FROM ibeseech.authorization_resources r
    WHERE r.environment=actor.environment AND r.owner_account_id=account_id
      AND r.scope_kind IN ('resource','case')
      AND (r.assigned_staff_id IS NULL OR r.assigned_staff_id=actor.id)
      AND ibeseech.admin_has(actor,'member.view',r.scope_kind,r.scope_id)
  ))
$$;

CREATE FUNCTION ibeseech.admin_member_projection(member ibeseech.accounts)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT jsonb_build_object('id',member.id,'status',member.lifecycle,'registeredAt',member.admitted_at,
    'eligible',member.eligible,'onboardingCompletedAt',member.onboarding_completed_at)
$$;

CREATE FUNCTION ibeseech.admin_capacity_projection(maximum bigint, admitted bigint, reserved bigint)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT jsonb_build_object('effectiveMaximum',maximum,'admitted',admitted,'reserved',reserved,
    'slots',CASE WHEN maximum IS NOT NULL THEN greatest(0,maximum-admitted-reserved) END,
    'utilization',CASE WHEN maximum>0 THEN round(admitted::numeric*100/maximum,1) END,
    'full',maximum IS NOT NULL AND admitted+reserved>=maximum,
    'overCapacity',maximum IS NOT NULL AND admitted>maximum)
$$;

CREATE FUNCTION ibeseech.staff_member_admin_api(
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
  can_review boolean;
  admitted bigint;
  reserved bigint;
  policy_state jsonb;
  requested_maximum bigint;
  requested_enabled boolean;
BEGIN
  IF env IS DISTINCT FROM 'local' THEN RETURN denied; END IF;
  PERFORM ibeseech.authorization_lock(env);
  session_row := ibeseech.staff_live_session(env,session_digest);
  actor := ibeseech.authorization_actor(env,session_row.context_id);
  IF actor.id IS NULL OR NOT coalesce(ibeseech.authorization_recent(env,session_row.context_id),false) THEN
    RETURN denied;
  END IF;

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
      'canManage',can_manage AND policy.id IS NOT NULL AND env_maximum IS NOT NULL,
      'canReview',can_review AND env_maximum IS NOT NULL,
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
          'canApprove',can_review AND actor.id<>p.author AND p.reviewer IS NULL,
          'canPublish',can_manage AND p.reviewer IS NOT NULL)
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

REVOKE ALL ON FUNCTION ibeseech.admin_can_view_member(ibeseech.authorization_staff,uuid),
  ibeseech.admin_member_projection(ibeseech.accounts),ibeseech.admin_capacity_projection(bigint,bigint,bigint),
  ibeseech.staff_member_admin_api(text,text,text,jsonb,bigint,boolean) FROM PUBLIC, ibeseech_runtime, ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.staff_member_admin_api(text,text,text,jsonb,bigint,boolean) TO ibeseech_staff_runtime;
COMMIT;
