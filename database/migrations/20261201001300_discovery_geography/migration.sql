BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN RAISE EXCEPTION 'Discovery geography requires the dedicated migrator' USING ERRCODE='42501'; END IF;
END
$owner$;

-- These are search origins, not physical-location evidence. No coordinates or
-- movement history are stored here. City identifiers belong to the active catalog.
CREATE TABLE ibeseech.discovery_selected_locations (
  profile_id uuid NOT NULL REFERENCES ibeseech.member_profiles(id) ON DELETE RESTRICT,
  slot smallint NOT NULL CHECK (slot BETWEEN 1 AND 10),
  version text NOT NULL,
  city_id integer NOT NULL,
  PRIMARY KEY (profile_id,slot),
  UNIQUE (profile_id,version,city_id),
  FOREIGN KEY (version,city_id) REFERENCES ibeseech.location_city_reference(version,geoname_id)
);
CREATE TABLE ibeseech.discovery_location_writes (
  profile_id uuid NOT NULL REFERENCES ibeseech.member_profiles(id) ON DELETE RESTRICT,
  operation_id uuid NOT NULL,
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY (profile_id,operation_id)
);
CREATE TABLE ibeseech.discovery_location_change_budget (
  account_id uuid NOT NULL REFERENCES ibeseech.accounts(id) ON DELETE RESTRICT,
  window_start timestamptz NOT NULL,
  changes integer NOT NULL CHECK (changes>0),
  PRIMARY KEY (account_id,window_start)
);
-- Only a pinned coarse band is stored. A location refresh or a change of search
-- surface cannot yield a finer disclosure within the same policy epoch.
CREATE TABLE ibeseech.discovery_distance_disclosures (
  viewer_id uuid NOT NULL REFERENCES ibeseech.accounts(id) ON DELETE RESTRICT,
  subject_id uuid NOT NULL REFERENCES ibeseech.accounts(id) ON DELETE RESTRICT,
  epoch_start timestamptz NOT NULL,
  band_miles integer NOT NULL CHECK (band_miles IN (5,10,25,50,100,200)),
  PRIMARY KEY (viewer_id,subject_id,epoch_start),
  CHECK (viewer_id<>subject_id)
);

-- Operational authorization is separate from geographic catalog coverage.
-- Only the protected market activation process may provision these records.
CREATE TABLE ibeseech.discovery_active_markets (
  environment text NOT NULL CHECK (environment IN ('local','development','staging','production')),
  country_code text NOT NULL CHECK (country_code ~ '^[A-Z]{2}$'),
  PRIMARY KEY (environment,country_code)
);

DO $access$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['discovery_active_markets','discovery_selected_locations','discovery_location_writes',
    'discovery_location_change_budget','discovery_distance_disclosures'] LOOP
    EXECUTE format('ALTER TABLE ibeseech.%I ENABLE ROW LEVEL SECURITY',relation);
    EXECUTE format('ALTER TABLE ibeseech.%I FORCE ROW LEVEL SECURITY',relation);
    EXECUTE format('REVOKE ALL ON ibeseech.%I FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime',relation);
    EXECUTE format('CREATE POLICY discovery_geo_owner ON ibeseech.%I TO ibeseech_migrator USING (true) WITH CHECK (true)',relation);
  END LOOP;
END
$access$;

CREATE FUNCTION ibeseech.discovery_market_active(request_environment text, market_code text)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT EXISTS (SELECT FROM ibeseech.discovery_active_markets m
    WHERE m.environment=request_environment AND m.country_code=split_part(market_code,'-',1))
$$;
REVOKE ALL ON FUNCTION ibeseech.discovery_market_active(text,text)
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;

-- The verified member session is checked under the existing account lock.
-- Only catalog city IDs are accepted; caller-supplied coordinates never enter.
CREATE FUNCTION ibeseech.discovery_location_set(
  owner_id uuid, session_id uuid, verified_digest text, request_environment text,
  operation_id uuid, city_ids jsonb
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  profile uuid;
  catalog text;
  tier text;
  limit_count integer;
  allowed_changes integer;
  window_seconds integer;
  window_time timestamptz;
  input_count integer;
  unique_count integer;
  current_ids integer[];
  requested_ids integer[];
  fingerprint text;
  previous text;
BEGIN
  IF request_environment NOT IN ('local','development') OR operation_id IS NULL
    OR city_ids IS NULL OR jsonb_typeof(city_ids)<>'array' OR jsonb_array_length(city_ids)>10
    THEN RETURN '{"outcome":"invalid"}'; END IF;
  IF EXISTS (SELECT FROM jsonb_array_elements(city_ids) value
    WHERE jsonb_typeof(value)<>'number' OR value::text !~ '^[1-9][0-9]{0,8}$')
    THEN RETURN '{"outcome":"invalid"}'; END IF;
  PERFORM ibeseech.lock_session_account(owner_id);
  IF NOT EXISTS (
    SELECT FROM ibeseech.account_sessions s
    JOIN ibeseech.provider_identities i ON i.id=s.identity_id AND i.account_id=s.account_id
    CROSS JOIN LATERAL ibeseech.password_account_routing(request_environment,i.issuer,i.subject) r
    WHERE s.id=session_id AND s.account_id=owner_id AND r.account_id=owner_id
      AND r.routing IN ('dashboard_ready','member_eligible') AND s.environment=request_environment
      AND s.state='ACTIVE' AND s.access_digest=verified_digest
      AND least(s.expires_at,s.idle_deadline,s.absolute_deadline)>statement_timestamp()
      AND (s.refresh_until IS NULL OR s.refresh_until>statement_timestamp())
  ) OR NOT ibeseech.discovery_member_eligible(owner_id,request_environment)
    THEN RETURN '{"outcome":"denied"}'; END IF;
  SELECT id INTO profile FROM ibeseech.member_profiles WHERE account_id=owner_id;
  SELECT version INTO catalog FROM ibeseech.location_catalog WHERE active;
  IF catalog IS NULL THEN RETURN '{"outcome":"unavailable"}'; END IF;
  tier := ibeseech.discovery_tier(owner_id,request_environment);
  limit_count := (ibeseech.discovery_policy(ibeseech.discovery_policy_current())
    #>> ARRAY['location','maxSelected',tier])::integer;
  IF tier='free' THEN limit_count:=0; END IF;
  IF tier='gold' THEN limit_count:=least(limit_count,1); END IF;
  IF tier='platinum' THEN limit_count:=least(limit_count,10); END IF;
  input_count := jsonb_array_length(city_ids);
  IF limit_count IS NULL OR input_count>limit_count THEN RETURN '{"outcome":"denied"}'; END IF;
  SELECT count(DISTINCT value::text) INTO unique_count FROM jsonb_array_elements(city_ids) value;
  IF unique_count<>input_count OR (SELECT count(*) FROM ibeseech.location_city_reference c
    JOIN ibeseech.location_market_reference m USING (version,market_code)
    WHERE c.version=catalog AND ibeseech.discovery_market_active(request_environment,c.market_code)
      AND c.geoname_id IN
      (SELECT value::text::integer FROM jsonb_array_elements(city_ids) value))<>input_count
    THEN RETURN '{"outcome":"invalid"}'; END IF;
  SELECT array_agg(value::text::integer ORDER BY ordinality) INTO requested_ids
    FROM jsonb_array_elements(city_ids) WITH ORDINALITY AS chosen(value,ordinality);
  SELECT array_agg(city_id ORDER BY slot) INTO current_ids
    FROM ibeseech.discovery_selected_locations WHERE profile_id=profile AND version=catalog;
  fingerprint := encode(sha256(convert_to(city_ids::text,'UTF8')),'hex');
  SELECT w.fingerprint INTO previous FROM ibeseech.discovery_location_writes w
    WHERE w.profile_id=profile AND w.operation_id=discovery_location_set.operation_id;
  IF previous IS NOT NULL THEN
    RETURN CASE WHEN previous=fingerprint THEN '{"outcome":"ok"}'::jsonb
      ELSE '{"outcome":"conflict"}'::jsonb END;
  END IF;
  IF coalesce(current_ids,'{}'::integer[]) IS DISTINCT FROM coalesce(requested_ids,'{}'::integer[]) THEN
    window_seconds := (ibeseech.discovery_policy(ibeseech.discovery_policy_current())
      #>> '{queryBudget,windowSeconds}')::integer;
    allowed_changes := (ibeseech.discovery_policy(ibeseech.discovery_policy_current())
      #>> '{queryBudget,maxLocationChanges}')::integer;
    IF window_seconds NOT BETWEEN 30 AND 3600 OR allowed_changes NOT BETWEEN 1 AND 20
      THEN RETURN '{"outcome":"unavailable"}'; END IF;
    window_time := to_timestamp(floor(extract(epoch FROM statement_timestamp())/window_seconds)*window_seconds);
    INSERT INTO ibeseech.discovery_location_change_budget(account_id,window_start,changes)
      VALUES(owner_id,window_time,1) ON CONFLICT (account_id,window_start)
      DO UPDATE SET changes=discovery_location_change_budget.changes+1
      WHERE discovery_location_change_budget.changes<allowed_changes;
    IF NOT FOUND THEN RETURN '{"outcome":"rate_limited"}'; END IF;
    DELETE FROM ibeseech.discovery_selected_locations WHERE profile_id=profile;
    INSERT INTO ibeseech.discovery_selected_locations(profile_id,slot,version,city_id)
      SELECT profile,ordinality::smallint,catalog,value::text::integer
      FROM jsonb_array_elements(city_ids) WITH ORDINALITY AS chosen(value,ordinality);
  END IF;
  INSERT INTO ibeseech.discovery_location_writes(profile_id,operation_id,fingerprint)
    VALUES(profile,operation_id,fingerprint);
  RETURN '{"outcome":"ok"}';
END
$$;

CREATE INDEX discovery_city_label_prefix ON ibeseech.location_city_reference
  (lower(label) text_pattern_ops);

CREATE FUNCTION ibeseech.discovery_city_search(
  owner_id uuid, session_id uuid, verified_digest text, request_environment text,
  search_text text
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  found jsonb;
BEGIN
  IF request_environment NOT IN ('local','development') OR search_text IS NULL
    OR char_length(btrim(search_text)) NOT BETWEEN 2 AND 80
    OR search_text ~ '[[:cntrl:]]' OR position('%' IN search_text)>0
    OR position('_' IN search_text)>0 OR position(chr(92) IN search_text)>0
    THEN RETURN '{"outcome":"invalid"}'; END IF;
  IF NOT EXISTS (
    SELECT FROM ibeseech.account_sessions s
    JOIN ibeseech.provider_identities i ON i.id=s.identity_id AND i.account_id=s.account_id
    CROSS JOIN LATERAL ibeseech.password_account_routing(request_environment,i.issuer,i.subject) r
    WHERE s.id=session_id AND s.account_id=owner_id AND r.account_id=owner_id
      AND r.routing IN ('dashboard_ready','member_eligible') AND s.environment=request_environment
      AND s.state='ACTIVE' AND s.access_digest=verified_digest
      AND least(s.expires_at,s.idle_deadline,s.absolute_deadline)>statement_timestamp()
      AND (s.refresh_until IS NULL OR s.refresh_until>statement_timestamp())
  ) OR NOT ibeseech.discovery_member_eligible(owner_id,request_environment)
    OR ibeseech.discovery_tier(owner_id,request_environment)='free'
    THEN RETURN '{"outcome":"denied"}'; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('cityId',city_id,'label',label)
    ORDER BY label),'[]'::jsonb) INTO found FROM (
    SELECT c.geoname_id city_id,c.label
    FROM ibeseech.location_city_reference c
    JOIN ibeseech.location_catalog catalog ON catalog.version=c.version AND catalog.active
    JOIN ibeseech.location_market_reference market
      ON (market.version,market.market_code)=(c.version,c.market_code)
    WHERE ibeseech.discovery_market_active(request_environment,c.market_code)
      AND lower(c.label) LIKE lower(btrim(search_text))||'%'
    ORDER BY c.label,c.geoname_id LIMIT 20
  ) matching;
  RETURN jsonb_build_object('outcome','ok','cities',found);
END
$$;

-- Internal only: the public query function in T004 will recheck session and
-- eligibility, then call this without disclosing points or exact metres.
CREATE FUNCTION ibeseech.discovery_proximity(
  viewer_profile uuid, subject_profile uuid, request_environment text, selected_slot integer
) RETURNS TABLE(within_radius boolean, distance_metres double precision, remote_origin boolean)
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  WITH catalog AS (SELECT version FROM ibeseech.location_catalog WHERE active),
  origins AS (
    SELECT p.id,coalesce(l.precise_point,l.coarse_point,c.center) AS point, c.center, c.market_code
    FROM ibeseech.member_profiles p CROSS JOIN catalog
    JOIN ibeseech.device_dating_location l ON l.profile_id=p.id AND l.version=catalog.version
      AND l.expires_at>statement_timestamp()
    LEFT JOIN ibeseech.location_city_reference c ON (c.version,c.geoname_id)=(l.version,l.city_id)
    WHERE p.id IN (viewer_profile,subject_profile)
  ), selected AS (
    SELECT c.center FROM ibeseech.discovery_selected_locations s
    JOIN ibeseech.location_city_reference c ON (c.version,c.geoname_id)=(s.version,s.city_id)
    JOIN catalog ON catalog.version=s.version
    JOIN ibeseech.member_profiles p ON p.id=s.profile_id
    WHERE s.profile_id=viewer_profile AND s.slot=selected_slot
      AND ibeseech.discovery_market_active(request_environment,c.market_code)
      AND s.slot <= (ibeseech.discovery_policy(ibeseech.discovery_policy_current())
        #>> ARRAY['location','maxSelected',ibeseech.discovery_tier(p.account_id,request_environment)])::integer
      AND ibeseech.discovery_tier(p.account_id,request_environment) IN ('gold','platinum')
  ), points AS (
    SELECT CASE WHEN selected_slot IS NULL THEN (SELECT point FROM origins WHERE id=viewer_profile)
      ELSE (SELECT center FROM selected) END AS viewer,
      (SELECT CASE WHEN selected_slot IS NULL THEN point
        WHEN ibeseech.discovery_market_active(request_environment,market_code) THEN center END
        FROM origins WHERE id=subject_profile) AS subject,
      EXISTS(SELECT FROM selected) AS remote
  ), radius AS (
    SELECT coalesce((v.answers->>'radius')::integer,25) AS viewer_miles,
      coalesce((s.answers->>'radius')::integer,25) AS subject_miles
    FROM ibeseech.dating_preferences v,ibeseech.dating_preferences s
    WHERE v.profile_id=viewer_profile AND s.profile_id=subject_profile
  )
  SELECT coalesce(extensions.st_dwithin(points.viewer,points.subject,
      least(radius.viewer_miles,radius.subject_miles)*1609.344),false),
    extensions.st_distance(points.viewer,points.subject),points.remote
  FROM points,radius
$$;

CREATE FUNCTION ibeseech.discovery_disclosed_band(
  viewer_id uuid, subject_id uuid, distance_metres double precision,
  visible boolean, remote_origin boolean
) RETURNS integer LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  settings jsonb := ibeseech.discovery_policy(ibeseech.discovery_policy_current());
  hours integer := (settings #>> '{distance,disclosureEpochHours}')::integer;
  epoch timestamptz;
  candidate integer;
  pinned integer;
BEGIN
  IF NOT coalesce(visible,false) OR coalesce(remote_origin,true)
    OR distance_metres IS NULL OR distance_metres<0
    OR viewer_id IS NULL OR subject_id IS NULL OR viewer_id=subject_id
    THEN RETURN NULL; END IF;
  IF hours NOT BETWEEN 1 AND 168 THEN RETURN NULL; END IF;
  PERFORM ibeseech.lock_session_account(viewer_id);
  SELECT band_miles INTO pinned FROM ibeseech.discovery_distance_disclosures d
    WHERE d.viewer_id=discovery_disclosed_band.viewer_id
      AND d.subject_id=discovery_disclosed_band.subject_id
      AND d.epoch_start>statement_timestamp()-make_interval(hours=>hours)
    ORDER BY d.epoch_start DESC LIMIT 1;
  IF FOUND THEN
    RETURN CASE WHEN settings #> '{distance,bandsMiles}' @> to_jsonb(ARRAY[pinned]) THEN pinned END;
  END IF;
  epoch := statement_timestamp();
  SELECT min(value::text::integer) INTO candidate
  FROM jsonb_array_elements(settings #> '{distance,bandsMiles}') value
  WHERE value::text::integer*1609.344>=distance_metres;
  IF candidate IS NULL THEN RETURN NULL; END IF;
  INSERT INTO ibeseech.discovery_distance_disclosures(viewer_id,subject_id,epoch_start,band_miles)
    VALUES(viewer_id,subject_id,epoch,candidate)
    ON CONFLICT ON CONSTRAINT discovery_distance_disclosures_pkey DO NOTHING;
  SELECT band_miles INTO pinned FROM ibeseech.discovery_distance_disclosures
    WHERE discovery_distance_disclosures.viewer_id=discovery_disclosed_band.viewer_id
      AND discovery_distance_disclosures.subject_id=discovery_disclosed_band.subject_id
      AND epoch_start=epoch;
  RETURN pinned;
END
$$;

REVOKE ALL ON FUNCTION ibeseech.discovery_location_set(uuid,uuid,text,text,uuid,jsonb),
  ibeseech.discovery_proximity(uuid,uuid,text,integer),
  ibeseech.discovery_disclosed_band(uuid,uuid,double precision,boolean,boolean)
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.discovery_location_set(uuid,uuid,text,text,uuid,jsonb)
  TO ibeseech_runtime;
REVOKE ALL ON FUNCTION ibeseech.discovery_city_search(uuid,uuid,text,text,text)
  FROM PUBLIC,ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.discovery_city_search(uuid,uuid,text,text,text)
  TO ibeseech_runtime;
COMMIT;
