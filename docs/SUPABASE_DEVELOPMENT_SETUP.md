# Supabase Development Setup

## Status

The owner created the dedicated `ibeseech-dev` Development project. Dashboard verification showed Free, `XJOSCOX's Org`, and **West US (Oregon)**, AWS `us-west-2`. Dedicated IPv4, point-in-time recovery and custom domain add-ons were disabled. Public signups, anonymous sign-ins, Email, Google and Phone were off. The Users and Storage views showed no users or buckets. Oregon is the intended future Render region, subject to confirmation in its separate task. [Task record](Tasks/Completed/P3-T004.md).

## Dashboard creation

1. Sign in to the [Supabase dashboard](https://supabase.com/dashboard/projects) and choose **New project**. Select GoXavni if it is available on the Free plan and has capacity. Billing is per organization. Supabase allows two active Free projects across organizations where you are an Owner or Administrator. Paused projects do not consume a slot. Free includes a 500 MB database and may pause after a week of insufficient activity. If an eligible Free organization or slot is unavailable, report what the dashboard shows before proceeding. [Billing](https://supabase.com/docs/guides/platform/billing-on-supabase) · [Free capacity](https://supabase.com/kb/faqs/platform/database-only-cost) · [Inactivity](https://supabase.com/kb/faqs/platform/free-project-pausing).
2. Enter `ibeseech-dev` and generate a unique strong database password. Save it in your password manager. The initial preference was East US. The owner's project uses Oregon pooler endpoints, so Oregon is now the intended Render region, subject to confirmation during authorized Render work. Verify the actual project region in the dashboard. [Supabase regions](https://supabase.com/docs/guides/platform/regions) · [Render regions](https://render.com/docs/regions).
3. Verify Free and create the new project. Keep AyiNou and other projects separate. After provisioning, open **Authentication → Configuration** and turn off **Allow new users to sign up** and **Allow anonymous sign-ins**. Leave manual account linking off. Keep the Email provider disabled for this database-only setup and leave Google and Phone disabled. Do not create users, even the two authorized test identities. P4 governs live authentication. [Authentication settings](https://supabase.com/docs/guides/auth/general-configuration).
4. Keep the project empty of application data. Create no tables, migrations, seed records, extra extensions, buckets or integrations. Confirm project creation, the actual organization plan and region, and the two disabled auth toggles using text only. Exclude passwords, keys, connection strings, project references and personal data from the confirmation.

## Dashboard security and incident follow-up

The reported screenshot review under **Integrations → Data API** confirmed that the Data API is disabled. The screen displayed “No schemas can be queried.” Automatic grants for new tables and automatic RLS were outside the visible evidence. Keep the Data API disabled. The applicable database foundation task must verify effective privileges, default grants for new objects, and RLS enablement, policies and enforcement. In **Authentication → Sign In / Providers**, confirm public signup and anonymous sign-ins remain disabled. [Supabase Data API security](https://supabase.com/docs/guides/api/securing-your-api) · [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security).

The owner reconfirmed revocation of the affected Supabase dashboard session. Revocation of the associated GitHub OAuth authorization was previously owner-confirmed. Provider-side invalidation and the affected scope remain unverified. Authenticate and remediate in a private browser outside credential-capturing automation. Provide only redacted status and provider confirmation, without sign-in redirects, session identifiers, account details or secrets. D109 records conditional acceptance for restricted Development, including the owner's confirmation of Supabase login access cleanup. Obtain redacted provider evidence when available to resolve the remaining RISK-025 verification gap. [Incident and evidence](Tasks/Completed/P3-T004.md#security-follow-up).

## Local credentials after creation

From the project root, run `git check-ignore -v -- .env` and confirm it reports an ignore rule. Verify `git ls-files -- .env` returns nothing. If no root `.env` exists, copy the sanitized `.env.example` to `.env`. Edit the ignored file directly in a local editor. Keep passwords, connection strings and keys out of terminal command arguments, logs, screenshots, chat, Git and shared documentation.

| Setting | Local Development value or source |
|---|---|
| `APP_NAME` | `iBeseech` |
| `APP_ENV` | `development` for the hosted Development profile |
| `PORT` | `3100` as the local example listener |
| `LOG_LEVEL` | `info` |
| `DATABASE_URL` | **Connect → Session pooler** is the recommended initial runtime candidate for Windows and a future persistent Render backend. |
| `DIRECT_DATABASE_URL` | **Connect → Direct connection** if reachable. Use **Session pooler** for the migration candidate if the network is IPv4-only. |
| `SUPABASE_URL` | Project's HTTPS base URL from **Connect**. |
| `SUPABASE_PUBLISHABLE_KEY` | Modern publishable key from **Settings → API Keys**. |
| `SUPABASE_SECRET_KEY` | Modern secret key from **Settings → API Keys**, server-only. It bypasses Row Level Security. |

Copy connection strings from the dashboard so the endpoint and username match the selected mode. Replace the password placeholder and percent-encode reserved characters in the password. Use one supported TLS mode on hosted URLs. `sslmode=require` is the initial parser-compatible setting. Validate driver and certificate requirements later. Use keys with the `sb_publishable_` and `sb_secret_` prefixes. [Database connection strings](https://supabase.com/docs/guides/database/connecting-to-postgres) · [API keys](https://supabase.com/docs/guides/getting-started/api-keys).

| Connection mode | Reachability on Free | Intended use |
|---|---|---|
| Direct, port 5432 | IPv6 | Preferred migration path when reachable. Also a candidate for a persistent service with verified IPv6 access. |
| Shared session pooler, port 5432 | IPv4 | Initial persistent runtime candidate and migration fallback. Supports prepared statements. |
| Shared transaction pooler, port 6543 | IPv4 | Evaluate only for future short-lived or horizontally scaled runtime connections. No migration use. Its prepared-statement and session-state limits require explicit Prisma compatibility validation. |

The migration variable is a role in the current parser. Its name does not guarantee direct transport. The same session endpoint can serve as a network route for both profiles while preserving separate runtime and migration permissions once roles are implemented. The dashboard's bootstrap PostgreSQL credential is temporary setup material. The eventual application runtime requires a least-privilege credential separate from migration authority. No role setup, Prisma installation, migration execution, or network tests are part of this task. Exact driver, role, connection and migration settings remain for P3-T005 and P3-T007 as individually authorized. No paid IPv4 add-on or Render service is authorized. [Supabase Prisma guidance](https://supabase.com/docs/guides/database/prisma) · [Database architecture](DATABASE_ARCHITECTURE.md).

## Protected configuration

Keep these values `false`:

- `PUBLIC_REGISTRATION_ALLOWED`, `AUTH_EMAIL_AVAILABLE`, `AUTH_GOOGLE_AVAILABLE`, `AUTH_PHONE_AVAILABLE`, `PHONE_CONFIRMATION_AVAILABLE`
- `ADMIN_GATEWAY_ENABLED`, `REALTIME_ENABLED`, `REAL_USER_OPERATIONS_ALLOWED`, `BIOMETRIC_PROCESSING_ALLOWED`, `SAFETY_SCREENING_ALLOWED`, `LIVE_PAYMENTS_ALLOWED`, `HOT_MATCH_PUBLIC_ALLOWED`

Keep the private gateway path blank, preserve the protected session bounds and retain both emergency shutdown controls. Leave `LIMIT_USER` blank. The proposed `10000` ceiling, account-counting and deletion policy remain under OD-057. Hosted Development remains restricted to two authorized test identities, neither created under this task. [Implemented configuration contract](ENVIRONMENT_CONFIGURATION_SPECIFICATION.md#p3-t003-implemented-contract).

## Validation and handoff

Local validation confirmed nine required settings, unique definitions, no legacy migration variable or unresolved password placeholders, both expected ports, TLS on both URLs, and the actual file's ignored and untracked status. All four database and key access profiles passed. The entered runtime URL uses transaction mode and remains subject to Prisma compatibility review. The migration candidate uses session mode. Connectivity, application integration and migrations remain outside this validation. [Local evidence and acceptance criteria](Tasks/Completed/P3-T004.md).

P3-T005 reached both existing pooler endpoints with the owner-provided public CA and verified client-to-pooler TLS. Postgres reported no TLS on the provider backend leg. The session pooler is the intended persistent Prisma route after least-privilege grants are authorized. Keep the Data API disabled and correct the observed default grants before application schema creation. [Prisma database evidence](PRISMA_DATABASE_SETUP.md).

P3-T005A provisioned the dedicated schema and restricted application roles. The owner used Supabase custom role controls privately for both distinct passwords. Both profiles subsequently passed direct TLS login verification. Leave the Data API off and retain the CA. [Development security setup](DATABASE_SECURITY_SETUP.md).

## Hosted application inventory after P4-T005

Under D180 the hosted Development schema now has eleven empty forced-RLS application tables and three completed entries in its private Prisma history. Owner-confirmed provider controls remain disabled, and hosted inspection verified scoped roles and unchanged monitored provider catalogs. [Table inventory, row counts and rollout evidence](P4_T005_HOSTED_MIGRATION_EVIDENCE.md#inventory-privileges-and-disabled-state).
