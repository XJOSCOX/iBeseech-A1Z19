const managedSchemas = [
  'public',
  'auth',
  'storage',
  'realtime',
  'extensions',
  'vault',
  'supabase_migrations',
];
const applicationRoles = ['ibeseech_runtime', 'ibeseech_migrator'];

export async function catalog(client) {
  const {
    rows: [target],
  } = await client.query(`
    SELECT current_database() = 'postgres' AS expected_database,
      current_user = 'postgres' AND session_user = 'postgres' AS bootstrap,
      current_setting('server_version_num')::integer AS server_version,
      pg_has_role(current_user, d.datdba, 'USAGE') AS database_owner_authority,
      has_database_privilege(current_user, d.oid, 'CREATE') AS database_create,
      (SELECT rolcreaterole FROM pg_roles WHERE rolname = current_user) AS role_create,
      EXISTS (SELECT FROM pg_namespace WHERE nspname = 'ibeseech') AS app_schema,
      (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname IN ('public','ibeseech') AND c.relkind IN ('r','p','v','m','f')) AS public_or_app_relations,
      EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relname = '_prisma_migrations' AND n.nspname IN ('public','ibeseech')) AS migration_history,
      current_setting('transaction_read_only') = 'on' AS read_only,
      EXISTS (SELECT FROM pg_stat_ssl WHERE pid = pg_backend_pid() AND ssl) AS backend_leg_tls
    FROM pg_database d WHERE d.datname = current_database()
  `);
  const roles = (
    await client.query(
      `
    SELECT r.rolname AS role, r.rolcanlogin AS login, r.rolsuper AS superuser,
      r.rolcreaterole AS create_role, r.rolcreatedb AS create_database,
      r.rolreplication AS replication, r.rolbypassrls AS bypass_rls,
      r.rolinherit AS inherit, r.rolconnlimit AS connections,
      ARRAY(SELECT parent.rolname FROM pg_auth_members m JOIN pg_roles parent ON parent.oid=m.roleid
        WHERE m.member=r.oid ORDER BY parent.rolname) AS parents
    FROM pg_roles r WHERE r.rolname = ANY($1) ORDER BY 1
  `,
      [
        [
          'postgres',
          'supabase_admin',
          'anon',
          'authenticated',
          'service_role',
          'authenticator',
          ...applicationRoles,
        ],
      ],
    )
  ).rows;
  const schemas = (
    await client.query(
      `
    SELECT n.nspname AS schema, r.rolname AS owner,
      (SELECT count(*)::int FROM pg_class c WHERE c.relnamespace=n.oid AND c.relkind IN ('r','p')) AS tables,
      (SELECT count(*)::int FROM pg_class c WHERE c.relnamespace=n.oid AND c.relkind IN ('r','p')
        AND c.relrowsecurity) AS rls_tables
    FROM pg_namespace n JOIN pg_roles r ON r.oid=n.nspowner
    WHERE n.nspname = ANY($1) ORDER BY 1
  `,
      [[...managedSchemas, 'ibeseech']],
    )
  ).rows;
  const defaults = (
    await client.query(`
    SELECT owner.rolname AS owner, COALESCE(n.nspname,'global') AS scope,
      a.defaclobjtype AS type, COALESCE(grantee.rolname,'PUBLIC') AS grantee,
      array_agg(DISTINCT x.privilege_type ORDER BY x.privilege_type) AS privileges
    FROM pg_default_acl a JOIN pg_roles owner ON owner.oid=a.defaclrole
    LEFT JOIN pg_namespace n ON n.oid=a.defaclnamespace
    CROSS JOIN LATERAL aclexplode(a.defaclacl) x
    LEFT JOIN pg_roles grantee ON grantee.oid=x.grantee
    WHERE (a.defaclnamespace=0 OR n.nspname IN ('public','ibeseech'))
      AND (x.grantee=0 OR grantee.rolname IN ('anon','authenticated','service_role','ibeseech_runtime'))
    GROUP BY 1,2,3,4 ORDER BY 1,2,3,4
  `)
  ).rows;
  const triggers = (
    await client.query(`
    SELECT e.evtname AS trigger, e.evtevent AS event, e.evtenabled AS enabled,
      n.nspname AS function_schema, p.proname AS function_name
    FROM pg_event_trigger e JOIN pg_proc p ON p.oid=e.evtfoid
    JOIN pg_namespace n ON n.oid=p.pronamespace ORDER BY 1
  `)
  ).rows;
  const {
    rows: [guard],
  } = await client.query(
    `
    SELECT md5(concat_ws('|',
      (SELECT jsonb_agg(jsonb_build_array(nspname,nspowner,nspacl) ORDER BY nspname)
        FROM pg_namespace WHERE nspname = ANY($1)),
      (SELECT jsonb_agg(jsonb_build_array(c.oid,c.relowner,c.relacl,c.relrowsecurity,c.relforcerowsecurity) ORDER BY c.oid)
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=ANY($1)),
      (SELECT jsonb_agg(jsonb_build_array(p.oid,p.proowner,p.proacl) ORDER BY p.oid)
        FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=ANY($1)),
      (SELECT jsonb_agg(jsonb_build_array(a.oid,a.defaclacl) ORDER BY a.oid)
        FROM pg_default_acl a JOIN pg_roles r ON r.oid=a.defaclrole WHERE r.rolname <> ALL($2)),
      (SELECT jsonb_agg(to_jsonb(e) ORDER BY e.oid) FROM pg_event_trigger e)
    )) AS provider_fingerprint
  `,
    [managedSchemas, applicationRoles],
  );
  return { target, roles, schemas, defaults, triggers, ...guard };
}
