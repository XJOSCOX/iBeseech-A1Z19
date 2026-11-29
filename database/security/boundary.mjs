import assert from 'node:assert/strict';

export async function assertBoundary(client) {
  const { rows } = await client.query(`
    SELECT r.rolname AS role, r.rolcanlogin AS login, r.rolconnlimit AS limit,
      NOT(r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR
        r.rolbypassrls OR r.rolinherit) AS restricted,
      NOT EXISTS (SELECT FROM pg_auth_members m WHERE m.member=r.oid) AS no_parent_roles,
      n.nspowner=r.oid AS owns_app_schema,
      has_schema_privilege(r.oid,n.oid,'USAGE') AS app_usage,
      has_schema_privilege(r.oid,n.oid,'CREATE') AS app_create,
      has_database_privilege(r.oid,current_database(),'CREATE') AS database_create,
      NOT EXISTS (SELECT FROM pg_namespace other
        WHERE other.nspname <> 'ibeseech' AND other.nspname NOT LIKE 'pg_temp_%'
        AND has_schema_privilege(r.oid,other.oid,'CREATE')) AS no_other_schema_create,
      EXISTS (SELECT FROM pg_db_role_setting s JOIN pg_database d ON d.oid=s.setdatabase
        WHERE d.datname=current_database() AND s.setrole=r.oid
        AND 'search_path=pg_catalog, ibeseech, pg_temp'=ANY(s.setconfig)) AS safe_search_path,
      NOT EXISTS (SELECT FROM aclexplode(COALESCE(n.nspacl,acldefault('n',n.nspowner))) x
        WHERE x.grantee<>n.nspowner AND (x.grantee<>'ibeseech_runtime'::regrole
          OR x.privilege_type<>'USAGE' OR x.is_grantable)) AS scope_acl_matches,
      (SELECT count(*)=2 FROM pg_default_acl a WHERE a.defaclrole=n.nspowner
        AND a.defaclnamespace=0 AND a.defaclobjtype IN ('f','T'))
      AND NOT EXISTS (SELECT FROM pg_default_acl a CROSS JOIN LATERAL aclexplode(a.defaclacl) x
        WHERE a.defaclrole=n.nspowner AND a.defaclnamespace IN (0,n.oid)
          AND a.defaclobjtype IN ('r','S','f','T') AND x.grantee<>n.nspowner) AS owner_only_defaults,
      NOT EXISTS (SELECT FROM pg_class c JOIN pg_namespace s ON s.oid=c.relnamespace
        WHERE s.nspname IN ('public','auth','storage','vault','realtime','extensions','supabase_migrations')
        AND c.relkind IN ('r','p','v','m','f') AND has_schema_privilege(r.oid,s.oid,'USAGE')
        AND has_table_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN'))
        AS no_provider_data_grants
    FROM pg_roles r CROSS JOIN pg_namespace n
    WHERE n.nspname='ibeseech' AND r.rolname IN ('ibeseech_runtime','ibeseech_migrator')
    ORDER BY 1
  `);
  assert.equal(rows.length, 2);
  for (const row of rows) {
    const migrator = row.role === 'ibeseech_migrator';
    assert(
      row.restricted &&
        row.no_parent_roles &&
        row.app_usage &&
        !row.database_create &&
        row.no_other_schema_create &&
        row.safe_search_path &&
        row.scope_acl_matches &&
        row.owner_only_defaults &&
        row.no_provider_data_grants &&
        row.owns_app_schema === migrator &&
        row.app_create === migrator &&
        row.limit === (migrator ? 2 : 4),
      'Application role boundary differs from the approved profile.',
    );
  }
  return rows;
}
