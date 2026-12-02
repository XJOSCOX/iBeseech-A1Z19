BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN RAISE EXCEPTION 'Discovery management requires the dedicated migrator' USING ERRCODE='42501'; END IF;
END
$owner$;

INSERT INTO ibeseech.authorization_capabilities(id,enabled,eligible_roles,recent_auth,delegable,package_allowed)
VALUES ('discovery.configuration.view',true,ARRAY['founder','administrator'],true,false,false),
       ('discovery.configuration.edit',true,ARRAY['founder','administrator'],true,false,false),
       ('discovery.configuration.publish',true,ARRAY['founder'],true,false,false),
       ('discovery.development.evidence',true,ARRAY['founder'],true,false,false);

CREATE FUNCTION ibeseech.discovery_same_keys(left_object jsonb,right_object jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE WHEN jsonb_typeof(left_object)='object' AND jsonb_typeof(right_object)='object'
    THEN (SELECT array_agg(key ORDER BY key) FROM jsonb_object_keys(left_object) key)
      IS NOT DISTINCT FROM
      (SELECT array_agg(key ORDER BY key) FROM jsonb_object_keys(right_object) key)
    ELSE false END
$$;
REVOKE ALL ON FUNCTION ibeseech.discovery_same_keys(jsonb,jsonb)
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;

CREATE FUNCTION ibeseech.discovery_policy_errors(proposed jsonb) RETURNS text[]
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  baseline jsonb := ibeseech.discovery_policy(1);
  errors text[] := '{}'::text[];
  weights jsonb;
  field jsonb;
  source jsonb;
  choice jsonb;
  ids text[] := '{}'::text[];
  value_id text;
  bands integer[] := '{}'::integer[];
  band integer;
  key_name text;
BEGIN
  IF proposed IS NULL OR jsonb_typeof(proposed)<>'object'
    OR octet_length(proposed::text)>30000 THEN RETURN ARRAY['settings']; END IF;
  IF NOT ibeseech.discovery_same_keys(proposed,baseline)
    OR (proposed->>'status' IS DISTINCT FROM 'enabled'
      AND proposed->>'status' IS DISTINCT FROM 'disabled')
    OR proposed->'algorithmVersion' IS DISTINCT FROM baseline->'algorithmVersion'
    OR NOT ibeseech.discovery_same_keys(proposed->'queryBudget',baseline->'queryBudget')
    OR NOT ibeseech.discovery_same_keys(proposed->'ranking',baseline->'ranking')
    OR NOT ibeseech.discovery_same_keys(proposed->'distance',baseline->'distance')
    OR NOT ibeseech.discovery_same_keys(proposed->'paging',baseline->'paging')
    OR NOT ibeseech.discovery_same_keys(proposed->'fairExposure',baseline->'fairExposure')
    OR NOT ibeseech.discovery_same_keys(proposed->'location',baseline->'location')
    OR NOT ibeseech.discovery_same_keys(proposed #> '{location,maxSelected}',baseline #> '{location,maxSelected}')
    OR NOT ibeseech.discovery_same_keys(proposed->'savedFilters',baseline->'savedFilters')
    OR NOT ibeseech.discovery_same_keys(proposed->'profile',baseline->'profile')
    THEN errors:=array_append(errors,'protected'); END IF;
  weights:=proposed #> '{ranking,weights}';
  IF NOT ibeseech.discovery_same_keys(weights,baseline #> '{ranking,weights}')
    THEN errors:=array_append(errors,'ranking');
  ELSE
    FOR key_name IN SELECT key FROM jsonb_object_keys(weights) key LOOP
      IF weights->>key_name !~ '^[0-9]{1,3}$' OR (weights->>key_name)::integer>100
        THEN errors:=array_append(errors,'ranking'); EXIT; END IF;
    END LOOP;
    IF (SELECT sum(value::integer) FROM jsonb_each_text(weights))<>100
      THEN errors:=array_append(errors,'ranking'); END IF;
    IF coalesce((weights->>'fairExposure')::integer,0)<1
      THEN errors:=array_append(errors,'ranking'); END IF;
  END IF;
  IF jsonb_typeof(proposed #> '{distance,bandsMiles}') IS DISTINCT FROM 'array'
    THEN errors:=array_append(errors,'distance');
  ELSE
    IF jsonb_array_length(proposed #> '{distance,bandsMiles}') NOT BETWEEN 1 AND 6
      THEN errors:=array_append(errors,'distance'); END IF;
    FOR value_id IN SELECT jsonb_array_elements_text(proposed #> '{distance,bandsMiles}') LOOP
      IF value_id !~ '^[0-9]{1,3}$' THEN errors:=array_append(errors,'distance'); EXIT; END IF;
      band:=value_id::integer;
      IF band<>ALL(ARRAY[5,10,25,50,100,200]) OR band=ANY(bands)
        OR (cardinality(bands)>0 AND band<=bands[cardinality(bands)])
        THEN errors:=array_append(errors,'distance'); EXIT; END IF;
      bands:=array_append(bands,band);
    END LOOP;
  END IF;
  IF proposed #>> '{distance,disclosureEpochHours}' IS NULL
    OR proposed #>> '{distance,disclosureEpochHours}' !~ '^[0-9]{2,3}$'
    OR (proposed #>> '{distance,disclosureEpochHours}')::integer NOT BETWEEN 24 AND 168
    THEN errors:=array_append(errors,'distance'); END IF;
  IF proposed #>> '{paging,defaultSize}' IS NULL
    OR proposed #>> '{paging,maxSize}' IS NULL
    OR proposed #>> '{paging,defaultSize}' !~ '^[0-9]{1,2}$'
    OR proposed #>> '{paging,maxSize}' !~ '^[0-9]{1,2}$'
    OR (proposed #>> '{paging,defaultSize}')::integer NOT BETWEEN 1 AND 20
    OR (proposed #>> '{paging,maxSize}')::integer NOT BETWEEN
      (proposed #>> '{paging,defaultSize}')::integer AND 20
    THEN errors:=array_append(errors,'paging'); END IF;
  IF proposed #>> '{fairExposure,windowHours}' IS NULL
    OR proposed #>> '{fairExposure,perCandidateCap}' IS NULL
    OR proposed #>> '{fairExposure,windowHours}' !~ '^[0-9]{1,3}$'
    OR proposed #>> '{fairExposure,perCandidateCap}' !~ '^[0-9]{1,2}$'
    OR (proposed #>> '{fairExposure,windowHours}')::integer NOT BETWEEN 1 AND 168
    OR (proposed #>> '{fairExposure,perCandidateCap}')::integer NOT BETWEEN 1 AND 20
    THEN errors:=array_append(errors,'fairExposure'); END IF;
  IF proposed #>> '{queryBudget,windowSeconds}' IS NULL
    OR proposed #>> '{queryBudget,maxRequests}' IS NULL
    OR proposed #>> '{queryBudget,maxLocationChanges}' IS NULL
    OR proposed #>> '{queryBudget,windowSeconds}' !~ '^[0-9]{2,4}$'
    OR proposed #>> '{queryBudget,maxRequests}' !~ '^[0-9]{1,4}$'
    OR proposed #>> '{queryBudget,maxLocationChanges}' !~ '^[0-9]{1,2}$'
    OR (proposed #>> '{queryBudget,windowSeconds}')::integer NOT BETWEEN 30 AND 3600
    OR (proposed #>> '{queryBudget,maxRequests}')::integer NOT BETWEEN 1 AND 1000
    OR (proposed #>> '{queryBudget,maxLocationChanges}')::integer NOT BETWEEN 1 AND 20
    THEN errors:=array_append(errors,'queryBudget'); END IF;
  IF proposed #>> '{location,maxSelected,free}' IS DISTINCT FROM '0'
    OR proposed #>> '{location,maxSelected,gold}' IS DISTINCT FROM '1'
    OR proposed #>> '{location,maxSelected,platinum}' IS NULL
    OR proposed #>> '{location,maxSelected,platinum}' !~ '^[0-9]{1,2}$'
    OR (proposed #>> '{location,maxSelected,platinum}')::integer NOT BETWEEN 2 AND 10
    THEN errors:=array_append(errors,'location'); END IF;
  IF jsonb_typeof(proposed->'filters') IS DISTINCT FROM 'array'
    THEN errors:=array_append(errors,'filters');
  ELSE
    IF jsonb_array_length(proposed->'filters')<>jsonb_array_length(baseline->'filters')
      THEN errors:=array_append(errors,'filters'); END IF;
    FOR field IN SELECT value FROM jsonb_array_elements(proposed->'filters') LOOP
      value_id:=field->>'filterId';
      SELECT value INTO source FROM jsonb_array_elements(baseline->'filters')
        WHERE value->>'filterId'=value_id LIMIT 1;
      IF source IS NULL OR value_id=ANY(ids) OR jsonb_typeof(field)<>'object'
        OR NOT ibeseech.discovery_same_keys(field,source)
        OR field->>'valueType' IS DISTINCT FROM source->>'valueType'
        OR jsonb_typeof(field->'enabled')<>'boolean'
        OR jsonb_typeof(field->'allowedTiers')<>'array'
        OR jsonb_typeof(field->'allowedValues')<>'array'
        OR field->>'selectionLimit' IS NULL
        OR field->>'selectionLimit' !~ '^[0-9]{1,2}$'
        OR (field->>'selectionLimit')::integer NOT BETWEEN 1 AND 20
        THEN errors:=array_append(errors,'filters'); EXIT; END IF;
      ids:=array_append(ids,value_id);
      IF jsonb_array_length(field->'allowedTiers')=0 OR EXISTS (
        SELECT FROM jsonb_array_elements_text(field->'allowedTiers') tier
        WHERE NOT (source->'allowedTiers' ? tier)
      ) OR (SELECT count(*) FROM jsonb_array_elements_text(field->'allowedTiers'))
          <> (SELECT count(DISTINCT tier) FROM jsonb_array_elements_text(field->'allowedTiers') tier)
        THEN errors:=array_append(errors,'filters'); EXIT; END IF;
      FOR choice IN SELECT value FROM jsonb_array_elements(field->'allowedValues') LOOP
        IF jsonb_typeof(choice)<>'string' OR NOT (source->'allowedValues' ? (choice #>> '{}'))
          THEN errors:=array_append(errors,'filters'); EXIT; END IF;
      END LOOP;
      IF (SELECT count(*) FROM jsonb_array_elements_text(field->'allowedValues')) <>
        (SELECT count(DISTINCT value) FROM jsonb_array_elements_text(field->'allowedValues') value)
        THEN errors:=array_append(errors,'filters'); EXIT; END IF;
      IF field->'enabled'='true'::jsonb AND jsonb_array_length(field->'allowedValues')=0
        AND value_id NOT IN ('age','distance','minimumPhotos','identityVerified','hasBiography','height','recentlyActive')
        THEN errors:=array_append(errors,'filters'); EXIT; END IF;
      source:=NULL;
    END LOOP;
  END IF;
  IF jsonb_typeof(proposed #> '{profile,allowedFieldOrder}') IS DISTINCT FROM 'array' OR
    (SELECT array_agg(value ORDER BY value) FROM jsonb_array_elements_text(
      CASE WHEN jsonb_typeof(proposed #> '{profile,allowedFieldOrder}')='array'
        THEN proposed #> '{profile,allowedFieldOrder}' ELSE '[]'::jsonb END) value)
      IS DISTINCT FROM
    (SELECT array_agg(value ORDER BY value) FROM jsonb_array_elements_text(baseline #> '{profile,allowedFieldOrder}') value)
    THEN errors:=array_append(errors,'profile'); END IF;
  IF jsonb_typeof(proposed->'highlights') IS DISTINCT FROM 'array' OR EXISTS (
    SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(proposed->'highlights')='array'
      THEN proposed->'highlights' ELSE '[]'::jsonb END) h
    WHERE h->>'templateId' NOT IN ('sharedInterests','sharedIntentions')
       OR h->'visibleFieldIds' IS DISTINCT FROM
          CASE h->>'templateId' WHEN 'sharedInterests' THEN '["interests"]'::jsonb
            ELSE '["relationshipIntentions"]'::jsonb END
  ) OR (SELECT count(*) FROM jsonb_array_elements(CASE
      WHEN jsonb_typeof(proposed->'highlights')='array' THEN proposed->'highlights'
      ELSE '[]'::jsonb END)) <>
    (SELECT count(DISTINCT h->>'templateId') FROM jsonb_array_elements(CASE
      WHEN jsonb_typeof(proposed->'highlights')='array' THEN proposed->'highlights'
      ELSE '[]'::jsonb END) h)
    THEN errors:=array_append(errors,'highlights'); END IF;
  IF proposed #>> '{savedFilters,free}' IS DISTINCT FROM '0'
    OR proposed #>> '{savedFilters,gold}' IS NULL
    OR proposed #>> '{savedFilters,platinum}' IS NULL
    OR proposed #>> '{savedFilters,gold}' !~ '^[0-9]{1,2}$'
    OR proposed #>> '{savedFilters,platinum}' !~ '^[0-9]{1,2}$'
    OR (proposed #>> '{savedFilters,gold}')::integer NOT BETWEEN 0 AND 10
    OR (proposed #>> '{savedFilters,platinum}')::integer NOT BETWEEN 0 AND 10
    THEN errors:=array_append(errors,'savedFilters'); END IF;
  RETURN (SELECT coalesce(array_agg(DISTINCT error ORDER BY error),'{}'::text[]) FROM unnest(errors) error);
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range OR division_by_zero
  THEN RETURN ARRAY['settings'];
END
$$;
REVOKE ALL ON FUNCTION ibeseech.discovery_policy_errors(jsonb)
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;

CREATE FUNCTION ibeseech.staff_discovery_configuration_api(
  env text, session_digest text, operation text, input jsonb
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  active_session ibeseech.staff_sessions;
  actor ibeseech.authorization_staff;
  draft ibeseech.discovery_policy_draft;
  source ibeseech.discovery_policy_versions;
  applied ibeseech.discovery_policy_versions;
  current_revision integer;
  proposed jsonb;
  errors text[];
  reason text;
  target uuid;
  target_level text;
  target_tier text;
  expiry timestamptz;
  denied constant jsonb := '{"ok":false}';
BEGIN
  IF env NOT IN ('local','development') OR jsonb_typeof(input)<>'object'
    OR octet_length(input::text)>31000 THEN RETURN denied; END IF;
  PERFORM ibeseech.authorization_lock(env);
  active_session:=ibeseech.staff_live_session(env,session_digest);
  actor:=ibeseech.authorization_actor(env,active_session.context_id);
  IF actor.id IS NULL OR NOT ibeseech.admin_has(actor,'discovery.configuration.view','global',NULL)
    THEN RETURN denied; END IF;
  IF operation IN ('discovery.publish','discovery.rollback','discovery.attest',
      'discovery.entitle','discovery.revokeEvidence')
    AND NOT coalesce(ibeseech.authorization_recent(env,active_session.context_id),false)
    THEN RETURN '{"ok":false,"error":"recent_mfa_required"}'; END IF;
  IF operation IN ('discovery.publish','discovery.rollback') THEN
    PERFORM pg_advisory_xact_lock(61924,3);
  END IF;
  current_revision:=ibeseech.discovery_policy_current();
  SELECT * INTO draft FROM ibeseech.discovery_policy_draft WHERE singleton;
  IF operation='discovery.state' THEN
    RETURN jsonb_build_object('ok',true,'revision',current_revision,
      'published',ibeseech.discovery_policy(current_revision),'draft',to_jsonb(draft),
      'supported',ibeseech.discovery_policy(1),
      'canEdit',ibeseech.admin_has(actor,'discovery.configuration.edit','global',NULL),
      'canPublish',ibeseech.admin_has(actor,'discovery.configuration.publish','global',NULL),
      'canAttest',ibeseech.admin_has(actor,'discovery.development.evidence','global',NULL));
  END IF;
  IF operation='discovery.history' THEN
    RETURN jsonb_build_object('ok',true,'versions',coalesce((
      SELECT jsonb_agg(to_jsonb(v)-'settings' ORDER BY v.revision DESC)
      FROM (SELECT * FROM ibeseech.discovery_policy_versions
        WHERE revision<coalesce((input->>'before')::integer,2147483647)
        ORDER BY revision DESC LIMIT 50) v),'[]'::jsonb));
  END IF;
  IF operation='discovery.preview' THEN
    SELECT * INTO source FROM ibeseech.discovery_policy_versions
      WHERE revision=(input->>'restore')::integer;
    proposed:=coalesce(input->'settings',source.settings,draft.settings);
    RETURN jsonb_build_object('ok',true,'revision',current_revision,'settings',proposed,
      'errors',to_jsonb(ibeseech.discovery_policy_errors(proposed)));
  END IF;
  IF operation='discovery.evidence' THEN
    IF actor.primary_role<>'founder' OR
      NOT ibeseech.admin_has(actor,'discovery.development.evidence','global',NULL)
      THEN RETURN denied; END IF;
    RETURN jsonb_build_object('ok',true,'rows',coalesce((
      SELECT jsonb_agg(entry ORDER BY entry->>'issuedAt' DESC)
      FROM (SELECT entry FROM (
        SELECT jsonb_build_object('id',id,'accountId',account_id,'kind','photo',
          'value',level,'issuedAt',issued_at,'expiresAt',expires_at) entry
        FROM ibeseech.discovery_verification_evidence
        WHERE environment=env AND issuer='development_attestation'
          AND revoked_at IS NULL AND expires_at>statement_timestamp()
        UNION ALL
        SELECT jsonb_build_object('id',id,'accountId',account_id,'kind','entitlement',
          'value',tier,'issuedAt',issued_at,'expiresAt',expires_at) entry
        FROM ibeseech.discovery_entitlement_evidence
        WHERE environment=env AND issuer='development_attestation'
          AND revoked_at IS NULL AND expires_at>statement_timestamp()
      ) all_evidence ORDER BY (entry->>'issuedAt') DESC LIMIT 50
      ) recent),'[]'::jsonb));
  END IF;
  IF operation='discovery.revokeEvidence' THEN
    IF actor.primary_role<>'founder' OR
      NOT ibeseech.admin_has(actor,'discovery.development.evidence','global',NULL)
      THEN RETURN denied; END IF;
    target:=(input->>'evidenceId')::uuid;
    IF input->>'kind'='photo' THEN
      UPDATE ibeseech.discovery_verification_evidence
        SET revoked_at=statement_timestamp()
        WHERE id=target AND environment=env AND issuer='development_attestation'
          AND revoked_at IS NULL RETURNING account_id INTO target;
    ELSIF input->>'kind'='entitlement' THEN
      UPDATE ibeseech.discovery_entitlement_evidence
        SET revoked_at=statement_timestamp()
        WHERE id=target AND environment=env AND issuer='development_attestation'
          AND revoked_at IS NULL RETURNING account_id INTO target;
    ELSE RETURN denied; END IF;
    IF NOT FOUND THEN RETURN denied; END IF;
    PERFORM ibeseech.authorization_append_audit(env,actor.id,target,active_session.context_id,
      operation,'allowed',NULL,jsonb_build_object('kind',input->>'kind'));
    RETURN '{"ok":true}';
  END IF;
  IF operation IN ('discovery.attest','discovery.entitle') THEN
    IF actor.primary_role<>'founder'
      OR NOT ibeseech.admin_has(actor,'discovery.development.evidence','global',NULL)
      OR input->>'accountId' IS NULL OR input->>'expiresAt' IS NULL
      THEN RETURN denied; END IF;
    target:=(input->>'accountId')::uuid;
    expiry:=(input->>'expiresAt')::timestamptz;
    IF expiry NOT BETWEEN statement_timestamp()+interval '1 hour'
      AND statement_timestamp()+interval '90 days'
      OR NOT EXISTS (SELECT FROM ibeseech.accounts WHERE id=target AND lifecycle='ACTIVE')
      THEN RETURN denied; END IF;
    IF operation='discovery.attest' THEN
      target_level:=input->>'level';
      IF target_level<>'photo' THEN RETURN denied; END IF;
      INSERT INTO ibeseech.discovery_verification_evidence(account_id,environment,level,issuer,expires_at)
        VALUES(target,env,target_level,'development_attestation',expiry);
    ELSE
      target_tier:=input->>'tier';
      IF target_tier NOT IN ('free','gold','platinum') THEN RETURN denied; END IF;
      INSERT INTO ibeseech.discovery_entitlement_evidence(account_id,environment,tier,issuer,expires_at)
        VALUES(target,env,target_tier,'development_attestation',expiry);
    END IF;
    PERFORM ibeseech.authorization_append_audit(env,actor.id,target,active_session.context_id,
      operation,'allowed',NULL,jsonb_build_object('environment',env,'level',target_level,
      'tier',target_tier,'expiresAt',expiry));
    RETURN '{"ok":true}';
  END IF;
  IF input->>'revision' IS DISTINCT FROM current_revision::text
    THEN RETURN '{"ok":false,"error":"conflict"}'; END IF;
  IF operation='discovery.save' THEN
    IF NOT ibeseech.admin_has(actor,'discovery.configuration.edit','global',NULL)
      THEN RETURN denied; END IF;
    IF input->>'draftId' IS DISTINCT FROM draft.id::text
      OR input->>'generation' IS DISTINCT FROM draft.generation::text
      THEN RETURN '{"ok":false,"error":"conflict"}'; END IF;
    errors:=ibeseech.discovery_policy_errors(input->'settings');
    IF cardinality(errors)>0 THEN RETURN jsonb_build_object('ok',false,'errors',errors); END IF;
    INSERT INTO ibeseech.discovery_policy_draft(base_revision,generation,settings,changed_by)
      VALUES(current_revision,1,input->'settings',actor.id)
      ON CONFLICT (singleton) DO UPDATE SET base_revision=excluded.base_revision,
        generation=discovery_policy_draft.generation+1,
        settings=excluded.settings,changed_by=excluded.changed_by
      RETURNING * INTO draft;
    PERFORM ibeseech.authorization_append_audit(env,actor.id,draft.id,active_session.context_id,
      operation,'allowed',NULL,jsonb_build_object('revision',current_revision,'generation',draft.generation));
    RETURN jsonb_build_object('ok',true,'draft',to_jsonb(draft));
  END IF;
  IF operation NOT IN ('discovery.publish','discovery.rollback')
    OR actor.primary_role<>'founder'
    OR NOT ibeseech.admin_has(actor,'discovery.configuration.publish','global',NULL)
    THEN RETURN denied; END IF;
  reason:=btrim(input->>'reason');
  IF reason IS NULL OR char_length(reason) NOT BETWEEN 1 AND 200 OR reason ~ '[[:cntrl:]]'
    THEN RETURN denied; END IF;
  IF operation='discovery.publish' THEN
    IF draft.id IS NULL OR input->>'draftId' IS DISTINCT FROM draft.id::text
      OR input->>'generation' IS DISTINCT FROM draft.generation::text
      OR draft.base_revision<>current_revision THEN RETURN '{"ok":false,"error":"conflict"}'; END IF;
    proposed:=draft.settings;
  ELSE
    SELECT * INTO source FROM ibeseech.discovery_policy_versions WHERE revision=(input->>'restore')::integer;
    IF source.revision IS NULL OR source.revision=current_revision THEN RETURN denied; END IF;
    proposed:=source.settings;
  END IF;
  errors:=ibeseech.discovery_policy_errors(proposed);
  IF cardinality(errors)>0 THEN RETURN jsonb_build_object('ok',false,'errors',errors); END IF;
  INSERT INTO ibeseech.discovery_policy_versions(settings,previous_revision,restored_from,published_by,reason)
    VALUES(proposed,current_revision,source.revision,actor.id,reason) RETURNING * INTO applied;
  UPDATE ibeseech.discovery_policy_versions
    SET settings=jsonb_set(settings,'{revision}',to_jsonb(applied.revision))
    WHERE revision=applied.revision;
  UPDATE ibeseech.discovery_policy_head SET revision=applied.revision WHERE singleton;
  IF operation='discovery.publish' THEN DELETE FROM ibeseech.discovery_policy_draft WHERE singleton; END IF;
  PERFORM ibeseech.authorization_append_audit(env,actor.id,applied.id,active_session.context_id,
    operation,'allowed',jsonb_build_object('revision',current_revision),
    jsonb_build_object('revision',applied.revision,'restoredFrom',source.revision,'reason',reason));
  RETURN jsonb_build_object('ok',true,'revision',applied.revision);
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range OR datetime_field_overflow
  THEN RETURN denied;
END
$$;
REVOKE ALL ON FUNCTION ibeseech.staff_discovery_configuration_api(text,text,text,jsonb)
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
      'mfa.renew.lookup','mfa.renew.complete','staff.directory','member.identity','discovery') THEN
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
    WHEN 'member.identity' THEN
      IF live.context_id IS NULL THEN RETURN denied; END IF;
      RETURN ibeseech.staff_member_identity(live,(args->>'id')::uuid,args->>'issuer');
    WHEN 'member' THEN RETURN ibeseech.staff_member_profile_admin_api(env,args->>'session',args->>'action',args->'input',
      (args->>'maximum')::bigint,(args->>'available')::boolean);
    WHEN 'discovery' THEN
      RETURN ibeseech.staff_discovery_configuration_api(env,args->>'session',args->>'action',args->'input');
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
