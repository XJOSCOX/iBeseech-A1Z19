import process from 'node:process';
import { setInterval } from 'node:timers';
import { mock } from 'node:test';
import {
  reportApiStartupFailure,
  runApiProcess,
} from '../../dist/api-process.js';
import { openFixtureDatabase } from './database.mjs';

const closeBehavior = process.env.IBESEECH_TEST_DATABASE_CLOSE_BEHAVIOR;
const location = Promise.withResolvers();
const holdsMaintenance = closeBehavior?.startsWith('maintenance');
if (holdsMaintenance) {
  mock.timers.enable({ apis: ['setInterval'] });
  process.once('SIGTERM', () => mock.timers.tick(60_000));
}

const open = closeBehavior
  ? async () => ({
      ...(await openFixtureDatabase()),
      close: async () => {
        if (closeBehavior === 'reject') {
          setInterval(() => undefined, 500);
          throw new Error('private dependency error');
        }
        if (closeBehavior === 'maintenance-settles') location.resolve();
        if (!holdsMaintenance) await new Promise(() => undefined);
      },
      client: {
        $executeRaw: () => location.promise,
      },
    })
  : openFixtureDatabase;

void runApiProcess(process.env, open).catch(reportApiStartupFailure);
