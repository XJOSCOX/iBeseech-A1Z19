BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN RAISE EXCEPTION 'Market Management requires the dedicated migrator' USING ERRCODE='42501'; END IF;
END
$owner$;

UPDATE ibeseech.authorization_capabilities SET enabled=true
WHERE id IN ('market.config.draft','market.activation.publish');

CREATE TABLE ibeseech.market_publications (
  environment text NOT NULL CHECK (environment IN ('local','development','staging','production')),
  revision integer NOT NULL CHECK (revision>=0),
  active_countries text[] NOT NULL,
  action text NOT NULL CHECK (action IN ('baseline','publish','rollback')),
  source_revision integer,
  recorded_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (environment,revision)
);
CREATE TABLE ibeseech.market_drafts (
  environment text PRIMARY KEY CHECK (environment IN ('local','development','staging','production')),
  base_revision integer NOT NULL,
  token uuid NOT NULL,
  catalog text NOT NULL REFERENCES ibeseech.location_catalog(version),
  base_countries text[] NOT NULL,
  active_countries text[] NOT NULL
);

DO $access$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['market_publications','market_drafts'] LOOP
    EXECUTE format('ALTER TABLE ibeseech.%I ENABLE ROW LEVEL SECURITY',relation);
    EXECUTE format('ALTER TABLE ibeseech.%I FORCE ROW LEVEL SECURITY',relation);
    EXECUTE format('REVOKE ALL ON ibeseech.%I FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime',relation);
    EXECUTE format('CREATE POLICY market_owner ON ibeseech.%I TO ibeseech_migrator USING (true) WITH CHECK (true)',relation);
  END LOOP;
END
$access$;

CREATE FUNCTION ibeseech.staff_market_configuration(
  env text, session_digest text, operation text, input jsonb
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  active_session ibeseech.staff_sessions;
  actor ibeseech.authorization_staff;
  draft ibeseech.market_drafts;
  published_revision integer;
  active text[];
  supported text[];
  proposed text[];
  catalog text;
  restore_revision integer;
  can_edit boolean;
  can_publish boolean;
  approval text;
  reason text;
  token uuid;
  changes jsonb;
  denied constant jsonb:='{"ok":false}';
  conflict constant jsonb:='{"ok":false,"error":"conflict"}';
BEGIN
  -- The existing staff gateway is enabled only in Local and Development.
  -- Production readiness and activation authority retain separate gates.
  IF env NOT IN ('local','development') OR jsonb_typeof(input) IS DISTINCT FROM 'object'
    OR octet_length(input::text)>8192 THEN RETURN denied; END IF;
  PERFORM ibeseech.authorization_lock(env);
  active_session:=ibeseech.staff_live_session(env,session_digest);
  actor:=ibeseech.authorization_actor(env,active_session.context_id);
  can_edit:=ibeseech.admin_has(actor,'market.config.draft','global',NULL);
  can_publish:=actor.id IS NOT NULL AND actor.primary_role='founder'
    AND ibeseech.admin_has(actor,'market.activation.publish','global',NULL);
  IF NOT (can_edit OR can_publish) THEN RETURN denied; END IF;
  IF operation='market.access' THEN RETURN '{"ok":true}'; END IF;

  IF operation IN ('market.save','market.publish','market.rollback') THEN
    LOCK TABLE ibeseech.location_catalog IN SHARE MODE;
  END IF;
  IF operation IN ('market.publish','market.rollback') THEN
    LOCK TABLE ibeseech.discovery_active_markets IN SHARE ROW EXCLUSIVE MODE;
  END IF;
  SELECT cat.version INTO catalog FROM ibeseech.location_catalog cat WHERE cat.active;
  SELECT coalesce(array_agg(code ORDER BY code),'{}') INTO supported
  FROM (SELECT DISTINCT split_part(market_code,'-',1) AS code
    FROM ibeseech.location_market_reference WHERE version=catalog) countries;
  SELECT coalesce(array_agg(country_code ORDER BY country_code),'{}') INTO active
  FROM ibeseech.discovery_active_markets WHERE environment=env;
  SELECT coalesce(max(v.revision),0) INTO published_revision FROM ibeseech.market_publications v WHERE v.environment=env;
  SELECT * INTO draft FROM ibeseech.market_drafts d WHERE d.environment=env;

  IF operation IN ('market.state','market.preview','market.rollbackPreview') THEN
    -- Bucket durable, explicitly confirmed Home countries only. Zero and
    -- small cells are indistinguishable. No device or remote locations enter.
    WITH home_counts AS (
      SELECT split_part(s.home_market,'-',1) AS code, count(*) AS members
      FROM ibeseech.member_location_state s
      JOIN ibeseech.member_profiles p ON p.id=s.profile_id
      JOIN ibeseech.accounts a ON a.id=p.account_id
      WHERE s.home_market IS NOT NULL AND a.lifecycle='ACTIVE'
        AND ibeseech.verification_account_in_environment(env,a.id)
      GROUP BY 1
    ), countries AS (
      SELECT DISTINCT unnest(supported || active) AS code
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object('code',c.code,'active',c.code=ANY(active),
      'supported',c.code=ANY(supported),
      'homeMembersFloor',CASE WHEN h.members>=5 THEN (h.members/5)*5 END) ORDER BY c.code),'[]'::jsonb)
    INTO changes FROM countries c LEFT JOIN home_counts h USING (code);
  END IF;
  IF operation='market.state' THEN
    RETURN jsonb_build_object('ok',true,'environment',env,'revision',published_revision,'catalog',catalog,
      'countries',changes,'canEdit',can_edit,'canPublish',can_publish,
      'draft',CASE WHEN draft.token IS NOT NULL THEN jsonb_build_object('token',draft.token,
        'baseRevision',draft.base_revision,'catalog',draft.catalog,'active',draft.active_countries,
        'stale',draft.base_revision<>published_revision OR draft.catalog IS DISTINCT FROM catalog OR draft.base_countries<>active) END);
  ELSIF operation='market.history' THEN
    RETURN jsonb_build_object('ok',true,'versions',coalesce((SELECT jsonb_agg(to_jsonb(v) ORDER BY v.revision DESC)
      FROM (SELECT h.revision,h.action,h.recorded_at,h.source_revision
        FROM ibeseech.market_publications h WHERE h.environment=env
          AND (NOT (input ? 'before') OR h.revision<(input->>'before')::integer)
        ORDER BY h.revision DESC LIMIT 30) v),'[]'::jsonb));
  END IF;

  IF catalog IS NULL OR input->'catalog' IS DISTINCT FROM to_jsonb(catalog)
    OR input->'baseRevision' IS DISTINCT FROM to_jsonb(published_revision) THEN RETURN conflict; END IF;
  IF operation IN ('market.save','market.publish','market.rollback') AND
    coalesce(input->'token','null'::jsonb) IS DISTINCT FROM coalesce(to_jsonb(draft.token),'null'::jsonb)
    THEN RETURN conflict; END IF;
  IF operation IN ('market.preview','market.save') THEN
    IF NOT can_edit THEN RETURN denied; END IF;
    IF jsonb_typeof(input->'active') IS DISTINCT FROM 'array'
      OR jsonb_array_length(input->'active')>676 THEN RETURN denied; END IF;
    IF EXISTS (SELECT FROM jsonb_array_elements(input->'active') AS entry(value)
      WHERE jsonb_typeof(value)<>'string' OR (value#>>'{}') !~ '^[A-Z]{2}$') THEN RETURN denied; END IF;
    SELECT coalesce(array_agg(DISTINCT code ORDER BY code),'{}') INTO proposed
      FROM jsonb_array_elements_text(input->'active') AS entry(code);
    IF cardinality(proposed)<>jsonb_array_length(input->'active') THEN RETURN denied; END IF;
  ELSIF operation='market.publish' THEN
    IF draft.token IS NULL OR draft.base_revision<>published_revision OR draft.catalog<>catalog
      OR draft.base_countries<>active THEN RETURN conflict; END IF;
    proposed:=draft.active_countries;
  ELSIF operation IN ('market.rollbackPreview','market.rollback') THEN
    IF NOT can_publish OR jsonb_typeof(input->'restore') IS DISTINCT FROM 'number' THEN RETURN denied; END IF;
    restore_revision:=(input->>'restore')::integer;
    SELECT h.active_countries INTO proposed FROM ibeseech.market_publications h
      WHERE h.environment=env AND h.revision=restore_revision AND h.revision<published_revision;
  ELSE RETURN denied;
  END IF;
  IF proposed IS NULL OR proposed=active OR NOT proposed <@ (supported || active) THEN
    RETURN '{"ok":false,"errors":["Select at least one change and activate only supported countries."]}';
  END IF;
  IF operation IN ('market.preview','market.rollbackPreview') THEN
    RETURN jsonb_build_object('ok',true,'changes',coalesce((SELECT jsonb_agg(c.value ||
      jsonb_build_object('willActivate',(c.value->>'code')=ANY(proposed)) ORDER BY c.value->>'code')
      FROM jsonb_array_elements(changes) c(value)
      WHERE ((c.value->>'code')=ANY(active)) <> ((c.value->>'code')=ANY(proposed))),'[]'::jsonb));
  END IF;
  IF operation='market.save' THEN
    token:=gen_random_uuid();
    INSERT INTO ibeseech.market_drafts(environment,base_revision,token,catalog,base_countries,active_countries)
    VALUES(env,published_revision,token,catalog,active,proposed)
    ON CONFLICT (environment) DO UPDATE SET
      base_revision=excluded.base_revision,token=excluded.token,catalog=excluded.catalog,
      base_countries=excluded.base_countries,active_countries=excluded.active_countries;
    RETURN jsonb_build_object('ok',true,'token',token);
  END IF;

  IF NOT can_publish THEN RETURN denied; END IF;
  IF NOT coalesce(ibeseech.authorization_recent(env,active_session.context_id),false)
    THEN RETURN '{"ok":false,"error":"recent_mfa_required"}'; END IF;
  approval:=btrim(input->>'approval');
  reason:=btrim(input->>'reason');
  IF approval IS NULL OR char_length(approval) NOT BETWEEN 1 AND 200 OR approval ~ '[[:cntrl:]]'
    OR reason IS NULL OR char_length(reason) NOT BETWEEN 1 AND 200 OR reason ~ '[[:cntrl:]]'
    THEN RETURN denied; END IF;
  INSERT INTO ibeseech.market_publications(environment,revision,active_countries,action)
    VALUES(env,0,active,'baseline') ON CONFLICT DO NOTHING;
  DELETE FROM ibeseech.discovery_active_markets m WHERE m.environment=env AND NOT m.country_code=ANY(proposed);
  INSERT INTO ibeseech.discovery_active_markets(environment,country_code)
    SELECT env,code FROM unnest(proposed) AS country(code) WHERE NOT code=ANY(active);
  INSERT INTO ibeseech.market_publications(environment,revision,active_countries,action,source_revision)
    VALUES(env,published_revision+1,proposed,split_part(operation,'.',2),restore_revision);
  DELETE FROM ibeseech.market_drafts d WHERE d.environment=env;
  PERFORM ibeseech.authorization_append_audit(env,actor.id,gen_random_uuid(),active_session.context_id,
    operation,'allowed',jsonb_build_object('revision',published_revision,'activeCountries',active),
    jsonb_build_object('revision',published_revision+1,'activeCountries',proposed,'restoredFrom',restore_revision,
      'reason',reason,'ownerApproval',approval));
  RETURN jsonb_build_object('ok',true,'revision',published_revision+1);
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
  RETURN denied;
END
$$;

ALTER FUNCTION ibeseech.staff_discovery_configuration_api(text,text,text,jsonb)
  RENAME TO staff_discovery_configuration_location;
CREATE FUNCTION ibeseech.staff_discovery_configuration_api(env text, session_digest text, operation text, input jsonb)
RETURNS jsonb LANGUAGE sql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE WHEN operation LIKE 'market.%'
    THEN ibeseech.staff_market_configuration(env,session_digest,operation,input)
    ELSE ibeseech.staff_discovery_configuration_location(env,session_digest,operation,input) END
$$;

REVOKE ALL ON FUNCTION ibeseech.staff_market_configuration(text,text,text,jsonb),
  ibeseech.staff_discovery_configuration_api(text,text,text,jsonb)
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;

COMMIT;
