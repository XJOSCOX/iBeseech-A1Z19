-- Authorized local operator only. Supply a unique password privately and
-- enable LOGIN for the dedicated local runtime through the local role tool.
CREATE ROLE ibeseech_staff_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
  NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 4;
