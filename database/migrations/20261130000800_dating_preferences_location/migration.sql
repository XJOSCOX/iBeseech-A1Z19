BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN RAISE EXCEPTION 'Preference objects require the dedicated migration role' USING ERRCODE='42501';
  END IF;
  IF NOT EXISTS (
    SELECT FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace
    WHERE e.extname='postgis' AND n.nspname='extensions'
  ) THEN RAISE EXCEPTION 'PostGIS must be provisioned in extensions before this migration';
  END IF;
END
$owner$;

-- This catalog contains synthetic locations only during P6.
CREATE TABLE ibeseech.dating_city (
  code text PRIMARY KEY CHECK (code ~ '^[a-z0-9-]{1,48}$'),
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 100),
  center extensions.geography(Point,4326) NOT NULL
);
CREATE INDEX dating_city_center_idx ON ibeseech.dating_city USING gist(center);

CREATE TABLE ibeseech.dating_preferences (
  profile_id uuid PRIMARY KEY REFERENCES ibeseech.member_profiles(id) ON DELETE RESTRICT,
  version integer NOT NULL CHECK (version>0),
  revision integer NOT NULL CHECK (revision>0),
  answers jsonb NOT NULL CHECK (jsonb_typeof(answers)='object' AND octet_length(answers::text)<=4000)
);

CREATE TABLE ibeseech.dating_location (
  profile_id uuid PRIMARY KEY REFERENCES ibeseech.member_profiles(id) ON DELETE RESTRICT,
  city_code text NOT NULL REFERENCES ibeseech.dating_city(code) ON DELETE RESTRICT,
  source text NOT NULL CHECK (source IN ('manual','foreground'))
);

CREATE TABLE ibeseech.dating_preference_writes (
  profile_id uuid NOT NULL REFERENCES ibeseech.member_profiles(id) ON DELETE RESTRICT,
  operation_id uuid NOT NULL,
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY (profile_id,operation_id)
);

DO $access$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['dating_city','dating_preferences','dating_location','dating_preference_writes'] LOOP
    EXECUTE format('ALTER TABLE ibeseech.%I ENABLE ROW LEVEL SECURITY',table_name);
    EXECUTE format('ALTER TABLE ibeseech.%I FORCE ROW LEVEL SECURITY',table_name);
    EXECUTE format('REVOKE ALL ON ibeseech.%I FROM PUBLIC, ibeseech_runtime, ibeseech_staff_runtime',table_name);
    EXECUTE format('CREATE POLICY preference_owner ON ibeseech.%I TO ibeseech_migrator USING (true) WITH CHECK (true)',table_name);
  END LOOP;
END
$access$;

-- Store distances canonically as whole miles. The display unit never changes the range.
CREATE FUNCTION ibeseech.dating_preference_policy() RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT '{"version":1,"minMiles":5,"maxMiles":200,"stepMiles":5,"defaultMiles":25,"kilometresPerMile":1.609344,
    "requiredModes":["datingPreference","relationshipIntentions","ageRange","radius","smoking","drinking","relationshipStructure"],
    "lifestyleFields":["smoking","drinking","relationshipStructure"]}'::jsonb;
$$;
REVOKE ALL ON FUNCTION ibeseech.dating_preference_policy() FROM PUBLIC, ibeseech_runtime, ibeseech_staff_runtime;

CREATE FUNCTION ibeseech.dating_preference_draft(
  owner_id uuid, session_id uuid, verified_digest text, environment_name text,
  required_version integer, op uuid, expected_revision integer, field_key text, supplied_value jsonb
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  base jsonb;
  policy jsonb := ibeseech.dating_preference_policy();
  profile uuid;
  draft ibeseech.dating_preferences;
  edits jsonb;
  matched_city text;
  city_source text;
  current_location jsonb;
  prior text;
  fingerprint text;
  semantic_value jsonb := supplied_value;
  lat numeric;
  lon numeric;
  captured_at_ms numeric;
  point extensions.geography;
  modes jsonb;
  allowed boolean := environment_name='local';
BEGIN
  -- Reuse the existing session, legal, restriction and account serialization boundary.
  base := ibeseech.onboarding_draft(owner_id,session_id,verified_digest,environment_name,1,NULL,NULL,NULL);
  IF base->>'outcome' <> 'ok' THEN RETURN base; END IF;
  IF required_version IS DISTINCT FROM (policy->>'version')::integer THEN RETURN '{"outcome":"invalid"}'; END IF;
  SELECT id INTO profile FROM ibeseech.member_profiles WHERE account_id=owner_id;
  SELECT d.* INTO draft FROM ibeseech.dating_preferences d WHERE d.profile_id=profile;
  edits := coalesce(draft.answers,'{}');
  IF op IS NULL THEN
    IF expected_revision IS NOT NULL OR field_key IS NOT NULL OR supplied_value IS NOT NULL THEN RETURN '{"outcome":"invalid"}'; END IF;
  ELSE
    IF profile IS NULL OR expected_revision IS NULL OR expected_revision NOT BETWEEN 0 AND 2147483646
      OR field_key IS NULL OR supplied_value IS NULL OR octet_length(supplied_value::text)>1024 THEN
      RETURN '{"outcome":"invalid"}';
    END IF;

    CASE field_key
      WHEN 'radius' THEN
        IF jsonb_typeof(supplied_value)<>'number' OR supplied_value::text !~ '^[0-9]{1,3}$'
          THEN RETURN '{"outcome":"invalid"}'; END IF;
        IF supplied_value::text::integer NOT BETWEEN (policy->>'minMiles')::integer AND (policy->>'maxMiles')::integer
          OR mod(supplied_value::text::integer-(policy->>'minMiles')::integer,(policy->>'stepMiles')::integer)<>0
          THEN RETURN '{"outcome":"invalid"}'; END IF;
      WHEN 'unit' THEN
        IF supplied_value NOT IN ('"mi"'::jsonb,'"km"'::jsonb) THEN RETURN '{"outcome":"invalid"}'; END IF;
      WHEN 'ageRange' THEN
        IF supplied_value<>'null'::jsonb THEN
          IF jsonb_typeof(supplied_value)<>'array' THEN RETURN '{"outcome":"invalid"}'; END IF;
          IF jsonb_array_length(supplied_value)<>2 OR jsonb_typeof(supplied_value->0)<>'number'
            OR jsonb_typeof(supplied_value->1)<>'number' OR supplied_value->>0 !~ '^[0-9]{2,4}$'
            OR supplied_value->>1 !~ '^[0-9]{2,4}$' THEN RETURN '{"outcome":"invalid"}'; END IF;
          IF (supplied_value->>0)::integer<18 OR (supplied_value->>0)::integer>(supplied_value->>1)::integer
            THEN RETURN '{"outcome":"invalid"}'; END IF;
        END IF;
      WHEN 'modes' THEN
        IF jsonb_typeof(supplied_value)<>'object' THEN RETURN '{"outcome":"invalid"}'; END IF;
        IF EXISTS (SELECT FROM jsonb_each(supplied_value) x
          WHERE NOT (policy->'requiredModes' ? x.key) OR x.value NOT IN ('"required"'::jsonb,'"flexible"'::jsonb))
          THEN RETURN '{"outcome":"invalid"}'; END IF;
      WHEN 'city' THEN
        IF NOT allowed OR jsonb_typeof(supplied_value)<>'string' THEN RETURN '{"outcome":"invalid"}'; END IF;
        SELECT c.code INTO matched_city FROM ibeseech.dating_city c WHERE c.code=supplied_value #>> '{}';
        city_source := 'manual';
      WHEN 'foreground' THEN
        IF NOT allowed OR jsonb_typeof(supplied_value)<>'object' THEN RETURN '{"outcome":"invalid"}'; END IF;
        IF (SELECT count(*) FROM jsonb_object_keys(supplied_value))<>3
          OR jsonb_typeof(supplied_value->'latitude') IS DISTINCT FROM 'number'
          OR jsonb_typeof(supplied_value->'longitude') IS DISTINCT FROM 'number'
          OR jsonb_typeof(supplied_value->'capturedAtMs') IS DISTINCT FROM 'number'
          THEN RETURN '{"outcome":"invalid"}'; END IF;
        lat := (supplied_value->>'latitude')::numeric;
        lon := (supplied_value->>'longitude')::numeric;
        captured_at_ms := (supplied_value->>'capturedAtMs')::numeric;
        IF lat NOT BETWEEN -90 AND 90 OR lon NOT BETWEEN -180 AND 180
          THEN RETURN '{"outcome":"invalid"}'; END IF;
        point := extensions.st_setsrid(extensions.st_makepoint(lon::float8,lat::float8),4326)::extensions.geography;
        SELECT c.code INTO matched_city FROM ibeseech.dating_city c
          WHERE extensions.st_dwithin(c.center,point,50000)
          ORDER BY extensions.st_distance(c.center,point),c.code LIMIT 1;
        city_source := 'foreground';
        semantic_value := to_jsonb(matched_city);
      ELSE
        IF NOT (policy->'lifestyleFields' ? field_key) THEN RETURN '{"outcome":"invalid"}'; END IF;
        IF supplied_value<>'null'::jsonb THEN
          IF jsonb_typeof(supplied_value)<>'string' OR char_length(supplied_value #>> '{}') NOT BETWEEN 1 AND 80
            OR supplied_value #>> '{}' !~ '[^[:space:]]'
            OR supplied_value #>> '{}' ~ '[[:cntrl:]]' THEN RETURN '{"outcome":"invalid"}'; END IF;
          IF field_key='relationshipStructure' AND NOT EXISTS (
            SELECT FROM jsonb_array_elements(base->'fields') AS f(definition)
            WHERE f.definition->>'key'=field_key AND (f.definition->'options') ? (supplied_value #>> '{}')
          ) THEN RETURN '{"outcome":"invalid"}'; END IF;
        END IF;
    END CASE;

    IF city_source IS NOT NULL AND matched_city IS NULL THEN RETURN '{"outcome":"invalid"}'; END IF;
    fingerprint := encode(sha256(convert_to(jsonb_build_array(required_version,expected_revision,field_key,semantic_value)::text,'UTF8')),'hex');
    SELECT w.fingerprint INTO prior FROM ibeseech.dating_preference_writes w WHERE w.profile_id=profile AND w.operation_id=op;
    IF FOUND THEN
      IF prior IS DISTINCT FROM fingerprint THEN RETURN '{"outcome":"conflict"}'; END IF;
    ELSE
      IF expected_revision<>coalesce(draft.revision,0) THEN RETURN '{"outcome":"conflict"}'; END IF;
      IF city_source='foreground' AND captured_at_ms NOT BETWEEN
        extract(epoch FROM statement_timestamp()-interval '15 minutes')*1000
        AND extract(epoch FROM statement_timestamp()+interval '5 seconds')*1000
        THEN RETURN '{"outcome":"invalid"}'; END IF;
      IF city_source IS NOT NULL THEN
        INSERT INTO ibeseech.dating_location(profile_id,city_code,source)
          VALUES(profile,matched_city,city_source)
          ON CONFLICT (profile_id) DO UPDATE SET city_code=excluded.city_code,source=excluded.source;
      ELSE
        edits := edits || jsonb_build_object(field_key,supplied_value);
        modes := coalesce(edits->'modes','{}');
        IF EXISTS (
          SELECT FROM jsonb_each_text(modes) AS m(key,mode)
          WHERE mode='required' AND key<>'radius'
            AND coalesce(
              CASE WHEN key IN ('datingPreference','relationshipIntentions') THEN (base->'answers')->key
                   ELSE edits->key END, 'null'::jsonb)='null'::jsonb
        ) THEN RETURN '{"outcome":"invalid"}'; END IF;
      END IF;
      INSERT INTO ibeseech.dating_preferences(profile_id,version,revision,answers)
        VALUES(profile,required_version,1,edits)
        ON CONFLICT (profile_id) DO UPDATE SET revision=dating_preferences.revision+1,answers=excluded.answers
        RETURNING * INTO draft;
      INSERT INTO ibeseech.dating_preference_writes VALUES(profile,op,fingerprint);
    END IF;
  END IF;

  IF allowed THEN
    SELECT jsonb_build_object('code',c.code,'label',c.label,'source',location.source) INTO current_location
    FROM ibeseech.dating_location location JOIN ibeseech.dating_city c ON c.code=location.city_code
    WHERE location.profile_id=profile;
  END IF;
  RETURN jsonb_build_object(
    'outcome','ok','policy',policy || jsonb_build_object('structureOptions',(
      SELECT definition->'options' FROM jsonb_array_elements(base->'fields') AS f(definition)
      WHERE f.definition->>'key'='relationshipStructure'
    )),'revision',coalesce(draft.revision,0),
    'answers',jsonb_strip_nulls(jsonb_build_object('datingPreference',base->'answers'->'datingPreference',
      'relationshipIntentions',base->'answers'->'relationshipIntentions')),
    'preferences',coalesce(draft.answers,'{}'::jsonb),
    'syntheticLocation',allowed,'location',current_location,'usableDatingLocation',current_location IS NOT NULL,
    'cities',CASE WHEN allowed THEN coalesce((
      SELECT jsonb_agg(jsonb_build_object('code',c.code,'label',c.label) ORDER BY c.label,c.code)
      FROM (SELECT * FROM ibeseech.dating_city ORDER BY label,code LIMIT 100) c),'[]'::jsonb) ELSE '[]'::jsonb END,
    'discoveryEligible',false
  );
END
$$;
REVOKE ALL ON FUNCTION ibeseech.dating_preference_draft(uuid,uuid,text,text,integer,uuid,integer,text,jsonb)
  FROM PUBLIC, ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.dating_preference_draft(uuid,uuid,text,text,integer,uuid,integer,text,jsonb)
  TO ibeseech_runtime;
COMMIT;
