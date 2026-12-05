import { type EnvironmentInput, EnvironmentReader } from './validation.js';

export const realtimeVariables = [
  'REALTIME_ENABLED',
  'REALTIME_CONNECTION_LIMIT',
] as const;

export function readRealtime(input: EnvironmentInput) {
  const reader = new EnvironmentReader(input);
  const enabled = reader.flag('REALTIME_ENABLED');
  const configured = input.REALTIME_CONNECTION_LIMIT;
  const limit = configured === undefined ? 24 : Number(configured);
  const validLimit =
    configured === undefined ||
    (/^[1-9][0-9]?$/.test(configured) && limit <= 24);
  if (!validLimit) reader.addIssue('REALTIME_CONNECTION_LIMIT', 'invalid');
  if (enabled && input.APP_ENV !== 'local' && input.APP_ENV !== 'development')
    reader.addIssue('REALTIME_ENABLED', 'protected');
  return { enabled, limit, issues: reader.issues };
}
