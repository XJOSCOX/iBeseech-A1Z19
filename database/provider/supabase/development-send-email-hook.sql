-- Install only in the separately authorized Supabase Development project.
-- Select this policy using the Send Email hook setting. It replaces delivery.
BEGIN;

CREATE FUNCTION ibeseech_dev_auth_hook.deny_authentication_email(event jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SECURITY INVOKER
SET search_path TO pg_catalog
AS $hook$
  SELECT '{"error":{"http_code":403,"message":"Authentication email is unavailable."}}'::jsonb;
$hook$;

REVOKE ALL ON FUNCTION ibeseech_dev_auth_hook.deny_authentication_email(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION ibeseech_dev_auth_hook.deny_authentication_email(jsonb)
  TO supabase_auth_admin;

COMMIT;
