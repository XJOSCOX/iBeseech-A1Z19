import process from 'node:process';
import { setInterval } from 'node:timers';
import {
  reportApiStartupFailure,
  runApiProcess,
} from '../../dist/api-process.js';
import { openFixtureDatabase } from './database.mjs';

const closeBehavior = process.env.IBESEECH_TEST_DATABASE_CLOSE_BEHAVIOR;
const open = closeBehavior
  ? async () => ({
      ...(await openFixtureDatabase()),
      close: async () => {
        if (closeBehavior === 'reject') {
          setInterval(() => undefined, 500);
          throw new Error('private dependency error');
        }
        await new Promise(() => undefined);
      },
    })
  : openFixtureDatabase;

void runApiProcess(process.env, open).catch(reportApiStartupFailure);
