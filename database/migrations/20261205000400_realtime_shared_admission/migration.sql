BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN RAISE EXCEPTION 'Shared real-time admission requires the dedicated migrator' USING ERRCODE='42501'; END IF;
END
$owner$;

-- Reuse the existing lease and successful-admission windows. The account
-- lock also serializes with the original admission routine and session
-- mutations. Revocation leaves the counted window in place until expiry.
CREATE FUNCTION ibeseech.rt_connect_shared_development(sid uuid, aid uuid, digest text, fence uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE n timestamptz; admitted bigint; active bigint; earliest_reset timestamptz;
BEGIN
  IF sid IS NULL OR aid IS NULL OR digest IS NULL OR fence IS NULL THEN RETURN NULL; END IF;
  PERFORM ibeseech.lock_session_account(aid);
  n := clock_timestamp();

  SELECT coalesce(sum(c.attempts) FILTER (WHERE c.reset_at>n),0),
    count(*) FILTER (WHERE c.generation IS NOT NULL AND c.lease_until>n),
    min(c.reset_at) FILTER (WHERE c.reset_at>n)
  INTO admitted, active, earliest_reset
  FROM ibeseech.account_sessions s
  JOIN ibeseech.rt_connection c ON c.session_id=s.id
  WHERE s.account_id=aid AND s.environment='development' AND c.environment='development'
    AND (c.reset_at>n OR (c.generation IS NOT NULL AND c.lease_until>n));

  IF admitted>=12 THEN
    RETURN jsonb_build_object('retry',greatest(1,ceil(extract(epoch FROM earliest_reset-n))));
  END IF;
  IF active>=4 THEN RETURN jsonb_build_object('retry',15); END IF;
  RETURN ibeseech.rt_connect(sid,aid,digest,'development',fence);
END
$$;

REVOKE ALL ON FUNCTION ibeseech.rt_connect_shared_development(uuid,uuid,text,uuid)
  FROM PUBLIC,ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.rt_connect_shared_development(uuid,uuid,text,uuid)
  TO ibeseech_runtime;

COMMIT;
