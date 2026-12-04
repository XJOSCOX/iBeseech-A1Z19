BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_catalog.pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'Location policy validation requires the dedicated migration role' USING ERRCODE='42501';
  END IF;
END
$owner$;

CREATE OR REPLACE FUNCTION ibeseech.location_policy_valid(cfg jsonb)
RETURNS boolean LANGUAGE plpgsql STABLE SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  tier text;
  rule jsonb;
BEGIN
  IF jsonb_typeof(cfg) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(cfg))<>10 OR
    jsonb_typeof(cfg->'acquisitionSeconds') IS DISTINCT FROM 'number' OR
    coalesce(cfg->>'acquisitionSeconds','') !~ '^(1[0-9]|2[0-9]|30)$' OR
    jsonb_typeof(cfg->'recoveryRetries') IS DISTINCT FROM 'number' OR
    coalesce(cfg->>'recoveryRetries','') !~ '^[0-2]$' OR
    jsonb_typeof(cfg->'membershipRefresh') IS DISTINCT FROM 'object' OR
    NOT (cfg ?& ARRAY['recentEvidenceMinutes','travelMiles','coldLaunch','travelDetection',
      'recoverableRetry','defaultMode','backgroundTracking']) OR
    cfg->'backgroundTracking' IS DISTINCT FROM 'false'::jsonb OR
    jsonb_typeof(cfg->'coldLaunch') IS DISTINCT FROM 'boolean' OR
    jsonb_typeof(cfg->'travelDetection') IS DISTINCT FROM 'boolean' OR
    jsonb_typeof(cfg->'recoverableRetry') IS DISTINCT FROM 'boolean' OR
    coalesce(cfg->>'defaultMode','') NOT IN ('ask','current','home') OR
    jsonb_typeof(cfg->'recentEvidenceMinutes') IS DISTINCT FROM 'number' OR
    jsonb_typeof(cfg->'travelMiles') IS DISTINCT FROM 'number' OR
    coalesce(cfg->>'recentEvidenceMinutes','') !~ '^[0-9]{1,3}$' OR
    coalesce(cfg->>'travelMiles','') !~ '^[0-9]{1,5}$'
    THEN RETURN false; END IF;
  IF (cfg->>'recentEvidenceMinutes')::integer NOT BETWEEN 10 AND 120
    OR (cfg->>'travelMiles')::integer<10 THEN RETURN false; END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(cfg->'membershipRefresh'))<>3 THEN RETURN false; END IF;
  FOREACH tier IN ARRAY ARRAY['free','gold','platinum'] LOOP
    rule:=cfg->'membershipRefresh'->tier;
    IF jsonb_typeof(rule) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
    IF (SELECT count(*) FROM jsonb_object_keys(rule))<>6 OR
      jsonb_typeof(rule->'automatic') IS DISTINCT FROM 'boolean' OR
      jsonb_typeof(rule->'manual') IS DISTINCT FROM 'boolean' OR
      jsonb_typeof(rule->'shared') IS DISTINCT FROM 'boolean' OR
      jsonb_typeof(rule->'unlimited') IS DISTINCT FROM 'boolean' OR
      jsonb_typeof(rule->'automaticMinutes') IS DISTINCT FROM 'number' OR
      jsonb_typeof(rule->'manualMinutes') IS DISTINCT FROM 'number' OR
      coalesce(rule->>'automaticMinutes','') !~ '^[0-9]{1,4}$' OR
      coalesce(rule->>'manualMinutes','') !~ '^[0-9]{1,4}$'
    THEN RETURN false; END IF;
    IF (rule->>'automaticMinutes')::integer NOT BETWEEN 1 AND 1440
      OR (rule->>'manualMinutes')::integer NOT BETWEEN 1 AND 1440 THEN RETURN false; END IF;
  END LOOP;
  -- The hull of the market hulls is the hull of all active-catalog cities.
  -- Reduce each aggregate before forming the overall hull, then stop at the first qualifying pair.
  RETURN EXISTS (
    WITH market_hulls AS (
      SELECT extensions.st_convexhull(extensions.st_collect(city.center::extensions.geometry)) AS shape
      FROM ibeseech.location_city_reference city
      WHERE city.version=(SELECT catalog.version FROM ibeseech.location_catalog catalog WHERE catalog.active)
      GROUP BY city.market_code
    ), footprint AS (
      SELECT extensions.st_convexhull(extensions.st_collect(shape)) AS shape FROM market_hulls
    ), vertices AS MATERIALIZED (
      SELECT vertex.path,vertex.geom::extensions.geography AS point
      FROM footprint CROSS JOIN LATERAL extensions.st_dumppoints(footprint.shape) vertex
    )
    SELECT FROM vertices a JOIN vertices b ON a.path<b.path
    WHERE extensions.st_distance(a.point,b.point)>=(cfg->>'travelMiles')::integer*1609.344
  );
END
$$;

COMMIT;
