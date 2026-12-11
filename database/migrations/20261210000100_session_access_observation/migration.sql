BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'Session observation requires the dedicated migrator' USING ERRCODE = '42501';
  END IF;
END
$owner$;

-- Observational authority only. Atomic admission and all session writes
-- still acquire the account lock and revalidate the current credential.
CREATE FUNCTION ibeseech.observe_session_access(
  session_id uuid, request_environment text, candidate_digests text[]
) RETURNS TABLE (account_id uuid, matched_digest text, outcome text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $function$
DECLARE
  observed_at timestamptz := clock_timestamp();
BEGIN
  IF session_id IS NULL OR request_environment IS NULL
    OR request_environment NOT IN ('local', 'development')
    OR array_ndims(candidate_digests) IS DISTINCT FROM 1
    OR cardinality(candidate_digests) NOT BETWEEN 1 AND 4
  THEN RETURN; END IF;

  IF EXISTS (
    SELECT FROM unnest(candidate_digests) AS candidates(digest)
    WHERE digest IS NULL OR length(digest) NOT BETWEEN 66 AND 89
      OR digest !~ '^[A-Za-z0-9_-]{1,24}[.][a-f0-9]{64}$'
  ) OR (
    SELECT count(DISTINCT split_part(digest, '.', 1))
    FROM unnest(candidate_digests) AS candidates(digest)
  ) <> cardinality(candidate_digests)
  THEN RETURN; END IF;

  RETURN QUERY
  SELECT s.account_id, s.access_digest,
    CASE
      WHEN least(s.absolute_deadline, s.idle_deadline, s.refresh_until) <= observed_at
      THEN 'needs_locked_expiry_check'
      ELSE 'active'
    END
  FROM ibeseech.account_sessions AS s
  WHERE s.id = session_id AND s.environment = request_environment
    AND s.state = 'ACTIVE' AND s.access_digest = ANY (candidate_digests)
    AND (
      least(s.absolute_deadline, s.idle_deadline, s.refresh_until) <= observed_at
      OR s.expires_at > observed_at
    );
END
$function$;

REVOKE ALL ON FUNCTION ibeseech.observe_session_access(uuid, text, text[])
  FROM PUBLIC, ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.observe_session_access(uuid, text, text[])
  TO ibeseech_runtime;

COMMIT;
