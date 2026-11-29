-- Executed only by apply.mjs after the scoped Development catalog guard.
-- The bootstrap operator can SET ROLE explicitly for maintenance; application
-- roles are not members of any other role.
SET LOCAL createrole_self_grant = 'set';

CREATE ROLE ibeseech_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
  NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 4;
CREATE ROLE ibeseech_migrator NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
  NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2;
CREATE SCHEMA ibeseech AUTHORIZATION ibeseech_migrator;

SET LOCAL ROLE ibeseech_migrator;
REVOKE ALL ON SCHEMA ibeseech FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA ibeseech TO ibeseech_runtime;

-- Runtime receives explicit grants per future reviewed migration.
ALTER DEFAULT PRIVILEGES IN SCHEMA ibeseech
  REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated, service_role, ibeseech_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA ibeseech
  REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated, service_role, ibeseech_runtime;
-- PostgreSQL supplies PUBLIC grants globally at object creation. A schema
-- level revoke cannot cancel them. Only this dedicated creator is affected.
ALTER DEFAULT PRIVILEGES
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES
  REVOKE USAGE ON TYPES FROM PUBLIC;
RESET ROLE;

ALTER ROLE ibeseech_runtime IN DATABASE postgres SET search_path TO pg_catalog, ibeseech, pg_temp;
ALTER ROLE ibeseech_migrator IN DATABASE postgres SET search_path TO pg_catalog, ibeseech, pg_temp;
