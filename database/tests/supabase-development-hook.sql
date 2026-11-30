-- Run against disposable PostgreSQL after installing the hook with fixture roles.
DO $test$
DECLARE
  routine regprocedure := 'ibeseech_dev_auth_hook.custom_access_token(jsonb)'::regprocedure;
  email_routine regprocedure := 'ibeseech_dev_auth_hook.deny_authentication_email(jsonb)'::regprocedure;
  candidate name;
BEGIN
  IF NOT has_function_privilege('supabase_auth_admin', routine, 'EXECUTE')
    OR NOT has_function_privilege('supabase_auth_admin', email_routine, 'EXECUTE')
    OR NOT has_schema_privilege('supabase_auth_admin', 'ibeseech_dev_auth_hook', 'USAGE')
  THEN
    RAISE EXCEPTION 'Auth service requires narrowly scoped access';
  END IF;
  FOREACH candidate IN ARRAY ARRAY['anon','authenticated','service_role','fixture_public']::name[] LOOP
    IF has_function_privilege(candidate, routine, 'EXECUTE')
      OR has_function_privilege(candidate, email_routine, 'EXECUTE')
      OR has_schema_privilege(candidate, 'ibeseech_dev_auth_hook', 'USAGE')
    THEN
      RAISE EXCEPTION 'Unexpected hook grant';
    END IF;
  END LOOP;
END;
$test$;

SET ROLE supabase_auth_admin;
DO $test$
DECLARE
  action text;
  denial constant jsonb := '{"error":{"http_code":403,"message":"Authentication email is unavailable."}}';
BEGIN
  FOREACH action IN ARRAY ARRAY[
    'magiclink', 'otp', 'recovery', 'email_change', 'signup', 'invite', 'reauthentication',
    'password_changed_notification', 'unrecognized'
  ] LOOP
    IF ibeseech_dev_auth_hook.deny_authentication_email(
      jsonb_build_object('email_data', jsonb_build_object(
        'email_action_type', action, 'token', 'synthetic-value'
      ))
    ) IS DISTINCT FROM denial THEN
      RAISE EXCEPTION 'Email hook must always return a fixed denial';
    END IF;
  END LOOP;

  IF ibeseech_dev_auth_hook.deny_authentication_email('{}') IS DISTINCT FROM denial
    OR ibeseech_dev_auth_hook.deny_authentication_email(NULL) IS DISTINCT FROM denial
  THEN
    RAISE EXCEPTION 'Missing email payload must fail closed';
  END IF;
END;
$test$;

DO $test$
DECLARE
  event jsonb := '{
    "user_id":"10000000-0000-4000-8000-000000000000",
    "authentication_method":"password",
    "claims":{
      "sub":"10000000-0000-4000-8000-000000000000",
      "session_id":"20000000-0000-4000-8000-000000000000",
      "role":"authenticated",
      "is_anonymous":false,
      "amr":[{"method":"password","timestamp":1}],
      "ibeseech_environment":"production",
      "user_metadata":{"ibeseech_environment":"staging"}
    }
  }'::jsonb;
  expected jsonb := jsonb_set(event -> 'claims', '{ibeseech_environment}', '"development"');
  invalid jsonb;
BEGIN
  IF ibeseech_dev_auth_hook.custom_access_token(event) -> 'claims' IS DISTINCT FROM expected
    OR ibeseech_dev_auth_hook.custom_access_token(
      jsonb_set(event, '{authentication_method}', '"token_refresh"')
    ) -> 'claims' IS DISTINCT FROM expected
  THEN
    RAISE EXCEPTION 'Password and refresh must carry an authoritative claim and preserve other claims';
  END IF;

  FOREACH invalid IN ARRAY ARRAY[
    NULL::jsonb,
    '{}'::jsonb,
    event #- '{claims,is_anonymous}',
    jsonb_set(event, '{claims,is_anonymous}', 'true'),
    jsonb_set(event, '{claims,role}', '"anon"'),
    jsonb_set(event, '{claims,session_id}', 'null'),
    jsonb_set(event, '{claims,session_id}', '"invalid"'),
    jsonb_set(jsonb_set(event, '{claims,sub}', '"invalid"'), '{user_id}', '"invalid"'),
    jsonb_set(event, '{claims,sub}', '"unknown"'),
    jsonb_set(event, '{authentication_method}', '"recovery"'),
    jsonb_set(event, '{authentication_method}', '"otp"'),
    jsonb_set(event, '{authentication_method}', '"oauth"'),
    jsonb_set(event, '{claims,amr}', '{}'),
    jsonb_set(event, '{claims,amr}', '[{"method":"recovery"}]'),
    jsonb_set(event, '{claims,amr}', '[{"method":"password"},{}]')
  ] LOOP
    IF (ibeseech_dev_auth_hook.custom_access_token(invalid) #>> '{error,http_code}') IS DISTINCT FROM '403' THEN
      RAISE EXCEPTION 'Unapproved token issuance failed to close';
    END IF;
  END LOOP;
END;
$test$;
RESET ROLE;
