BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_catalog.pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'Verification assurance requires the dedicated migration role' USING ERRCODE='42501';
  END IF;
END
$owner$;

-- Only the protected, owner-approved pair is registered. Publication cannot add options.
CREATE TABLE ibeseech.verification_validity_options (
  photo_months integer NOT NULL CHECK (photo_months>0),
  identity_months integer NOT NULL CHECK (identity_months>0),
  PRIMARY KEY (photo_months,identity_months)
);
CREATE TABLE ibeseech.verification_policy_versions (
  environment text NOT NULL CHECK (environment IN ('local','development','staging','production')),
  revision integer NOT NULL CHECK (revision>0),
  photo_months integer NOT NULL,
  identity_months integer NOT NULL,
  published_at timestamptz NOT NULL DEFAULT clock_timestamp() CHECK (isfinite(published_at)),
  restored_from integer,
  PRIMARY KEY (environment,revision),
  FOREIGN KEY (photo_months,identity_months)
    REFERENCES ibeseech.verification_validity_options(photo_months,identity_months),
  FOREIGN KEY (environment,restored_from)
    REFERENCES ibeseech.verification_policy_versions(environment,revision),
  CHECK (restored_from<revision)
);

-- Internal registry for future validated evidence adapters. No live adapters are provisioned.
CREATE TABLE ibeseech.verification_trusted_issuers (
  id uuid PRIMARY KEY,
  environment text NOT NULL CHECK (environment IN ('local','development','staging','production')),
  level text NOT NULL CHECK (level IN ('photo','identity')),
  active boolean NOT NULL DEFAULT true,
  UNIQUE (environment,id,level)
);
-- Specialize an existing authorization case rather than accepting a caller-supplied level.
CREATE TABLE ibeseech.verification_cases (
  environment text NOT NULL,
  resource_id uuid NOT NULL,
  level text NOT NULL CHECK (level IN ('photo','identity')),
  requires_independent_review boolean NOT NULL,
  PRIMARY KEY (environment,resource_id),
  FOREIGN KEY (environment,resource_id) REFERENCES ibeseech.authorization_resources(environment,id)
);
CREATE TABLE ibeseech.verification_decision_requests (
  environment text NOT NULL CHECK (environment IN ('local','development','staging','production')),
  request_id uuid NOT NULL,
  fingerprint bytea NOT NULL CHECK (octet_length(fingerprint)=32),
  result jsonb NOT NULL,
  PRIMARY KEY (environment,request_id)
);

DO $access$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['verification_validity_options','verification_policy_versions',
    'verification_trusted_issuers','verification_cases','verification_decision_requests'] LOOP
    EXECUTE format('ALTER TABLE ibeseech.%I ENABLE ROW LEVEL SECURITY',relation);
    EXECUTE format('ALTER TABLE ibeseech.%I FORCE ROW LEVEL SECURITY',relation);
    EXECUTE format('REVOKE ALL ON ibeseech.%I FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime',relation);
    EXECUTE format('CREATE POLICY verification_owner ON ibeseech.%I TO ibeseech_migrator USING (true) WITH CHECK (true)',relation);
  END LOOP;
END
$access$;

INSERT INTO ibeseech.verification_validity_options VALUES (12,24);
INSERT INTO ibeseech.verification_policy_versions(environment,revision,photo_months,identity_months)
SELECT env,1,12,24 FROM unnest(ARRAY['local','development','staging','production']) env;

-- Extend the existing evidence ledger. Build 11 reads only its original issuer types.
ALTER TABLE ibeseech.discovery_verification_evidence
  DROP CONSTRAINT discovery_verification_evidence_issuer_check,
  ADD COLUMN trusted_issuer_id uuid,
  ADD COLUMN receipt_digest bytea,
  ADD COLUMN verified_at timestamptz,
  ADD COLUMN document_expires_at timestamptz,
  ADD COLUMN source_expires_at timestamptz,
  ADD COLUMN policy_revision integer,
  ADD COLUMN predecessor_id uuid REFERENCES ibeseech.discovery_verification_evidence(id),
  ADD COLUMN superseded_at timestamptz,
  ADD COLUMN reinstated_at timestamptz,
  ADD COLUMN invalidated_at timestamptz,
  ADD COLUMN decision_version integer,
  ADD COLUMN revoked_by uuid,
  ADD COLUMN revocation_requires_independent_review boolean,
  ADD CONSTRAINT verification_revoker_fk FOREIGN KEY (environment,revoked_by)
    REFERENCES ibeseech.authorization_staff(environment,id),
  ADD CONSTRAINT verification_issuer_kind CHECK (issuer IN ('development_attestation','p12','validated_assurance')),
  ADD CONSTRAINT verification_trusted_issuer_fk FOREIGN KEY (environment,trusted_issuer_id,level)
    REFERENCES ibeseech.verification_trusted_issuers(environment,id,level),
  ADD CONSTRAINT verification_evidence_policy_fk FOREIGN KEY (environment,policy_revision)
    REFERENCES ibeseech.verification_policy_versions(environment,revision),
  ADD CONSTRAINT verification_managed_provenance CHECK (
    (issuer='validated_assurance' AND num_nonnulls(trusted_issuer_id,receipt_digest,verified_at,policy_revision,decision_version)=5
      AND octet_length(receipt_digest)=32 AND decision_version>0
      AND isfinite(verified_at) AND verified_at<=issued_at
      AND ((level='identity' AND document_expires_at IS NOT NULL) OR (level='photo' AND document_expires_at IS NULL))
      AND (document_expires_at IS NULL OR (isfinite(document_expires_at) AND expires_at<=document_expires_at))
      AND (source_expires_at IS NULL OR (isfinite(source_expires_at) AND expires_at<=source_expires_at))
      AND (superseded_at IS NULL OR (isfinite(superseded_at) AND superseded_at>=issued_at))
      AND (reinstated_at IS NULL OR (isfinite(reinstated_at) AND revoked_at IS NOT NULL AND reinstated_at>=revoked_at))
      AND (invalidated_at IS NULL OR (isfinite(invalidated_at) AND revoked_at IS NOT NULL AND revoked_at=invalidated_at AND reinstated_at IS NULL))
      AND (revoked_by IS NULL)=(revoked_at IS NULL)
      AND (revocation_requires_independent_review IS NULL)=(revoked_at IS NULL))
    OR (issuer<>'validated_assurance' AND num_nonnulls(trusted_issuer_id,receipt_digest,verified_at,document_expires_at,
      source_expires_at,policy_revision,predecessor_id,superseded_at,reinstated_at,invalidated_at,decision_version,revoked_by,revocation_requires_independent_review)=0)
  );

CREATE UNIQUE INDEX verification_current_proof_idx
 ON ibeseech.discovery_verification_evidence(environment,account_id,level)
 WHERE issuer='validated_assurance' AND superseded_at IS NULL;
CREATE UNIQUE INDEX verification_unique_receipt_idx
 ON ibeseech.discovery_verification_evidence(trusted_issuer_id,receipt_digest)
 WHERE issuer='validated_assurance';

INSERT INTO ibeseech.authorization_capabilities(id,enabled,eligible_roles,recent_auth,delegable,package_allowed)
VALUES ('verification.assurance.revoke',true,ARRAY['founder','administrator','reviewer'],true,true,true),
       ('verification.assurance.reinstate',true,ARRAY['founder','administrator','reviewer'],true,true,true),
       ('verification.assurance.approve',true,ARRAY['founder','administrator','reviewer'],true,true,true);

CREATE FUNCTION ibeseech.verification_calendar_expiry(issued timestamptz, months integer)
RETURNS timestamptz LANGUAGE sql IMMUTABLE STRICT SET search_path=pg_catalog,pg_temp AS $$
  SELECT ((issued AT TIME ZONE 'UTC') + make_interval(months=>months)) AT TIME ZONE 'UTC'
$$;

CREATE FUNCTION ibeseech.verification_policy_current(env text)
RETURNS ibeseech.verification_policy_versions LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT v FROM ibeseech.verification_policy_versions v
  JOIN ibeseech.verification_validity_options o USING (photo_months,identity_months)
  WHERE v.environment=env ORDER BY v.revision DESC LIMIT 1
$$;

-- The clock argument is private, allowing one authoritative instant per caller and exact boundary tests.
CREATE FUNCTION ibeseech.verification_genuine_level(env text, member_id uuid, as_of timestamptz)
RETURNS integer LANGUAGE sql STABLE STRICT SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE WHEN (ibeseech.verification_policy_current(env)).revision IS NULL OR NOT isfinite(as_of) THEN NULL
    ELSE (SELECT CASE WHEN bool_or(level='photo') THEN
      CASE WHEN bool_or(level='identity') THEN 2 ELSE 1 END ELSE 0 END
      FROM ibeseech.discovery_verification_evidence e
      WHERE e.environment=env AND e.account_id=member_id AND e.issuer='validated_assurance'
        AND EXISTS (SELECT FROM ibeseech.verification_trusted_issuers i
          WHERE i.environment=e.environment AND i.id=e.trusted_issuer_id AND i.active)
        AND issued_at<=as_of AND expires_at>as_of
        AND (superseded_at IS NULL OR superseded_at>as_of)
        AND (revoked_at IS NULL OR revoked_at>as_of OR reinstated_at<=as_of))
    END
$$;

CREATE FUNCTION ibeseech.verification_assurance(env text, member_id uuid)
RETURNS jsonb LANGUAGE sql STABLE STRICT SET search_path=pg_catalog,pg_temp AS $$
  SELECT jsonb_build_object('level', level, 'photoVerified', coalesce(level>=1,false),
    'identityVerified', coalesce(level=2,false))
  FROM (SELECT ibeseech.verification_genuine_level(env,member_id,statement_timestamp()) AS level) resolved
$$;

-- A test assertion is a separate fact, not a genuine level or badge.
CREATE FUNCTION ibeseech.verification_development_evidence(env text, member_id uuid)
RETURNS boolean LANGUAGE sql STABLE STRICT SET search_path=pg_catalog,pg_temp AS $$
  SELECT env IN ('local','development') AND EXISTS (
    SELECT FROM ibeseech.discovery_verification_evidence
    WHERE environment=env AND account_id=member_id AND issuer='development_attestation' AND level='photo'
      AND issued_at<=statement_timestamp() AND expires_at>statement_timestamp() AND revoked_at IS NULL
  )
$$;

CREATE FUNCTION ibeseech.verification_replay(env text, request uuid, request_hash bytea)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE WHEN r.fingerprint=request_hash THEN r.result ELSE '{"outcome":"conflict"}'::jsonb END
  FROM ibeseech.verification_decision_requests r WHERE r.environment=env AND r.request_id=request
$$;

-- The admission policy binds the database. Admission operations bind each account
-- to its completed registration attempt. Only the retired Local-only admission
-- command could create an admission operation without a registration attempt.
CREATE FUNCTION ibeseech.verification_account_in_environment(env text, member_id uuid)
RETURNS boolean LANGUAGE sql STABLE STRICT SET search_path=pg_catalog,pg_temp AS $$
  SELECT EXISTS (
    SELECT FROM ibeseech.accounts a
    JOIN ibeseech.admission_policy p ON p.id AND p.environment=env
    JOIN ibeseech.admission_operations o ON o.account_id=a.id
    LEFT JOIN ibeseech.registration_attempts r ON r.id=o.id
    WHERE a.id=member_id
      AND ((r.id IS NOT NULL AND r.environment=env AND r.state='complete' AND o.provisioning=r.id)
        OR (r.id IS NULL AND env='local'))
  )
$$;

-- Receipts reach this owner-only boundary only after trusted provider validation in P12.
CREATE FUNCTION ibeseech.verification_record_approval(
  env text, member_id uuid, issuer_id uuid, proof_level text, proof_digest bytea,
  proof_verified_at timestamptz, document_until timestamptz, source_until timestamptz,
  prior_id uuid, prior_version integer, request uuid
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  policy ibeseech.verification_policy_versions;
  current_proof ibeseech.discovery_verification_evidence;
  approved_id uuid;
  issued timestamptz;
  expires timestamptz;
  request_hash bytea;
  result jsonb;
BEGIN
  IF env IS NULL OR env NOT IN ('local','development','staging','production')
    OR member_id IS NULL OR issuer_id IS NULL OR request IS NULL
    OR proof_level IS NULL OR proof_level NOT IN ('photo','identity')
    OR proof_digest IS NULL OR octet_length(proof_digest)<>32
    OR proof_verified_at IS NULL OR NOT isfinite(proof_verified_at)
    OR num_nonnulls(prior_id,prior_version) NOT IN (0,2)
    OR (proof_level='identity')<>(document_until IS NOT NULL)
    OR (document_until IS NOT NULL AND NOT isfinite(document_until))
    OR (source_until IS NOT NULL AND NOT isfinite(source_until))
  THEN RETURN '{"outcome":"invalid"}'; END IF;

  PERFORM ibeseech.authorization_lock(env);
  IF NOT EXISTS (SELECT FROM ibeseech.verification_trusted_issuers i
      WHERE i.environment=env AND i.id=issuer_id AND i.level=proof_level AND i.active)
    OR NOT ibeseech.verification_account_in_environment(env,member_id)
    OR NOT EXISTS (SELECT FROM ibeseech.accounts a WHERE a.id=member_id AND a.lifecycle='ACTIVE')
  THEN RETURN '{"outcome":"denied"}'; END IF;

  request_hash:=sha256(convert_to(jsonb_build_array('approve',member_id,issuer_id,proof_level,
    encode(proof_digest,'hex'),extract(epoch FROM proof_verified_at),extract(epoch FROM document_until),
    extract(epoch FROM source_until),prior_id,prior_version)::text,'UTF8'));
  result:=ibeseech.verification_replay(env,request,request_hash);
  IF result IS NOT NULL THEN RETURN result; END IF;

  SELECT * INTO current_proof FROM ibeseech.discovery_verification_evidence
    WHERE environment=env AND account_id=member_id AND level=proof_level
      AND issuer='validated_assurance' AND superseded_at IS NULL FOR UPDATE;
  IF current_proof.id IS DISTINCT FROM prior_id OR current_proof.decision_version IS DISTINCT FROM prior_version
    OR (current_proof.id IS NOT NULL AND proof_verified_at<=greatest(current_proof.verified_at,current_proof.revoked_at,current_proof.reinstated_at))
    OR EXISTS (SELECT FROM ibeseech.discovery_verification_evidence
      WHERE trusted_issuer_id=issuer_id AND receipt_digest=proof_digest)
  THEN RETURN '{"outcome":"conflict"}'; END IF;

  issued:=clock_timestamp();
  policy:=ibeseech.verification_policy_current(env);
  IF policy.revision IS NULL THEN RETURN '{"outcome":"unavailable"}'; END IF;
  expires:=least(ibeseech.verification_calendar_expiry(issued,CASE proof_level
    WHEN 'photo' THEN policy.photo_months ELSE policy.identity_months END),document_until,source_until);
  IF proof_verified_at>issued OR expires<=issued THEN RETURN '{"outcome":"invalid"}'; END IF;

  IF current_proof.id IS NOT NULL THEN
    UPDATE ibeseech.discovery_verification_evidence SET superseded_at=issued WHERE id=current_proof.id;
  END IF;
  INSERT INTO ibeseech.discovery_verification_evidence
    (environment,account_id,level,issuer,trusted_issuer_id,receipt_digest,verified_at,document_expires_at,
      source_expires_at,issued_at,expires_at,policy_revision,decision_version,predecessor_id)
  VALUES (env,member_id,proof_level,'validated_assurance',issuer_id,proof_digest,proof_verified_at,
    document_until,source_until,issued,expires,policy.revision,1,current_proof.id) RETURNING id INTO approved_id;
  result:=jsonb_build_object('outcome','ok','id',approved_id,'version',1);
  INSERT INTO ibeseech.verification_decision_requests VALUES (env,request,request_hash,result);
  PERFORM ibeseech.authorization_append_audit(env,NULL,member_id,issuer_id,
    CASE WHEN current_proof.id IS NULL THEN 'verification.approve' ELSE 'verification.renew' END,'allowed',
    CASE WHEN current_proof.id IS NOT NULL THEN jsonb_build_object('evidence',current_proof.id) END,
    jsonb_build_object('evidence',approved_id,'level',proof_level,'policyRevision',policy.revision));
  RETURN result;
END
$$;

CREATE FUNCTION ibeseech.verification_staff_authority(
  env text, session_digest text, case_id uuid, capability text, independent boolean
) RETURNS uuid LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  live ibeseech.staff_sessions;
  actor ibeseech.authorization_staff;
  case_row ibeseech.authorization_resources;
BEGIN
  live:=ibeseech.staff_live_session(env,session_digest);
  actor:=ibeseech.authorization_actor(env,live.context_id);
  SELECT r.* INTO case_row FROM ibeseech.authorization_resources r
    JOIN ibeseech.verification_cases c ON c.environment=r.environment AND c.resource_id=r.id
    WHERE r.id=case_id AND r.environment=env AND r.scope_kind='case' AND r.scope_id=r.id
      AND r.owner_account_id IS NOT NULL;
  IF actor.id IS NULL OR case_row.id IS NULL OR actor.id=case_row.owner_account_id
    OR actor.primary_role NOT IN ('founder','administrator','reviewer')
    OR NOT coalesce(ibeseech.authorization_recent(env,live.context_id),false)
    OR (independent AND case_row.independent_reviewer_id IS DISTINCT FROM actor.id)
    OR (NOT independent AND case_row.assigned_staff_id IS NOT NULL AND case_row.assigned_staff_id<>actor.id)
    OR NOT EXISTS (SELECT FROM ibeseech.authorization_capabilities c
      WHERE c.id=capability AND c.enabled AND actor.primary_role=ANY(c.eligible_roles))
    OR EXISTS (SELECT FROM ibeseech.authorization_conflicts f JOIN ibeseech.authorization_resources r
      ON r.id=f.resource_id AND r.environment=f.environment
      WHERE f.environment=env AND r.owner_account_id=case_row.owner_account_id AND f.staff_id=actor.id)
    OR NOT ibeseech.admin_has(actor,capability,'case',case_row.scope_id)
  THEN RETURN NULL; END IF;
  RETURN actor.id;
END
$$;

CREATE FUNCTION ibeseech.verification_change_decision(
  env text, session_digest text, reviewer_digest text, case_id uuid,
  evidence_id uuid, expected_version integer, action text, reason text, request uuid
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  actor uuid;
  reviewer uuid;
  case_row ibeseech.authorization_resources;
  case_scope ibeseech.verification_cases;
  needs_independent_review boolean;
  proof ibeseech.discovery_verification_evidence;
  effect_at timestamptz;
  request_hash bytea;
  result jsonb;
BEGIN
  IF env IS NULL OR env NOT IN ('local','development','staging','production')
    OR evidence_id IS NULL OR expected_version IS NULL OR request IS NULL
    OR NOT coalesce((action='revoke' AND reason IN ('withdrawn','invalid_evidence','review_decision'))
         OR (action='reinstate' AND reason='review_decision'),false)
  THEN RETURN '{"outcome":"invalid"}'; END IF;
  PERFORM ibeseech.authorization_lock(env);
  SELECT * INTO case_scope FROM ibeseech.verification_cases
    WHERE resource_id=case_id AND environment=env FOR SHARE;
  SELECT * INTO case_row FROM ibeseech.authorization_resources
    WHERE id=case_id AND environment=env FOR SHARE;
  actor:=ibeseech.verification_staff_authority(env,session_digest,case_id,'verification.assurance.'||action,false);
  IF actor IS NULL OR NOT coalesce(ibeseech.verification_account_in_environment(env,case_row.owner_account_id),false)
  THEN RETURN '{"outcome":"denied"}'; END IF;

  SELECT * INTO proof FROM ibeseech.discovery_verification_evidence
    WHERE id=evidence_id AND account_id=case_row.owner_account_id AND environment=env
      AND level=case_scope.level AND issuer='validated_assurance' FOR UPDATE;
  IF proof.id IS NULL THEN RETURN '{"outcome":"denied"}'; END IF;

  -- A missing assignment cannot downgrade an independent case. Keep the original
  -- revocation requirement even if reinstatement is routed through another case.
  needs_independent_review:=case_scope.requires_independent_review OR case_row.independent_reviewer_id IS NOT NULL
    OR (action='reinstate' AND (coalesce(proof.revocation_requires_independent_review,false)
      OR actor IS NOT DISTINCT FROM proof.revoked_by));
  IF needs_independent_review THEN
    reviewer:=ibeseech.verification_staff_authority(env,reviewer_digest,case_id,'verification.assurance.approve',true);
    IF reviewer IS NULL OR reviewer=actor OR (action='reinstate' AND reviewer=proof.revoked_by)
    THEN RETURN '{"outcome":"denied"}'; END IF;
  END IF;

  request_hash:=sha256(convert_to(jsonb_build_array(action,actor,reviewer,case_id,evidence_id,expected_version,reason)::text,'UTF8'));
  result:=ibeseech.verification_replay(env,request,request_hash);
  IF result IS NOT NULL THEN RETURN result; END IF;
  effect_at:=clock_timestamp();
  IF proof.decision_version<>expected_version OR proof.superseded_at IS NOT NULL
    OR proof.invalidated_at IS NOT NULL OR proof.expires_at<=effect_at
    OR (action='revoke' AND proof.revoked_at IS NOT NULL AND proof.reinstated_at IS NULL)
    OR (action='reinstate' AND (proof.revoked_at IS NULL OR proof.reinstated_at IS NOT NULL
      OR NOT EXISTS (SELECT FROM ibeseech.verification_trusted_issuers i
        WHERE i.environment=env AND i.id=proof.trusted_issuer_id AND i.active)))
  THEN RETURN '{"outcome":"conflict"}'; END IF;

  IF action='revoke' THEN
    UPDATE ibeseech.discovery_verification_evidence SET revoked_at=effect_at,reinstated_at=NULL,
      invalidated_at=CASE WHEN reason='invalid_evidence' THEN effect_at END,
      revoked_by=actor,revocation_requires_independent_review=needs_independent_review,
      decision_version=expected_version+1 WHERE id=evidence_id;
  ELSE
    UPDATE ibeseech.discovery_verification_evidence SET reinstated_at=effect_at,
      decision_version=expected_version+1 WHERE id=evidence_id;
  END IF;
  result:=jsonb_build_object('outcome','ok','id',evidence_id,'version',expected_version+1);
  INSERT INTO ibeseech.verification_decision_requests VALUES (env,request,request_hash,result);
  PERFORM ibeseech.authorization_append_audit(env,actor,case_row.owner_account_id,case_id,
    'verification.'||action,'allowed',
    jsonb_build_object('evidence',evidence_id,'version',expected_version),
    jsonb_build_object('evidence',evidence_id,'version',expected_version+1,'reason',reason,
      'independentReviewer',reviewer));
  RETURN result;
END
$$;

CREATE FUNCTION ibeseech.verification_publish_policy(
  env text, session_digest text, expected_revision integer, photo integer, identity integer,
  restore_revision integer, request uuid
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  live ibeseech.staff_sessions;
  actor ibeseech.authorization_staff;
  policy ibeseech.verification_policy_versions;
  restored ibeseech.verification_policy_versions;
  request_hash bytea;
  result jsonb;
BEGIN
  IF env IS NULL OR env NOT IN ('local','development','staging','production') OR request IS NULL
    OR expected_revision IS NULL OR (restore_revision IS NULL AND num_nonnulls(photo,identity)<>2)
    OR (restore_revision IS NOT NULL AND num_nonnulls(photo,identity)<>0)
  THEN RETURN '{"outcome":"invalid"}'; END IF;
  PERFORM ibeseech.authorization_lock(env);
  live:=ibeseech.staff_live_session(env,session_digest);
  actor:=ibeseech.authorization_actor(env,live.context_id);
  IF actor.primary_role IS DISTINCT FROM 'founder'
    OR NOT coalesce(ibeseech.authorization_recent(env,live.context_id),false)
  THEN RETURN '{"outcome":"denied"}'; END IF;
  request_hash:=sha256(convert_to(jsonb_build_array('policy',actor.id,expected_revision,photo,identity,restore_revision)::text,'UTF8'));
  result:=ibeseech.verification_replay(env,request,request_hash);
  IF result IS NOT NULL THEN RETURN result; END IF;
  policy:=ibeseech.verification_policy_current(env);
  IF policy.revision IS DISTINCT FROM expected_revision THEN RETURN '{"outcome":"conflict"}'; END IF;

  IF restore_revision IS NOT NULL THEN
    SELECT * INTO restored FROM ibeseech.verification_policy_versions WHERE environment=env AND revision=restore_revision;
    IF restored.revision IS NULL THEN RETURN '{"outcome":"invalid"}'; END IF;
    photo:=restored.photo_months;
    identity:=restored.identity_months;
  END IF;
  IF NOT EXISTS (SELECT FROM ibeseech.verification_validity_options
    WHERE photo_months=photo AND identity_months=identity)
  THEN RETURN '{"outcome":"invalid"}'; END IF;

  INSERT INTO ibeseech.verification_policy_versions(environment,revision,photo_months,identity_months,restored_from)
    VALUES (env,expected_revision+1,photo,identity,restore_revision);
  result:=jsonb_build_object('outcome','ok','revision',expected_revision+1);
  INSERT INTO ibeseech.verification_decision_requests VALUES (env,request,request_hash,result);
  PERFORM ibeseech.authorization_append_audit(env,actor.id,NULL,live.context_id,
    CASE WHEN restore_revision IS NULL THEN 'verification.policy.publish' ELSE 'verification.policy.rollback' END,
    'allowed',jsonb_build_object('revision',expected_revision),
    jsonb_build_object('revision',expected_revision+1,'restoredFrom',restore_revision));
  RETURN result;
END
$$;

-- No member or staff runtime operation is added here. A future reviewed gateway
-- must bind the actor, session and case to any exposed command.
DO $acl$
DECLARE routine record;
BEGIN
  FOR routine IN SELECT p.oid::regprocedure AS signature FROM pg_proc p
    JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='ibeseech' AND starts_with(p.proname,'verification_')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime',routine.signature);
  END LOOP;
END
$acl$;

COMMIT;
