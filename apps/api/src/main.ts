import process from 'node:process';
import { reportApiStartupFailure, runApiProcess } from './api-process.js';
import { loadApiEnvironment } from './config/api-configuration.js';

async function main(): Promise<void> {
  await runApiProcess(loadApiEnvironment(process.env));
}

void main().catch(reportApiStartupFailure);
