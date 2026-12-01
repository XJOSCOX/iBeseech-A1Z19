BEGIN;

DO $$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN RAISE EXCEPTION 'Location requires the dedicated migrator' USING ERRCODE='42501';
  END IF;
END
$$;

-- Keep one current protected point in the existing unlogged, forced-RLS relation.
ALTER TABLE ibeseech.device_dating_location ADD COLUMN precise_point extensions.geography(Point,4326);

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
  manual_city jsonb;
  device_city jsonb;
  acquisition_after timestamptz;
  selected_city integer;
  market text;
  city_search text := '';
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
  IF field_key IN ('deviceChallenge','deviceFix','clearDevice','manualCity','citySearch') THEN
    base := ibeseech.dating_preference_draft(owner_id,session_id,verified_digest,environment_name,
      required_version,NULL,NULL,NULL,NULL);
  ELSE
    base := ibeseech.dating_preference_draft(owner_id,session_id,verified_digest,environment_name,
      required_version,op,expected_revision,field_key,supplied_value);
  END IF;
  IF base->>'outcome'<>'ok' THEN RETURN base; END IF;
  SELECT id INTO profile FROM ibeseech.member_profiles WHERE account_id=owner_id;
  SELECT version INTO catalog FROM ibeseech.location_catalog WHERE active AND version=expected_catalog;
  IF field_key IN ('deviceChallenge','deviceFix','clearDevice','manualCity','citySearch') THEN
    IF profile IS NULL OR op IS NULL OR expected_revision IS DISTINCT FROM (base->>'revision')::integer
      OR (catalog IS NULL AND field_key<>'clearDevice' AND
        (field_key<>'manualCity' OR supplied_value IS DISTINCT FROM 'null'::jsonb))
      THEN RETURN '{"outcome":"conflict"}'; END IF;
  END IF;

  IF field_key='citySearch' THEN
    IF jsonb_typeof(supplied_value) IS DISTINCT FROM 'string' OR char_length(supplied_value#>>'{}')>80
      OR supplied_value#>>'{}' ~ '[[:cntrl:]]' THEN RETURN '{"outcome":"invalid"}'; END IF;
    city_search := lower(trim(supplied_value#>>'{}'));
  ELSIF field_key='manualCity' THEN
    IF supplied_value='null'::jsonb THEN
      DELETE FROM ibeseech.manual_dating_location WHERE profile_id=profile;
    ELSE
      IF coalesce(supplied_value::text,'') !~ '^[1-9][0-9]{0,8}$' THEN RETURN '{"outcome":"invalid"}'; END IF;
      IF NOT EXISTS (
        SELECT FROM ibeseech.location_city_reference WHERE version=catalog AND geoname_id=supplied_value::text::integer
      ) THEN RETURN '{"outcome":"invalid"}'; END IF;
      INSERT INTO ibeseech.manual_dating_location VALUES(profile,catalog,supplied_value::text::integer)
      ON CONFLICT (profile_id) DO UPDATE SET version=excluded.version,city_id=excluded.city_id;
    END IF;
    UPDATE ibeseech.dating_preferences SET revision=revision+1 WHERE profile_id=profile AND revision<2147483647;
    IF NOT FOUND THEN
      INSERT INTO ibeseech.dating_preferences VALUES(profile,required_version,1,'{}')
      ON CONFLICT (profile_id) DO NOTHING;
    END IF;
    base := ibeseech.dating_preference_draft(owner_id,session_id,verified_digest,environment_name,
      required_version,NULL,NULL,NULL,NULL);
  ELSIF field_key='clearDevice' THEN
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
      SELECT min(b.market_code) INTO market FROM ibeseech.location_market_reference b
        WHERE b.version=catalog AND extensions.st_intersects(b.boundary,grid)
        HAVING count(*)=1 AND bool_and(extensions.st_containsproperly(b.boundary,grid));
      point := (CASE WHEN precise THEN grid ELSE extensions.st_centroid(grid) END)::extensions.geography;
      SELECT c.geoname_id INTO selected_city FROM ibeseech.location_city_reference c WHERE c.version=catalog
        AND c.market_code=market AND extensions.st_dwithin(c.center,point,50000)
        AND EXISTS (SELECT FROM ibeseech.location_market_reference b
          WHERE (b.version,b.market_code)=(c.version,c.market_code)
            AND extensions.st_covers(b.boundary,c.center::extensions.geometry))
        ORDER BY extensions.st_distance(c.center,point),c.geoname_id LIMIT 1;
      IF selected_city IS NULL THEN
        DELETE FROM ibeseech.device_dating_location WHERE profile_id=profile;
      ELSE
        INSERT INTO ibeseech.device_dating_location(profile_id,version,city_id,observed_at,expires_at,precise_point)
        VALUES(profile,catalog,selected_city,now_at,now_at+interval '24 hours',CASE WHEN precise THEN point END)
        ON CONFLICT (profile_id) DO UPDATE SET version=excluded.version,city_id=excluded.city_id,
          observed_at=excluded.observed_at,expires_at=excluded.expires_at,precise_point=excluded.precise_point;
      END IF;
    END IF;
  END IF;

  DELETE FROM ibeseech.device_dating_location WHERE profile_id=profile AND expires_at<=now_at;
  SELECT jsonb_build_object('code',c.geoname_id::text,'label',c.label,'source','manual') INTO manual_city
    FROM ibeseech.manual_dating_location l JOIN ibeseech.location_city_reference c
      ON (c.version,c.geoname_id)=(l.version,l.city_id) WHERE l.profile_id=profile;
  SELECT jsonb_build_object('code',c.geoname_id::text,'label',c.label,'source','foreground',
    'observedAt',l.observed_at,'expiresAt',l.expires_at,
    'precision',CASE WHEN l.precise_point IS NULL THEN 'approximate' ELSE 'precise' END) INTO device_city
    FROM ibeseech.device_dating_location l JOIN ibeseech.location_city_reference c
      ON (c.version,c.geoname_id)=(l.version,l.city_id) WHERE l.profile_id=profile AND l.version=catalog AND l.expires_at>now_at;
  SELECT issued_at+interval '15 minutes' INTO acquisition_after
    FROM ibeseech.device_location_challenge WHERE profile_id=profile;
  -- Geographic references never grant operational market or discovery eligibility.
  RETURN base || jsonb_build_object('syntheticLocation',false,'realLocation',catalog IS NOT NULL,'location',coalesce(manual_city,device_city),
    'preciseLocation',catalog IS NOT NULL,'manualCity',manual_city,'deviceCity',device_city,'challenge',nonce,'automaticRefreshAfter',acquisition_after,
    'usableDatingLocation',coalesce(manual_city,device_city) IS NOT NULL,'cities',coalesce((
      SELECT jsonb_agg(jsonb_build_object('code',c.geoname_id::text,'label',c.label) ORDER BY c.label,c.geoname_id)
      FROM (SELECT geoname_id,label FROM ibeseech.location_city_reference WHERE version=catalog
        AND (city_search='' OR starts_with(lower(label),city_search) OR starts_with(lower(market_code),city_search))
        ORDER BY label,geoname_id LIMIT 30) c
    ),'[]'));
END
$$;

-- Internal only. Use these points inside a separately authorized discovery query after
-- eligibility and privacy checks. Member projections continue using catalog city centroids.
CREATE FUNCTION ibeseech.dating_radius_contains(
  viewer_profile uuid, subject_profile uuid, expected_catalog text
) RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  WITH policy AS (SELECT ibeseech.dating_preference_policy() AS limits),
  active AS (SELECT version FROM ibeseech.location_catalog WHERE active AND version=expected_catalog),
  origins AS (
    SELECT p.id, CASE WHEN m.profile_id IS NOT NULL THEN mc.center
      ELSE coalesce(d.precise_point,dc.center) END AS point
    FROM active
    JOIN ibeseech.member_profiles p ON p.id IN (viewer_profile,subject_profile)
    LEFT JOIN ibeseech.manual_dating_location m ON m.profile_id=p.id
    LEFT JOIN ibeseech.location_city_reference mc ON mc.version=active.version AND mc.geoname_id=m.city_id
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
REVOKE ALL ON FUNCTION ibeseech.dating_radius_contains(uuid,uuid,text)
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;

COMMIT;
