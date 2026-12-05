import assert from 'node:assert/strict';
import console from 'node:console';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

export function verifyDiscoveryIsolation({ folder, psql, owner, addMembers }) {
  owner(addMembers(1, 2));
  const session = (member) => `FROM ibeseech.account_sessions
    WHERE provider_session_id='audit-${member}'`;
  const changeEvidence = (valid) =>
    owner(`UPDATE ibeseech.device_dating_location
      SET observed_at=now()-interval '${valid ? '10 minutes' : '2 days'}',
          expires_at=now()+interval '${valid ? '1 day' : '-1 day'}'
      WHERE profile_id IN (SELECT id FROM ibeseech.member_profiles);`);
  const moveSecond = (far) =>
    owner(`UPDATE ibeseech.device_dating_location
      SET coarse_point=extensions.st_geogfromtext('POINT(${far ? '-96.35 31.60' : '-97.73 30.27'})'),
          approximate_cell_point=extensions.st_geogfromtext('POINT(${far ? '-96.35 31.60' : '-97.73 30.27'})')
      WHERE profile_id=(SELECT id FROM ibeseech.member_profiles
        WHERE account_id=(SELECT account_id ${session(2)}));`);
  const results = {};
  const query = (member, narrow) => {
    const actor = owner(`SELECT account_id||','||id ${session(member)};`).split(
      ',',
    );
    const response = JSON.parse(
      psql(
        `SET ROLE ibeseech_runtime;
      SELECT ibeseech.discovery_query('${actor[0]}','${actor[1]}',
        'v1.'||lpad('${member}',64,'0'),'local',
        '${narrow ? '{"age":[18,24]}' : '{}'}',NULL,NULL,10,NULL,NULL,NULL);`,
        'postgres',
        'audit_schema',
      ),
    );
    return {
      outcome: response.outcome,
      profiles: response.items?.length ?? null,
    };
  };
  const check = (label, narrow, outcome, profiles) => {
    results[label] = [query(1, narrow), query(2, narrow)];
    console.log(JSON.stringify({ label, directions: results[label] }));
    assert.deepEqual(
      results[label],
      Array.from({ length: 2 }, () => ({ outcome, profiles })),
      label,
    );
  };

  changeEvidence(false);
  check('expired_with_narrow_filter', true, 'unavailable', null);
  check('expired_after_clearing_filter', false, 'unavailable', null);
  changeEvidence(true);
  check('refreshed_with_narrow_filter', true, 'ok', 0);
  check('valid_after_clearing_filter', false, 'ok', 1);
  moveSecond(true);
  check('valid_but_far', false, 'ok', 0);
  moveSecond(false);
  check('valid_and_near_again', false, 'ok', 1);

  const evidence = {
    scope:
      'Two isolated synthetic members. Results are ordered A to B, B to A.',
    results,
  };
  writeFileSync(
    resolve(folder, 'discovery-isolation.json'),
    JSON.stringify(evidence, null, 2) + '\n',
  );
  console.log(JSON.stringify(evidence));
}
