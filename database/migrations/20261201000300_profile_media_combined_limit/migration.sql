BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN RAISE EXCEPTION 'Profile media requires the dedicated migration role' USING ERRCODE='42501'; END IF;
END
$owner$;

CREATE OR REPLACE FUNCTION ibeseech.profile_media_policy() RETURNS jsonb LANGUAGE sql IMMUTABLE
SET search_path=pg_catalog,pg_temp AS $$
  SELECT '{"minPhotos":2,"maxPhotos":10,"maxVideos":1,"maxItems":10,"photoOriginalMax":15000000,
    "videoOriginalMax":25000000,"photoTargetMin":200000,"photoTargetMax":500000,
    "videoTargetMin":2000000,"videoTargetMax":3000000,"photoMaxSide":1920,"photoShortSide":1080,
    "videoMaxSide":1280,"videoShortSide":720,"minDurationMs":5000,"maxDurationMs":10000,
    "quotaBytes":175000000,"uploadSeconds":300,"attemptSeconds":120,"dailyIntents":40,
    "photoTypes":["image/jpeg","image/png","image/webp"],"videoTypes":["video/mp4","video/quicktime"]}'::jsonb;
$$;

CREATE FUNCTION ibeseech.profile_media_occupied_slots(owner_id uuid) RETURNS integer
LANGUAGE sql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
  SELECT count(DISTINCT CASE
    WHEN m.state<>'review' AND EXISTS (
      SELECT FROM ibeseech.profile_media replacement
      WHERE replacement.id=m.replace_id AND replacement.profile_id=m.profile_id AND replacement.state='review'
    ) THEN m.replace_id ELSE m.id END)::integer
  FROM ibeseech.profile_media m
  JOIN ibeseech.member_profiles p ON p.id=m.profile_id
  WHERE p.account_id=owner_id
    AND (m.state='review' OR (m.state IN ('pending','processing') AND m.expires_at>statement_timestamp()));
$$;

REVOKE ALL ON FUNCTION ibeseech.profile_media_occupied_slots(uuid) FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;

CREATE OR REPLACE FUNCTION ibeseech.profile_media_member_command(
  owner_id uuid, session_id uuid, verified_digest text, environment_name text,
  action text, media_id uuid, params jsonb, expected_catalog text, use_member_storage boolean
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  prior_storage boolean;
  prior_slots integer;
  occupied_slots integer;
  result jsonb;
BEGIN
  IF media_id IS NOT NULL THEN
    PERFORM ibeseech.lock_session_account(owner_id);
    SELECT m.member_storage INTO prior_storage
    FROM ibeseech.profile_media m JOIN ibeseech.member_profiles p ON p.id=m.profile_id
    WHERE m.id=media_id AND p.account_id=owner_id;
    IF prior_storage AND NOT use_member_storage THEN
      RETURN '{"outcome":"denied"}';
    END IF;
    IF action IN ('init','complete') THEN
      prior_slots := ibeseech.profile_media_occupied_slots(owner_id);
    END IF;
  END IF;

  -- Roll back a successful inner mutation if it would increase an over-limit library.
  -- This also checks completion when the upload reservation has expired.
  BEGIN
    result := ibeseech.profile_media_command_internal(
      owner_id,session_id,verified_digest,environment_name,action,media_id,params,expected_catalog);
    IF prior_slots IS NOT NULL AND result->>'outcome'='ok' THEN
      occupied_slots := ibeseech.profile_media_occupied_slots(owner_id);
      IF occupied_slots>prior_slots AND occupied_slots>(ibeseech.profile_media_policy()->>'maxItems')::integer THEN
        RAISE EXCEPTION USING ERRCODE='IB010', MESSAGE='Profile media limit reached';
      END IF;
    END IF;
  EXCEPTION WHEN SQLSTATE 'IB010' THEN
    RETURN '{"outcome":"conflict"}';
  END;

  IF use_member_storage AND action='init' AND prior_storage IS NULL AND result->>'outcome'='ok'
    AND jsonb_typeof(result->'selected')='object' THEN
    UPDATE ibeseech.profile_media SET member_storage=true WHERE id=media_id;
    result := jsonb_set(result,'{selected,member_storage}','true'::jsonb);
  END IF;
  RETURN result;
END
$$;

COMMIT;
