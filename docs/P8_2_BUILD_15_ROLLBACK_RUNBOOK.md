# Build 15 to Build 14 Development rollback

Use this operational procedure only for a separately authorized Build 15 rollback. Migration 53 and its checksum stay in the ledger. This procedure uses the dedicated TLS-verified ibeseech_migrator login and its existing ownership and RLS access. Keep the existing member and staff runtime accounts, schema, backup policy and market authorization. Use an isolated rehearsal or the exact identified Development project and verify the target before any write. Keep credentials, proof tokens and coordinates out of command output and the audit record.

## Contain writes

1. Record the incident, authorization, exact deployed versions and the start of the maintenance window. Verify the Build 15 migration ledger, the expected grants and a recoverable encrypted Development backup. Restrict ingress on both origins and drain and stop every Build 15 process and worker with member database access. Keep ingress gated through the release switch. An ACL change does not cancel an already authorized call. Confirm that every old runtime transaction has ended before cleanup. If there is an in-flight transaction you cannot confidently drain, keep ingress closed and stop rather than reopen Build 14.
2. Connect as the dedicated migration role. Verify that the member runtime inherits no alternate grant and that the staff runtime and PUBLIC have no path to the location command or its acquisition and storage helpers. Commit the following temporary revocation. Assert that the member role has lost EXECUTE on the location command from a separate connection. This disables the member Account and Onboarding Location Management command through the rollback transition. Legacy preference writes have no path to create precise evidence because their protocol only stores coarse observations.

```sql
BEGIN;
SET LOCAL lock_timeout = '5s';
REVOKE EXECUTE ON FUNCTION ibeseech.member_location_command(uuid,uuid,text,text,text,uuid,text,jsonb)
  FROM ibeseech_runtime;
DO $check$
BEGIN
  IF has_function_privilege('ibeseech_runtime',
      'ibeseech.member_location_command(uuid,uuid,text,text,text,uuid,text,jsonb)', 'EXECUTE')
  THEN RAISE EXCEPTION 'Location command fence did not take effect'; END IF;
END
$check$;
COMMIT;
```

## Invalidate proofs and coarsen retained observations

3. Verify that the ingress and database fences both remain active, then run the transaction below. It locks the challenge, Current and location-state tables against concurrent writes. A lock timeout or failed check rolls the entire cleanup back. Keep the separate committed revocation in force, resolve the conflict and repeat post-drain verification before retrying. Retained observations keep their original observation and acceptance timestamps, source session, proof version and expiry. Use the existing approximate cell and uncertainty floor. Drop the fine-derived city label and retain the stored market provenance. The existing resolver still requires an unambiguous authorized coarse market before using the observation. Advance only Current revisions for changed rows. Keep Home, Dating and trip choices, refresh counters and policy unchanged.

```sql
BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE ibeseech.member_location_state, ibeseech.location_challenges,
  ibeseech.device_dating_location IN ACCESS EXCLUSIVE MODE;
DO $check$
BEGIN
  IF has_function_privilege('ibeseech_runtime',
      'ibeseech.member_location_command(uuid,uuid,text,text,text,uuid,text,jsonb)', 'EXECUTE')
  THEN RAISE EXCEPTION 'Location command write fence is absent'; END IF;
END
$check$;

WITH removed AS (
  DELETE FROM ibeseech.location_challenges
  WHERE precision = 'precise'
  RETURNING 1
)
SELECT count(*) AS precise_challenges_invalidated FROM removed;

WITH changed AS (
  UPDATE ibeseech.device_dating_location AS fix
  SET precise_point = NULL,
      coarse_point = fix.approximate_cell_point,
      accuracy_metres = greatest(fix.accuracy_metres, 3200),
      region_code = coalesce(fix.region_code, (
        SELECT city.market_code
        FROM ibeseech.location_city_reference AS city
        WHERE (city.version, city.geoname_id) = (fix.version, fix.city_id)
      )),
      city_id = NULL
  WHERE fix.precise_point IS NOT NULL
  RETURNING fix.profile_id
), advanced AS (
  UPDATE ibeseech.member_location_state AS state
  SET current_revision = state.current_revision + 1
  FROM changed
  WHERE state.profile_id = changed.profile_id
  RETURNING 1
)
SELECT (SELECT count(*) FROM changed) AS observations_coarsened,
       (SELECT count(*) FROM advanced) AS revisions_advanced;

DO $check$
BEGIN
  IF EXISTS (SELECT FROM ibeseech.device_dating_location WHERE precise_point IS NOT NULL)
     OR EXISTS (SELECT FROM ibeseech.location_challenges WHERE precision = 'precise')
  THEN RAISE EXCEPTION 'Precise evidence or challenge remains'; END IF;
END
$check$;
COMMIT;
```

4. Verify zero precise points and zero precise challenges again from a fresh dedicated connection before restoring any ingress. Compare protected data fingerprints and verify observation provenance and expiry are unchanged. Capture only aggregate counts, checksums, role identity, timing, actor authorization and outcomes in the maintenance record. If an approximate cell cannot authorize a market, Current may require a new approximate observation. Do not extend evidence, guess a market or change a saved Home or Dating choice.

## Restore traffic and recover Build 15

5. Keep Build 15 writers stopped and the command revoked. Deploy exact Build 14 c3be2dcd9b64740602399de3f5a4f81991f1e1de under the approved Render procedure. Verify readiness and the version on both origins through controlled ingress, and confirm no Build 15 instance remains. Build 14 exposes only legacy location actions and never sends protocol 3 to the protected command. Revalidate the zero-precision check, then restore exactly the original application grant as the migration role.

```sql
BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE ibeseech.location_challenges, ibeseech.device_dating_location
  IN ACCESS EXCLUSIVE MODE;
DO $check$
BEGIN
  IF EXISTS (SELECT FROM ibeseech.device_dating_location WHERE precise_point IS NOT NULL)
     OR EXISTS (SELECT FROM ibeseech.location_challenges WHERE precision = 'precise')
  THEN RAISE EXCEPTION 'Refusing to reopen location with retained precision'; END IF;
END
$check$;
GRANT EXECUTE ON FUNCTION ibeseech.member_location_command(uuid,uuid,text,text,text,uuid,text,jsonb)
  TO ibeseech_runtime;
COMMIT;
```

6. Before reopening normal ingress, verify legacy authenticated location state and export use approximate evidence, precise points remain at zero, Discovery and sign-in are healthy, and the staff and runtime roles retain their original boundaries. A legacy client can create a new proof using its historical format. Migration 53 stores it as coarse. Do not route normal traffic until the protected postchecks pass.
7. To restore Build 15, keep migration 53 and existing data, validate the approved Build 15 revision and deploy it under separate cutover authority. Protocol 3 can accept new optional precise evidence only after a new qualifying observation, valid authorized session and applicable refresh gate. Never restore discarded proofs or precise points from a backup to recover functionality. Verify that regular allowances, permission downgrade, privacy and reciprocal Discovery work again. Keep Google Play precise-location declaration acceptance as a distribution gate.
