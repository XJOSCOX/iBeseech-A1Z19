import assert from 'node:assert/strict';
import test from 'node:test';
import {
  authDeadlineVariables,
  parseServerConfiguration,
} from '../dist/server.js';

const local = { APP_NAME: 'iBeseech', APP_ENV: 'local', PORT: '3000' };

test('bounded provider budgets default to five seconds and leave room for sequential work', () => {
  const result = parseServerConfiguration(local);
  assert.equal(result.status, 'ready');
  assert.deepEqual(
    Object.values(result.authDeadlines.provider),
    [5000, 5000, 5000, 5000, 5000, 5000],
  );
  assert.equal(result.authDeadlines.passwordHandlerMs, 16_000);
  assert.equal(result.authDeadlines.refreshReservationMs, 15_000);
  assert.equal(result.authDeadlines.refreshHandlerMs, 18_000);
  assert.equal(result.authDeadlines.signOutHandlerMs, 11_000);
  assert.equal(result.httpResources.HTTP_HANDLER_TIMEOUT_MS, 7000);
  for (const variable of authDeadlineVariables) {
    const shortened = parseServerConfiguration({ ...local, [variable]: '250' });
    assert.equal(shortened.status, 'ready');
    assert.equal(
      Object.values(shortened.authDeadlines.provider).filter(
        (item) => item === 250,
      ).length,
      1,
    );
    for (const bad of ['0', '249', '5001', '+300', '3e3', '3.5', '']) {
      const invalid = parseServerConfiguration({ ...local, [variable]: bad });
      assert.equal(invalid.status, 'ready');
      assert.equal(invalid.authDeadlines, undefined);
      assert.ok(invalid.issues.some((issue) => issue.variable === variable));
    }
  }
});
