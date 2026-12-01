BEGIN;

DO $$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN RAISE EXCEPTION 'Location requires the dedicated migrator' USING ERRCODE='42501';
  END IF;
END
$$;

-- These are geographic reference codes. Operational market policy is separate.
COMMENT ON TABLE ibeseech.location_market_reference IS
  'Versioned geographic boundaries for approximate device resolution only';
COMMENT ON COLUMN ibeseech.location_city_reference.market_code IS
  'Geographic reference code for a city, with no market authorization effect';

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
      IF (SELECT count(*) FROM jsonb_object_keys(supplied_value))<>4
        OR jsonb_typeof(supplied_value->'latitudeCell') IS DISTINCT FROM 'number'
        OR jsonb_typeof(supplied_value->'longitudeCell') IS DISTINCT FROM 'number'
        OR jsonb_typeof(supplied_value->'capturedAtMs') IS DISTINCT FROM 'number'
        OR coalesce(supplied_value->>'latitudeCell','') !~ '^-?[0-9]{1,4}$'
        OR coalesce(supplied_value->>'longitudeCell','') !~ '^-?[0-9]{1,4}$'
        OR coalesce(supplied_value->>'capturedAtMs','') !~ '^[0-9]{1,14}$'
        OR challenge_row.session_id IS DISTINCT FROM session_id OR challenge_row.challenge IS NULL
        OR supplied_value->>'challenge' IS DISTINCT FROM challenge_row.challenge::text
        OR challenge_row.issued_at<=now_at-interval '90 seconds' THEN RETURN '{"outcome":"invalid"}'; END IF;
      UPDATE ibeseech.device_location_challenge SET challenge=NULL WHERE profile_id=profile;
      lat := (supplied_value->>'latitudeCell')::integer;
      lon := (supplied_value->>'longitudeCell')::integer;
      IF lat NOT BETWEEN -4500 AND 4499 OR lon NOT BETWEEN -9000 AND 8999
        OR (supplied_value->>'capturedAtMs')::bigint NOT BETWEEN
          extract(epoch FROM now_at-interval '15 minutes')*1000 AND extract(epoch FROM now_at+interval '60 seconds')*1000
        THEN RETURN '{"outcome":"invalid"}'; END IF;
      grid := extensions.st_makeenvelope(lon*0.02,lat*0.02,(lon+1)*0.02,(lat+1)*0.02,4326);
      SELECT min(b.market_code) INTO market FROM ibeseech.location_market_reference b
        WHERE b.version=catalog AND extensions.st_intersects(b.boundary,grid)
        HAVING count(*)=1 AND bool_and(extensions.st_containsproperly(b.boundary,grid));
      point := extensions.st_centroid(grid)::extensions.geography;
      SELECT c.geoname_id INTO selected_city FROM ibeseech.location_city_reference c WHERE c.version=catalog
        AND c.market_code=market AND extensions.st_dwithin(c.center,point,50000)
        AND EXISTS (SELECT FROM ibeseech.location_market_reference b
          WHERE (b.version,b.market_code)=(c.version,c.market_code)
            AND extensions.st_covers(b.boundary,c.center::extensions.geometry))
        ORDER BY extensions.st_distance(c.center,point),c.geoname_id LIMIT 1;
      IF selected_city IS NULL THEN
        DELETE FROM ibeseech.device_dating_location WHERE profile_id=profile;
      ELSE
        INSERT INTO ibeseech.device_dating_location VALUES(profile,catalog,selected_city,now_at,now_at+interval '24 hours')
        ON CONFLICT (profile_id) DO UPDATE SET version=excluded.version,city_id=excluded.city_id,
          observed_at=excluded.observed_at,expires_at=excluded.expires_at;
      END IF;
    END IF;
  END IF;

  DELETE FROM ibeseech.device_dating_location WHERE profile_id=profile AND expires_at<=now_at;
  SELECT jsonb_build_object('code',c.geoname_id::text,'label',c.label,'source','manual') INTO manual_city
    FROM ibeseech.manual_dating_location l JOIN ibeseech.location_city_reference c
      ON (c.version,c.geoname_id)=(l.version,l.city_id) WHERE l.profile_id=profile;
  SELECT jsonb_build_object('code',c.geoname_id::text,'label',c.label,'source','foreground',
    'observedAt',l.observed_at,'expiresAt',l.expires_at) INTO device_city
    FROM ibeseech.device_dating_location l JOIN ibeseech.location_city_reference c
      ON (c.version,c.geoname_id)=(l.version,l.city_id) WHERE l.profile_id=profile AND l.version=catalog AND l.expires_at>now_at;
  SELECT issued_at+interval '15 minutes' INTO acquisition_after
    FROM ibeseech.device_location_challenge WHERE profile_id=profile;
  -- Geographic references never grant operational market or discovery eligibility.
  RETURN base || jsonb_build_object('syntheticLocation',false,'realLocation',catalog IS NOT NULL,'location',coalesce(manual_city,device_city),
    'manualCity',manual_city,'deviceCity',device_city,'challenge',nonce,'automaticRefreshAfter',acquisition_after,
    'usableDatingLocation',coalesce(manual_city,device_city) IS NOT NULL,'cities',coalesce((
      SELECT jsonb_agg(jsonb_build_object('code',c.geoname_id::text,'label',c.label) ORDER BY c.label,c.geoname_id)
      FROM (SELECT geoname_id,label FROM ibeseech.location_city_reference WHERE version=catalog
        AND (city_search='' OR starts_with(lower(label),city_search) OR starts_with(lower(market_code),city_search))
        ORDER BY label,geoname_id LIMIT 30) c
    ),'[]'));
END
$$;

-- The media summary uses the same private location eligibility and catalog pin.
DROP FUNCTION ibeseech.profile_media_command(uuid,uuid,text,text,text,uuid,jsonb);
CREATE FUNCTION ibeseech.profile_media_command(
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
  SELECT CASE WHEN environment_name='local' AND expected_catalog IS NULL THEN
    EXISTS (SELECT FROM ibeseech.dating_location l WHERE l.profile_id=profile)
  ELSE
    EXISTS (SELECT FROM ibeseech.manual_dating_location l WHERE l.profile_id=profile)
    OR EXISTS (SELECT FROM ibeseech.device_dating_location l
      JOIN ibeseech.location_catalog c ON c.version=l.version
      WHERE l.profile_id=profile AND c.active AND c.version=expected_catalog
        AND l.expires_at>statement_timestamp())
  END INTO usable_location;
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

REVOKE ALL ON FUNCTION ibeseech.profile_media_command(uuid,uuid,text,text,text,uuid,jsonb,text)
  FROM PUBLIC, ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.profile_media_command(uuid,uuid,text,text,text,uuid,jsonb,text)
  TO ibeseech_runtime;

COMMIT;
