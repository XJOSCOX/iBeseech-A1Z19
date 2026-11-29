import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import process from 'node:process';
import test from 'node:test';

test('browser conditions allow only the client entry and block server and deep imports', () => {
  const check = [
    'import { projectClientConfiguration } from "@ibeseech/configuration/client";',
    'if (typeof projectClientConfiguration !== "function") process.exit(1);',
    'for (const name of ["@ibeseech/configuration", "@ibeseech/configuration/server", "@ibeseech/configuration/dist/server.js"]) {',
    '  let blocked = false;',
    '  try { await import(name); } catch (error) { blocked = error.code === "ERR_PACKAGE_PATH_NOT_EXPORTED"; }',
    '  if (!blocked) process.exit(2);',
    '}',
  ].join('\n');
  const result = spawnSync(
    process.execPath,
    ['--conditions=browser', '--input-type=module', '-e', check],
    {
      encoding: 'utf8',
    },
  );
  assert.equal(result.status, 0, result.stderr);
});
