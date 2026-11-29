import process from 'node:process';
import {
  reportApiStartupFailure,
  runApiProcess,
} from '../../dist/api-process.js';
import { openFixtureDatabase } from './database.mjs';

void runApiProcess(process.env, openFixtureDatabase).catch(
  reportApiStartupFailure,
);
