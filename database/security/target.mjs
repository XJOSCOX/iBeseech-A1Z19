import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { parseEnv } from 'node:util';
import { Client } from 'pg';
import { databaseUrl, poolOptions } from '../dist/src/configuration.js';

export function developmentProfile(relativePath = '../../.env') {
  const input = parseEnv(
    readFileSync(new URL(relativePath, import.meta.url), 'utf8'),
  );
  if (input.APP_ENV !== 'development') {
    throw new Error('Expected the restricted Development profile.');
  }
  return input;
}

export function sessionUrl(input, purpose, role) {
  const url = databaseUrl(input, purpose);
  const projectHost = new URL(input.SUPABASE_URL).hostname;
  const project = projectHost.split('.')[0];
  if (
    !project ||
    projectHost !== project + '.supabase.co' ||
    !/^aws-\d+-us-west-2\.pooler\.supabase\.com$/.test(url.hostname) ||
    url.port !== '5432' ||
    url.pathname !== '/postgres' ||
    !url.searchParams.has('sslmode') ||
    !url.password ||
    decodeURIComponent(url.username) !== role + '.' + project
  ) {
    throw new Error(
      'Unexpected Development session pooler connection profile.',
    );
  }
  return url;
}

export function sessionClient(input, purpose, role) {
  return new Client(poolOptions(sessionUrl(input, purpose, role)));
}

export async function withClient(client, operation) {
  try {
    await client.connect();
    return await operation(client);
  } finally {
    await client.end();
  }
}

const approvedErrorCodes = new Set([
  '42501',
  '28P01',
  '42P01',
  '55P03',
  '57014',
  'ECONNREFUSED',
  'ECONNRESET',
  'ENOTFOUND',
  'ETIMEDOUT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
]);

export function safeError(error) {
  return approvedErrorCodes.has(error?.code) ? error.code : 'redacted';
}
