-- Install only in the separately authorized Supabase Development project.
-- This provider object is separate from the portable Prisma migration history.
BEGIN;

CREATE SCHEMA ibeseech_dev_auth_hook;
REVOKE ALL ON SCHEMA ibeseech_dev_auth_hook FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA ibeseech_dev_auth_hook TO supabase_auth_admin;

CREATE FUNCTION ibeseech_dev_auth_hook.custom_access_token(event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path TO pg_catalog
AS $hook$
DECLARE
  claims jsonb := event -> 'claims';
  method_history jsonb := claims -> 'amr';
  uuid_format constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
BEGIN
  -- GoTrue passes the latest method separately from session method history.
  IF NOT coalesce(
    jsonb_typeof(claims) = 'object'
    AND claims ->> 'role' = 'authenticated'
    AND claims -> 'is_anonymous' = 'false'::jsonb
    AND (event ->> 'user_id') ~ uuid_format
    AND claims -> 'sub' = event -> 'user_id'
    AND (claims ->> 'session_id') ~ uuid_format
    AND event ->> 'authentication_method' IN ('password', 'token_refresh')
    AND jsonb_typeof(method_history) = 'array',
    false
  ) THEN
    RETURN '{"error":{"http_code":403,"message":"Authentication unavailable."}}'::jsonb;
  END IF;

  IF NOT method_history @> '[{"method":"password"}]'::jsonb
    OR EXISTS (
      SELECT 1
      FROM jsonb_array_elements(method_history) AS history(entry)
      WHERE NOT coalesce(entry ->> 'method' IN ('password', 'token_refresh'), false)
    )
  THEN
    RETURN '{"error":{"http_code":403,"message":"Authentication unavailable."}}'::jsonb;
  END IF;

  -- The installed Development artifact owns this value. User metadata is ignored.
  RETURN jsonb_build_object(
    'claims',
    jsonb_set(claims, '{ibeseech_environment}', '"development"'::jsonb)
  );
END;
$hook$;

REVOKE ALL ON FUNCTION ibeseech_dev_auth_hook.custom_access_token(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION ibeseech_dev_auth_hook.custom_access_token(jsonb)
  TO supabase_auth_admin;

COMMIT;
