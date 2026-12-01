BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN RAISE EXCEPTION 'Profile media objects require the dedicated migration role' USING ERRCODE='42501';
  END IF;
END
$owner$;

CREATE TABLE ibeseech.profile_media (
  id uuid PRIMARY KEY,
  profile_id uuid NOT NULL REFERENCES ibeseech.member_profiles(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('photo','video')),
  original_mime text NOT NULL,
  declared_bytes integer NOT NULL CHECK (declared_bytes>0),
  replace_id uuid REFERENCES ibeseech.profile_media(id) ON DELETE RESTRICT,
  position integer CHECK (position>=0),
  state text NOT NULL CHECK (state IN ('pending','processing','review','rejected','deleted')),
  expires_at timestamptz NOT NULL,
  original_cleaned boolean NOT NULL DEFAULT false,
  attempt_id uuid,
  width integer CHECK (width>0),
  height integer CHECK (height>0),
  duration_ms integer CHECK (duration_ms>0),
  processed_bytes integer CHECK (processed_bytes>0),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
CREATE INDEX profile_media_owner_idx ON ibeseech.profile_media(profile_id,kind,state);
CREATE INDEX profile_media_cleanup_idx ON ibeseech.profile_media(expires_at) WHERE NOT original_cleaned;

CREATE TABLE ibeseech.profile_media_attempts (
  id uuid PRIMARY KEY,
  media_id uuid NOT NULL REFERENCES ibeseech.profile_media(id) ON DELETE RESTRICT,
  deadline timestamptz NOT NULL,
  cleaned boolean NOT NULL DEFAULT false
);
CREATE INDEX profile_media_attempt_cleanup_idx ON ibeseech.profile_media_attempts(deadline) WHERE NOT cleaned;

DO $access$
DECLARE target text;
BEGIN
  FOREACH target IN ARRAY ARRAY['profile_media','profile_media_attempts'] LOOP
    EXECUTE format('ALTER TABLE ibeseech.%I ENABLE ROW LEVEL SECURITY',target);
    EXECUTE format('ALTER TABLE ibeseech.%I FORCE ROW LEVEL SECURITY',target);
    EXECUTE format('REVOKE ALL ON ibeseech.%I FROM PUBLIC, ibeseech_runtime, ibeseech_staff_runtime',target);
    EXECUTE format('CREATE POLICY media_owner ON ibeseech.%I TO ibeseech_migrator USING (true) WITH CHECK (true)',target);
  END LOOP;
END
$access$;

CREATE FUNCTION ibeseech.profile_media_policy() RETURNS jsonb LANGUAGE sql IMMUTABLE
SET search_path=pg_catalog,pg_temp AS $$
  SELECT '{"minPhotos":2,"maxPhotos":10,"maxVideos":1,"photoOriginalMax":15000000,
    "videoOriginalMax":25000000,"photoTargetMin":200000,"photoTargetMax":500000,
    "videoTargetMin":2000000,"videoTargetMax":3000000,"photoMaxSide":1920,"photoShortSide":1080,
    "videoMaxSide":1280,"videoShortSide":720,"minDurationMs":5000,"maxDurationMs":10000,
    "quotaBytes":175000000,"uploadSeconds":300,"attemptSeconds":120,"dailyIntents":40,
    "photoTypes":["image/jpeg","image/png","image/webp"],"videoTypes":["video/mp4","video/quicktime"]}'::jsonb;
$$;
REVOKE ALL ON FUNCTION ibeseech.profile_media_policy() FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;

CREATE FUNCTION ibeseech.profile_media_command(
  owner_id uuid, session_id uuid, verified_digest text, environment_name text,
  action text, media_id uuid, params jsonb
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
  SELECT environment_name='local' AND EXISTS (SELECT FROM ibeseech.dating_location l WHERE l.profile_id=profile)
    INTO usable_location;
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

CREATE FUNCTION ibeseech.profile_media_cleanup(
  original uuid DEFAULT NULL, derivative uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  IF original IS NOT NULL THEN
    UPDATE ibeseech.profile_media m SET original_cleaned=true WHERE m.id=original AND m.expires_at+interval '2 minutes'<statement_timestamp();
  ELSIF derivative IS NOT NULL THEN
    UPDATE ibeseech.profile_media_attempts a SET cleaned=true FROM ibeseech.profile_media m
      WHERE a.id=derivative AND a.media_id=m.id AND a.deadline+interval '2 minutes'<statement_timestamp()
        AND NOT (m.state='review' AND m.attempt_id IS NOT DISTINCT FROM a.id);
    UPDATE ibeseech.profile_media m SET processed_bytes=NULL,attempt_id=NULL
      WHERE m.attempt_id=derivative AND m.state IN ('deleted','rejected') AND EXISTS (
        SELECT FROM ibeseech.profile_media_attempts a WHERE a.id=derivative AND a.cleaned);
  END IF;
  RETURN jsonb_build_object(
    'originals',coalesce((SELECT jsonb_agg(id) FROM (SELECT id FROM ibeseech.profile_media
      WHERE NOT original_cleaned AND expires_at+interval '2 minutes'<statement_timestamp() ORDER BY expires_at LIMIT 12) p),'[]'::jsonb),
    'derivatives',coalesce((SELECT jsonb_agg(id) FROM (
      SELECT a.id FROM ibeseech.profile_media_attempts a JOIN ibeseech.profile_media m ON m.id=a.media_id WHERE NOT a.cleaned
        AND a.deadline+interval '2 minutes'<statement_timestamp()
        AND NOT (m.state='review' AND m.attempt_id IS NOT DISTINCT FROM a.id) ORDER BY a.deadline LIMIT 12
    ) p),'[]'::jsonb)
  );
END
$$;

REVOKE ALL ON FUNCTION ibeseech.profile_media_command(uuid,uuid,text,text,text,uuid,jsonb),
  ibeseech.profile_media_cleanup(uuid,uuid) FROM PUBLIC,ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.profile_media_command(uuid,uuid,text,text,text,uuid,jsonb),
  ibeseech.profile_media_cleanup(uuid,uuid) TO ibeseech_runtime;
COMMIT;
