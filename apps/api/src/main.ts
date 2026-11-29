import process from 'node:process';
import {
  reportApiConfigurationFailure,
  reportApiStartupFailure,
  runApiProcess,
} from './api-process.js';
import { loadApiEnvironment } from './config/api-configuration.js';

async function main(): Promise<void> {
  let input: ReturnType<typeof loadApiEnvironment>;
  try {
    input = loadApiEnvironment(process.env);
  } catch {
    reportApiConfigurationFailure();
    return;
  }
  await runApiProcess(input);
}

void main().catch(reportApiStartupFailure);
