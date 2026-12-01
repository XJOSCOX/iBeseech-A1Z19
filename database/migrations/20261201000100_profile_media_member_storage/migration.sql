BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN RAISE EXCEPTION 'Profile media storage requires the dedicated migration role' USING ERRCODE='42501';
  END IF;
END
$owner$;

ALTER TABLE ibeseech.profile_media ADD COLUMN member_storage boolean NOT NULL DEFAULT false;

ALTER FUNCTION ibeseech.profile_media_command(uuid,uuid,text,text,text,uuid,jsonb,text)
  RENAME TO profile_media_command_internal;
REVOKE ALL ON FUNCTION ibeseech.profile_media_command_internal(uuid,uuid,text,text,text,uuid,jsonb,text)
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;

CREATE FUNCTION ibeseech.profile_media_member_command(
  owner_id uuid, session_id uuid, verified_digest text, environment_name text,
  action text, media_id uuid, params jsonb, expected_catalog text, use_member_storage boolean
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  prior_storage boolean;
  result jsonb;
BEGIN
  IF media_id IS NOT NULL THEN
    -- Serialize the layout decision with the existing account-owned mutation.
    PERFORM ibeseech.lock_session_account(owner_id);
    SELECT m.member_storage INTO prior_storage
    FROM ibeseech.profile_media m JOIN ibeseech.member_profiles p ON p.id=m.profile_id
    WHERE m.id=media_id AND p.account_id=owner_id;
    IF prior_storage AND NOT use_member_storage THEN
      RETURN '{"outcome":"denied"}';
    END IF;
  END IF;

  result := ibeseech.profile_media_command_internal(
    owner_id,session_id,verified_digest,environment_name,action,media_id,params,expected_catalog);
  IF use_member_storage AND action='init' AND prior_storage IS NULL AND result->>'outcome'='ok'
    AND jsonb_typeof(result->'selected')='object' THEN
    UPDATE ibeseech.profile_media SET member_storage=true WHERE id=media_id;
    result := jsonb_set(result,'{selected,member_storage}','true'::jsonb);
  END IF;
  RETURN result;
END
$$;

-- Preserve the old server contract during a rolling deployment or rollback.
CREATE FUNCTION ibeseech.profile_media_command(
  owner_id uuid, session_id uuid, verified_digest text, environment_name text,
  action text, media_id uuid, params jsonb, expected_catalog text DEFAULT NULL
) RETURNS jsonb LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT ibeseech.profile_media_member_command(
    owner_id,session_id,verified_digest,environment_name,action,media_id,params,expected_catalog,false)
$$;

CREATE FUNCTION ibeseech.profile_media_storage_cleanup(
  original uuid, derivative uuid, include_member_storage boolean
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  IF original IS NOT NULL THEN
    UPDATE ibeseech.profile_media m SET original_cleaned=true
    WHERE m.id=original AND (include_member_storage OR NOT m.member_storage)
      AND m.expires_at+interval '2 minutes'<statement_timestamp();
  ELSIF derivative IS NOT NULL THEN
    UPDATE ibeseech.profile_media_attempts a SET cleaned=true FROM ibeseech.profile_media m
    WHERE a.id=derivative AND a.media_id=m.id AND (include_member_storage OR NOT m.member_storage)
      AND a.deadline+interval '2 minutes'<statement_timestamp()
      AND NOT (m.state='review' AND m.attempt_id IS NOT DISTINCT FROM a.id);
    UPDATE ibeseech.profile_media m SET processed_bytes=NULL,attempt_id=NULL
    WHERE m.attempt_id=derivative AND m.state IN ('deleted','rejected')
      AND (include_member_storage OR NOT m.member_storage) AND EXISTS (
        SELECT FROM ibeseech.profile_media_attempts a WHERE a.id=derivative AND a.cleaned);
  END IF;
  RETURN jsonb_build_object(
    'originals',coalesce((SELECT jsonb_agg(to_jsonb(j)) FROM (
      SELECT m.id,p.account_id,m.kind,m.member_storage
      FROM ibeseech.profile_media m JOIN ibeseech.member_profiles p ON p.id=m.profile_id
      WHERE NOT m.original_cleaned AND (include_member_storage OR NOT m.member_storage)
        AND m.expires_at+interval '2 minutes'<statement_timestamp() ORDER BY m.expires_at,m.id LIMIT 12
    ) j),'[]'::jsonb),
    'derivatives',coalesce((SELECT jsonb_agg(to_jsonb(j)) FROM (
      SELECT a.id,p.account_id,m.kind,m.member_storage
      FROM ibeseech.profile_media_attempts a JOIN ibeseech.profile_media m ON m.id=a.media_id
      JOIN ibeseech.member_profiles p ON p.id=m.profile_id
      WHERE NOT a.cleaned AND (include_member_storage OR NOT m.member_storage)
        AND a.deadline+interval '2 minutes'<statement_timestamp()
        AND NOT (m.state='review' AND m.attempt_id IS NOT DISTINCT FROM a.id)
      ORDER BY a.deadline,a.id LIMIT 12
    ) j),'[]'::jsonb)
  );
END
$$;

CREATE OR REPLACE FUNCTION ibeseech.profile_media_cleanup(
  original uuid DEFAULT NULL, derivative uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT jsonb_build_object(
    'originals',jsonb_path_query_array(jobs,'$.originals[*].id'),
    'derivatives',jsonb_path_query_array(jobs,'$.derivatives[*].id'))
  FROM ibeseech.profile_media_storage_cleanup(original,derivative,false) AS jobs
$$;

REVOKE ALL ON FUNCTION
  ibeseech.profile_media_member_command(uuid,uuid,text,text,text,uuid,jsonb,text,boolean),
  ibeseech.profile_media_command(uuid,uuid,text,text,text,uuid,jsonb,text),
  ibeseech.profile_media_storage_cleanup(uuid,uuid,boolean)
  FROM PUBLIC,ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION
  ibeseech.profile_media_member_command(uuid,uuid,text,text,text,uuid,jsonb,text,boolean),
  ibeseech.profile_media_command(uuid,uuid,text,text,text,uuid,jsonb,text),
  ibeseech.profile_media_storage_cleanup(uuid,uuid,boolean)
  TO ibeseech_runtime;

COMMIT;
