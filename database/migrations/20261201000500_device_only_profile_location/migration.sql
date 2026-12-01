BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN RAISE EXCEPTION 'Device location requires the dedicated migrator' USING ERRCODE='42501';
  END IF;
END
$owner$;

ALTER TABLE ibeseech.device_dating_location
  ALTER COLUMN city_id DROP NOT NULL,
  ADD COLUMN region_code text,
  ADD COLUMN coarse_point extensions.geography(Point,4326),
  ADD FOREIGN KEY (version,region_code) REFERENCES ibeseech.location_market_reference(version,market_code),
  ADD CONSTRAINT device_location_reference CHECK ((city_id IS NULL) <> (region_code IS NULL)),
  ADD CONSTRAINT device_location_region_anchor CHECK (
    coarse_point IS NULL OR (region_code IS NOT NULL AND precise_point IS NULL)
  );

-- Only legacy synthetic foreground observations remain in this historical fixture table.
DELETE FROM ibeseech.dating_location WHERE source='manual';
ALTER TABLE ibeseech.dating_location ADD CONSTRAINT dating_location_fixture_source CHECK (source='foreground');

CREATE OR REPLACE FUNCTION ibeseech.dating_preference_draft(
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
    'cities','[]'::jsonb,
    'discoveryEligible',false
  );
END
$$;

CREATE OR REPLACE FUNCTION ibeseech.dating_preferences_with_location(
  owner_id uuid, session_id uuid, verified_digest text, environment_name text,
  required_version integer, op uuid, expected_revision integer, field_key text, supplied_value jsonb, expected_catalog text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  base jsonb;
  profile uuid;
  catalog text;
  now_at timestamptz := statement_timestamp();
  challenge_row ibeseech.device_location_challenge;
  nonce uuid;
  device_city jsonb;
  acquisition_after timestamptz;
  selected_city integer;
  market text;
  matched_boundaries integer;
  grid extensions.geometry;
  point extensions.geography;
  lat integer;
  lon integer;
  precise boolean;
BEGIN
  IF environment_name='local' AND expected_catalog IS NULL THEN
    RETURN ibeseech.dating_preference_draft(owner_id,session_id,verified_digest,environment_name,
      required_version,op,expected_revision,field_key,supplied_value);
  END IF;
  IF field_key IN ('deviceChallenge','deviceFix','clearDevice') THEN
    base := ibeseech.dating_preference_draft(owner_id,session_id,verified_digest,environment_name,
      required_version,NULL,NULL,NULL,NULL);
  ELSE
    base := ibeseech.dating_preference_draft(owner_id,session_id,verified_digest,environment_name,
      required_version,op,expected_revision,field_key,supplied_value);
  END IF;
  IF base->>'outcome'<>'ok' THEN RETURN base; END IF;
  SELECT id INTO profile FROM ibeseech.member_profiles WHERE account_id=owner_id;
  SELECT version INTO catalog FROM ibeseech.location_catalog WHERE active AND version=expected_catalog;
  IF field_key IN ('deviceChallenge','deviceFix','clearDevice') THEN
    IF profile IS NULL OR op IS NULL OR expected_revision IS DISTINCT FROM (base->>'revision')::integer
      OR (catalog IS NULL AND field_key<>'clearDevice')
      THEN RETURN '{"outcome":"conflict"}'; END IF;
  END IF;

  IF field_key='clearDevice' THEN
    DELETE FROM ibeseech.device_dating_location WHERE profile_id=profile;
    UPDATE ibeseech.device_location_challenge SET challenge=NULL WHERE profile_id=profile;
  ELSIF field_key IN ('deviceChallenge','deviceFix') THEN
    SELECT * INTO challenge_row FROM ibeseech.device_location_challenge c WHERE c.profile_id=profile;
    IF field_key='deviceChallenge' THEN
      IF supplied_value NOT IN ('"automatic"'::jsonb,'"explicit"'::jsonb) OR supplied_value IS NULL
        THEN RETURN '{"outcome":"invalid"}'; END IF;
      IF challenge_row.session_id=session_id AND challenge_row.challenge IS NOT NULL
        AND challenge_row.issued_at>now_at-interval '90 seconds' THEN
        nonce := challenge_row.challenge;
      ELSIF challenge_row.issued_at IS NULL OR challenge_row.issued_at<=now_at-
        (CASE WHEN supplied_value='"automatic"'::jsonb THEN interval '15 minutes' ELSE interval '5 minutes' END) THEN
        nonce := gen_random_uuid();
        INSERT INTO ibeseech.device_location_challenge VALUES(profile,session_id,nonce,now_at)
        ON CONFLICT (profile_id) DO UPDATE SET session_id=excluded.session_id,challenge=excluded.challenge,issued_at=excluded.issued_at;
      END IF;
    ELSE
      IF jsonb_typeof(supplied_value) IS DISTINCT FROM 'object' THEN RETURN '{"outcome":"invalid"}'; END IF;
      precise := supplied_value ? 'latitudeE5' OR supplied_value ? 'longitudeE5';
      IF (SELECT count(*) FROM jsonb_object_keys(supplied_value))<>4
        OR jsonb_typeof(supplied_value->'capturedAtMs') IS DISTINCT FROM 'number'
        OR coalesce(supplied_value->>'capturedAtMs','') !~ '^[0-9]{1,14}$'
        OR challenge_row.session_id IS DISTINCT FROM session_id OR challenge_row.challenge IS NULL
        OR supplied_value->>'challenge' IS DISTINCT FROM challenge_row.challenge::text
        OR challenge_row.issued_at<=now_at-interval '90 seconds' THEN RETURN '{"outcome":"invalid"}'; END IF;
      UPDATE ibeseech.device_location_challenge SET challenge=NULL WHERE profile_id=profile;
      IF (supplied_value->>'capturedAtMs')::bigint NOT BETWEEN
          extract(epoch FROM now_at-interval '15 minutes')*1000 AND extract(epoch FROM now_at+interval '60 seconds')*1000
        THEN RETURN '{"outcome":"invalid"}'; END IF;

      IF precise THEN
        IF jsonb_typeof(supplied_value->'latitudeE5') IS DISTINCT FROM 'number'
          OR jsonb_typeof(supplied_value->'longitudeE5') IS DISTINCT FROM 'number'
          OR coalesce(supplied_value->>'latitudeE5','') !~ '^-?[0-9]{1,8}$'
          OR coalesce(supplied_value->>'longitudeE5','') !~ '^-?[0-9]{1,8}$'
          THEN RETURN '{"outcome":"invalid"}'; END IF;
        lat := (supplied_value->>'latitudeE5')::integer;
        lon := (supplied_value->>'longitudeE5')::integer;
        IF lat NOT BETWEEN -9000000 AND 8999999 OR lon NOT BETWEEN -18000000 AND 17999999
          THEN RETURN '{"outcome":"invalid"}'; END IF;
        grid := extensions.st_setsrid(extensions.st_makepoint(lon/100000.0,lat/100000.0),4326);
      ELSE
        IF jsonb_typeof(supplied_value->'latitudeCell') IS DISTINCT FROM 'number'
          OR jsonb_typeof(supplied_value->'longitudeCell') IS DISTINCT FROM 'number'
          OR coalesce(supplied_value->>'latitudeCell','') !~ '^-?[0-9]{1,4}$'
          OR coalesce(supplied_value->>'longitudeCell','') !~ '^-?[0-9]{1,4}$'
          THEN RETURN '{"outcome":"invalid"}'; END IF;
        lat := (supplied_value->>'latitudeCell')::integer;
        lon := (supplied_value->>'longitudeCell')::integer;
        IF lat NOT BETWEEN -4500 AND 4499 OR lon NOT BETWEEN -9000 AND 8999
          THEN RETURN '{"outcome":"invalid"}'; END IF;
        grid := extensions.st_makeenvelope(lon*0.02,lat*0.02,(lon+1)*0.02,(lat+1)*0.02,4326);
      END IF;
      point := (CASE WHEN precise THEN grid ELSE extensions.st_centroid(grid) END)::extensions.geography;
      SELECT count(*),min(b.market_code) INTO matched_boundaries,market
      FROM ibeseech.location_market_reference b
      WHERE b.version=catalog AND extensions.st_intersects(b.boundary,grid);
      -- A coastal cell may cover water. When it misses all mapped land, accept
      -- only a single nearby geographic reference within the coastline tolerance.
      IF matched_boundaries=0 THEN
        SELECT count(*),min(b.market_code) INTO matched_boundaries,market
        FROM ibeseech.location_market_reference b
        WHERE b.version=catalog AND extensions.st_dwithin(b.boundary::extensions.geography,point,5000);
      END IF;
      IF matched_boundaries<>1 THEN
        DELETE FROM ibeseech.device_dating_location WHERE profile_id=profile;
      ELSE
        SELECT c.geoname_id INTO selected_city FROM ibeseech.location_city_reference c
        JOIN ibeseech.location_market_reference b USING (version,market_code)
        WHERE c.version=catalog AND c.market_code=market AND extensions.st_dwithin(c.center,point,50000)
          AND extensions.st_covers(b.boundary,c.center::extensions.geometry)
        ORDER BY extensions.st_distance(c.center,point),c.geoname_id LIMIT 1;
        -- Rural and small-island fixes keep a device-derived region when no
        -- nearby catalog place exists. The coarse anchor stays grid-quantized.
        INSERT INTO ibeseech.device_dating_location(
          profile_id,version,city_id,region_code,observed_at,expires_at,precise_point,coarse_point
        ) VALUES (
          profile,catalog,selected_city,CASE WHEN selected_city IS NULL THEN market END,
          now_at,now_at+interval '24 hours',CASE WHEN precise THEN point END,
          CASE WHEN NOT precise AND selected_city IS NULL THEN point END
        )
        ON CONFLICT (profile_id) DO UPDATE SET version=excluded.version,city_id=excluded.city_id,
          region_code=excluded.region_code,observed_at=excluded.observed_at,expires_at=excluded.expires_at,
          precise_point=excluded.precise_point,coarse_point=excluded.coarse_point;
      END IF;
    END IF;
  END IF;

  DELETE FROM ibeseech.device_dating_location WHERE profile_id=profile AND expires_at<=now_at;
  SELECT jsonb_build_object(
    'code',coalesce(c.geoname_id::text,'region:'||l.region_code),
    'label',coalesce(c.label,l.region_code),'regionCode',l.region_code,'source','foreground',
    'observedAt',l.observed_at,'expiresAt',l.expires_at,
    'precision',CASE WHEN l.precise_point IS NULL THEN 'approximate' ELSE 'precise' END
  ) INTO device_city
    FROM ibeseech.device_dating_location l LEFT JOIN ibeseech.location_city_reference c
      ON (c.version,c.geoname_id)=(l.version,l.city_id)
    WHERE l.profile_id=profile AND l.version=catalog AND l.expires_at>now_at;
  SELECT issued_at+interval '15 minutes' INTO acquisition_after
    FROM ibeseech.device_location_challenge WHERE profile_id=profile;
  -- Geographic references never grant operational market or discovery eligibility.
  RETURN base || jsonb_build_object(
    'syntheticLocation',false,'realLocation',catalog IS NOT NULL,'location',device_city,
    'preciseLocation',catalog IS NOT NULL,'deviceCity',device_city,'challenge',nonce,
    'automaticRefreshAfter',acquisition_after,'usableDatingLocation',device_city IS NOT NULL
  );
END
$$;

CREATE OR REPLACE FUNCTION ibeseech.dating_radius_contains(
  viewer_profile uuid, subject_profile uuid, expected_catalog text
) RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  WITH policy AS (SELECT ibeseech.dating_preference_policy() AS limits),
  active AS (SELECT version FROM ibeseech.location_catalog WHERE active AND version=expected_catalog),
  origins AS (
    SELECT p.id, coalesce(d.precise_point,d.coarse_point,dc.center) AS point
    FROM active
    JOIN ibeseech.member_profiles p ON p.id IN (viewer_profile,subject_profile)
    LEFT JOIN ibeseech.device_dating_location d
      ON d.profile_id=p.id AND d.version=active.version AND d.expires_at>statement_timestamp()
    LEFT JOIN ibeseech.location_city_reference dc ON (dc.version,dc.geoname_id)=(d.version,d.city_id)
  )
  SELECT coalesce((
    SELECT extensions.st_dwithin(v.point,s.point,
      coalesce((pref.answers->>'radius')::integer,(policy.limits->>'defaultMiles')::integer)*1609.344)
    FROM policy CROSS JOIN origins v CROSS JOIN origins s
    LEFT JOIN ibeseech.dating_preferences pref ON pref.profile_id=viewer_profile
    WHERE v.id=viewer_profile AND s.id=subject_profile AND v.id<>s.id
      AND v.point IS NOT NULL AND s.point IS NOT NULL
  ),false)
$$;

CREATE OR REPLACE FUNCTION ibeseech.profile_media_command_internal(
  owner_id uuid, session_id uuid, verified_digest text, environment_name text,
  action text, media_id uuid, params jsonb, expected_catalog text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  base jsonb;
  policy jsonb := ibeseech.profile_media_policy();
  profile uuid;
  media ibeseech.profile_media;
  lease ibeseech.profile_media_attempts;
  replacement ibeseech.profile_media;
  replace_target uuid;
  item_kind text;
  mime text;
  quota integer;
  original_bytes integer;
  output_bytes integer;
  output_width integer;
  output_height integer;
  output_duration integer;
  max_side integer;
  short_side integer;
  asset_count integer;
  positions jsonb;
  stored_order jsonb;
  eligible_photos integer;
  usable_location boolean;
BEGIN
  base := ibeseech.onboarding_draft(owner_id,session_id,verified_digest,environment_name,1,NULL,NULL,NULL);
  IF base->>'outcome'<>'ok' THEN RETURN '{"outcome":"denied"}'; END IF;
  SELECT id INTO profile FROM ibeseech.member_profiles WHERE account_id=owner_id;
  IF profile IS NULL OR (base->'answers'->>'firstName') IS NULL OR (base->'answers'->>'sex') IS NULL
    OR (base->'answers'->>'birthDate') IS NULL OR (base->'answers'->>'datingPreference') IS NULL
    OR (base->'answers'->>'relationshipIntentions') IS NULL THEN RETURN '{"outcome":"conflict"}'; END IF;
  IF action NOT IN ('list','init','grant','claim','complete','reject','release','preview','reorder','delete')
    OR action IS NULL OR jsonb_typeof(params) IS DISTINCT FROM 'object' OR octet_length(params::text)>4096
    THEN RETURN '{"outcome":"invalid"}'; END IF;

  SELECT m.* INTO media FROM ibeseech.profile_media m WHERE m.id=media_id AND m.profile_id=profile;
  IF action='init' THEN
    item_kind := params->>'kind';
    mime := params->>'mime';
    IF media_id IS NULL OR item_kind IS NULL OR item_kind NOT IN ('photo','video') OR mime IS NULL
      OR NOT ((policy->(item_kind||'Types')) ? mime)
      OR jsonb_typeof(params->'bytes') IS DISTINCT FROM 'number'
      OR params->>'bytes' !~ '^[1-9][0-9]{0,7}$' THEN RETURN '{"outcome":"invalid"}'; END IF;
    original_bytes := (params->>'bytes')::integer;
    IF original_bytes > (policy->>(item_kind||'OriginalMax'))::integer THEN RETURN '{"outcome":"invalid"}'; END IF;
    IF params->>'replaceId' IS NOT NULL THEN
      IF params->>'replaceId' !~ '^[0-9a-fA-F-]{36}$' THEN RETURN '{"outcome":"invalid"}'; END IF;
      BEGIN
        replace_target := (params->>'replaceId')::uuid;
      EXCEPTION WHEN invalid_text_representation THEN RETURN '{"outcome":"invalid"}';
      END;
    END IF;
    IF media.id IS NOT NULL THEN
      IF (item_kind,mime,original_bytes,replace_target) IS DISTINCT FROM
        (media.kind,media.original_mime,media.declared_bytes,media.replace_id) THEN RETURN '{"outcome":"conflict"}'; END IF;
    ELSE
      IF EXISTS (SELECT FROM ibeseech.profile_media m WHERE m.id=media_id) THEN RETURN '{"outcome":"conflict"}'; END IF;
      SELECT count(*) INTO asset_count FROM ibeseech.profile_media m WHERE m.profile_id=profile AND m.kind=item_kind AND
        (m.state='review' OR (m.state IN ('pending','processing') AND m.expires_at>statement_timestamp()));
      IF replace_target IS NULL THEN
        IF asset_count>=(CASE item_kind WHEN 'photo' THEN (policy->>'maxPhotos')::integer ELSE (policy->>'maxVideos')::integer END)
          THEN RETURN '{"outcome":"conflict"}';
        END IF;
      ELSE
        SELECT m.* INTO replacement FROM ibeseech.profile_media m WHERE m.id=replace_target AND m.profile_id=profile AND m.kind=item_kind AND m.state='review';
        IF replacement.id IS NULL OR EXISTS (SELECT FROM ibeseech.profile_media m
          WHERE m.profile_id=profile AND m.replace_id=replace_target AND m.state IN ('pending','processing')
            AND m.expires_at>statement_timestamp()) THEN RETURN '{"outcome":"conflict"}'; END IF;
      END IF;
      IF (SELECT count(*) FROM ibeseech.profile_media m WHERE m.profile_id=profile AND m.created_at>statement_timestamp()-interval '1 day')
        >= (policy->>'dailyIntents')::integer THEN RETURN '{"outcome":"conflict"}'; END IF;
      SELECT coalesce(sum(CASE WHEN NOT m.original_cleaned THEN m.declared_bytes ELSE 0 END +
        coalesce(m.processed_bytes,CASE WHEN m.attempt_id IS NOT NULL OR
          (m.state IN ('pending','processing') AND m.expires_at>statement_timestamp())
          THEN (policy->>(m.kind||'TargetMax'))::integer ELSE 0 END)),0)
        INTO quota FROM ibeseech.profile_media m WHERE m.profile_id=profile;
      IF quota + original_bytes + (policy->>(item_kind||'TargetMax'))::integer > (policy->>'quotaBytes')::integer
        THEN RETURN '{"outcome":"conflict"}'; END IF;
      INSERT INTO ibeseech.profile_media(id,profile_id,kind,original_mime,declared_bytes,replace_id,state,expires_at)
        VALUES(media_id,profile,item_kind,mime,original_bytes,replace_target,'pending',
          statement_timestamp()+make_interval(secs=>(policy->>'uploadSeconds')::integer))
        RETURNING * INTO media;
    END IF;
  ELSIF action='reorder' THEN
    positions := params->'order';
    IF jsonb_typeof(positions) IS DISTINCT FROM 'array' OR jsonb_typeof(params->'expectedOrder') IS DISTINCT FROM 'array'
      THEN RETURN '{"outcome":"invalid"}'; END IF;
    SELECT coalesce(jsonb_agg(m.id ORDER BY m.position,m.id),'[]'::jsonb) INTO stored_order
      FROM ibeseech.profile_media m WHERE m.profile_id=profile AND m.kind='photo' AND m.state='review';
    IF stored_order<>positions AND stored_order IS DISTINCT FROM params->'expectedOrder'
      THEN RETURN '{"outcome":"conflict"}'; END IF;
    IF jsonb_array_length(positions)<>(SELECT count(*) FROM ibeseech.profile_media m WHERE m.profile_id=profile AND m.kind='photo' AND m.state='review')
      OR jsonb_array_length(positions)<>(SELECT count(DISTINCT value) FROM jsonb_array_elements_text(positions))
      OR EXISTS (SELECT FROM jsonb_array_elements_text(positions) e(value) WHERE NOT EXISTS (
        SELECT FROM ibeseech.profile_media m WHERE m.id::text=e.value AND m.profile_id=profile AND m.kind='photo' AND m.state='review'))
      THEN RETURN '{"outcome":"conflict"}'; END IF;
    UPDATE ibeseech.profile_media m SET position=e.ordinality-1
      FROM jsonb_array_elements_text(positions) WITH ORDINALITY AS e(value,ordinality)
      WHERE m.id::text=e.value AND m.profile_id=profile;
  ELSIF action<>'list' THEN
    IF media.id IS NULL THEN RETURN '{"outcome":"denied"}'; END IF;
    IF action='delete' THEN
      UPDATE ibeseech.profile_media m SET state='deleted' WHERE m.id=media.id RETURNING * INTO media;
    ELSIF action='preview' THEN
      IF media.state<>'review' THEN RETURN '{"outcome":"denied"}'; END IF;
    ELSIF action='grant' THEN
      IF media.state<>'pending' OR media.expires_at<=statement_timestamp() THEN RETURN '{"outcome":"conflict"}'; END IF;
    ELSIF action='claim' THEN
      IF media.state<>'review' THEN
        SELECT a.* INTO lease FROM ibeseech.profile_media_attempts a WHERE a.id=media.attempt_id;
        IF media.state NOT IN ('pending','processing') OR media.expires_at<=statement_timestamp()
          OR (media.state='processing' AND lease.deadline>statement_timestamp()) THEN RETURN '{"outcome":"conflict"}'; END IF;
        INSERT INTO ibeseech.profile_media_attempts VALUES(gen_random_uuid(),media.id,
          statement_timestamp()+make_interval(secs=>(policy->>'attemptSeconds')::integer),false) RETURNING * INTO lease;
        UPDATE ibeseech.profile_media m SET state='processing',attempt_id=lease.id WHERE m.id=media.id RETURNING * INTO media;
      END IF;
    ELSE
      SELECT a.* INTO lease FROM ibeseech.profile_media_attempts a WHERE a.id=media.attempt_id;
      IF media.state<>'processing' OR params->>'attemptId' IS DISTINCT FROM lease.id::text
        OR lease.deadline<=statement_timestamp() THEN RETURN '{"outcome":"conflict"}'; END IF;
      IF action='complete' THEN
        IF EXISTS (SELECT FROM jsonb_each_text(params) p(k,v)
          WHERE p.k IN ('width','height','durationMs','bytes') AND p.v !~ '^[1-9][0-9]{0,7}$')
          THEN RETURN '{"outcome":"invalid"}'; END IF;
        output_bytes := (params->>'bytes')::integer;
        output_width := (params->>'width')::integer;
        output_height := (params->>'height')::integer;
        output_duration := (params->>'durationMs')::integer;
        max_side := (policy->>(media.kind||'MaxSide'))::integer;
        short_side := (policy->>(media.kind||'ShortSide'))::integer;
        IF output_bytes IS NULL OR output_bytes>(policy->>(media.kind||'TargetMax'))::integer OR
          output_width IS NULL OR output_height IS NULL OR greatest(output_width,output_height)>max_side OR
          least(output_width,output_height)>short_side OR
          (media.kind='video' AND (output_duration IS NULL OR output_duration NOT BETWEEN (policy->>'minDurationMs')::integer AND (policy->>'maxDurationMs')::integer))
          OR (media.kind='photo' AND output_duration IS NOT NULL) THEN RETURN '{"outcome":"invalid"}'; END IF;
        IF media.replace_id IS NOT NULL THEN
          UPDATE ibeseech.profile_media m SET state='deleted' WHERE m.id=media.replace_id AND m.profile_id=profile AND m.state='review'
            RETURNING * INTO replacement;
        END IF;
        IF replacement.id IS NULL AND (SELECT count(*) FROM ibeseech.profile_media m
          WHERE m.profile_id=profile AND m.kind=media.kind AND m.state='review')>=
          (CASE media.kind WHEN 'photo' THEN (policy->>'maxPhotos')::integer ELSE (policy->>'maxVideos')::integer END)
          THEN RETURN '{"outcome":"conflict"}'; END IF;
        UPDATE ibeseech.profile_media m SET state='review',width=output_width,height=output_height,duration_ms=output_duration,
          processed_bytes=output_bytes,position=coalesce(replacement.position,(
            SELECT coalesce(max(p.position)+1,0) FROM ibeseech.profile_media p WHERE p.profile_id=profile AND p.kind=media.kind AND p.state='review'
          )) WHERE m.id=media.id RETURNING * INTO media;
      ELSE
        UPDATE ibeseech.profile_media m SET state=CASE action WHEN 'reject' THEN 'rejected' ELSE 'pending' END,attempt_id=NULL
          WHERE m.id=media.id RETURNING * INTO media;
      END IF;
    END IF;
  END IF;

  SELECT count(*) INTO eligible_photos FROM ibeseech.profile_media m WHERE m.profile_id=profile AND m.kind='photo' AND m.state='review';
  SELECT EXISTS (
    SELECT FROM ibeseech.device_dating_location l
    JOIN ibeseech.location_catalog c ON c.version=l.version
    WHERE l.profile_id=profile AND c.active AND c.version=expected_catalog
      AND l.expires_at>statement_timestamp()
  ) INTO usable_location;
  RETURN jsonb_build_object('outcome','ok','policy',policy,'selected',to_jsonb(media),'photoCount',eligible_photos,
    'mediaComplete',eligible_photos>=(policy->>'minPhotos')::integer,'discoveryEligible',false,
    'eligibility',jsonb_build_object('ageEligible',true,'requiredProfileFieldsComplete',true,'currentLegalAcceptance',true,
      'usableDatingLocation',usable_location,'levelOneVerification','pending','finalProfileReview','pending'),
    'items',coalesce((SELECT jsonb_agg(jsonb_build_object('id',m.id,'kind',m.kind,'state',m.state,'position',m.position,
      'expiresAt',m.expires_at,'mime',m.original_mime,'bytes',m.declared_bytes) ORDER BY m.position NULLS LAST,m.created_at,m.id)
      FROM ibeseech.profile_media m WHERE m.profile_id=profile AND m.state<>'deleted'
      AND (m.state='review' OR m.expires_at>statement_timestamp())), '[]'::jsonb));
END
$$;

CREATE OR REPLACE FUNCTION ibeseech.profile_completion(
  owner_id uuid, session_id uuid, verified_digest text, environment_name text,
  expected_catalog text, reviewed_token text
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  base jsonb;
  location_state jsonb;
  profile uuid;
  completed_at timestamptz;
  photo_ids jsonb;
  minimum_photos integer := (ibeseech.profile_media_policy()->>'minPhotos')::integer;
  missing text[];
  birthday date;
  today date := (statement_timestamp() AT TIME ZONE 'UTC')::date;
  review_token text;
  ready boolean;
  location_ready boolean;
BEGIN
  -- The shared owner path holds the transaction-scoped account lock and checks
  -- active session custody, current legal receipts and restrictions.
  base := ibeseech.onboarding_draft(owner_id,session_id,verified_digest,environment_name,1,NULL,NULL,NULL);
  IF base->>'outcome'<>'ok' THEN RETURN base; END IF;
  IF reviewed_token IS NOT NULL AND reviewed_token !~ '^[0-9a-f]{64}$' THEN
    RETURN '{"outcome":"invalid"}';
  END IF;

  SELECT a.onboarding_completed_at,p.id INTO completed_at,profile
  FROM ibeseech.accounts a LEFT JOIN ibeseech.member_profiles p ON p.account_id=a.id WHERE a.id=owner_id;
  SELECT coalesce(jsonb_agg(m.id ORDER BY m.position,m.id),'[]'::jsonb) INTO photo_ids
  FROM ibeseech.profile_media m WHERE m.profile_id=profile AND m.kind='photo' AND m.state='review';
  SELECT array_agg(f->>'key' ORDER BY ordinal) INTO missing
  FROM jsonb_array_elements(base->'fields') WITH ORDINALITY AS fields(f,ordinal)
  WHERE (f->>'required')::boolean AND (
    jsonb_typeof(base->'answers'->(f->>'key')) IS DISTINCT FROM 'string' OR
    base->'answers'->>(f->>'key') !~ '[^[:space:]]' OR
    char_length(base->'answers'->>(f->>'key'))>(f->>'max')::integer
  );
  missing := coalesce(missing,ARRAY[]::text[]);
  IF NOT ('birthDate'=ANY(missing)) THEN
    BEGIN
      IF base->'answers'->>'birthDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
        birthday := (base->'answers'->>'birthDate')::date;
      END IF;
    EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN
      birthday := NULL;
    END;
    IF birthday IS NULL OR birthday>today OR extract(year FROM today)-extract(year FROM birthday)
      - (to_char(today,'MM-DD') < to_char(birthday,'MM-DD'))::integer < 18 THEN
      missing := array_append(missing,'birthDate');
    END IF;
  END IF;

  location_state := ibeseech.dating_preferences_with_location(
    owner_id,session_id,verified_digest,environment_name,1,NULL,NULL,NULL,NULL,expected_catalog);
  IF location_state->>'outcome'<>'ok' THEN RETURN location_state; END IF;
  location_ready := coalesce((location_state->>'realLocation')::boolean,false)
    AND jsonb_typeof(location_state->'deviceCity')='object'
    AND coalesce((location_state->>'usableDatingLocation')::boolean,false);
  ready := cardinality(missing)=0 AND location_ready AND jsonb_array_length(photo_ids)>=minimum_photos;
  review_token := encode(sha256(convert_to(jsonb_build_array(
    owner_id,base->'revision',location_state->'revision',location_state->'location'->>'code',
    photo_ids,minimum_photos,missing
  )::text,'UTF8')),'hex');

  IF reviewed_token IS NOT NULL AND completed_at IS NULL THEN
    IF NOT ready OR reviewed_token IS DISTINCT FROM review_token THEN
      RETURN '{"outcome":"conflict"}';
    END IF;
    UPDATE ibeseech.accounts SET onboarding_completed_at=statement_timestamp()
    WHERE id=owner_id AND onboarding_completed_at IS NULL
    RETURNING onboarding_completed_at INTO completed_at;
  END IF;
  RETURN base || jsonb_build_object(
    'missingRequired',to_jsonb(missing),'photoCount',jsonb_array_length(photo_ids),'minPhotos',minimum_photos,
    'datingCity',location_state->'deviceCity'->>'label',
    'datingRegionCode',location_state->'deviceCity'->>'regionCode','locationReady',location_ready,'ready',ready,
    'completed',completed_at IS NOT NULL AND completed_at<=statement_timestamp(),'reviewToken',review_token
  );
END
$$;

-- No active executor reads or writes the retired manual location table.
DROP TABLE ibeseech.manual_dating_location;

COMMIT;
