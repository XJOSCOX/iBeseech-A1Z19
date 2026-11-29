import { z } from 'zod';
import type { ApplicationEnvironment } from './client.js';
import {
  type ConfigurationAccess,
  type EnvironmentReader,
  parsedUrl,
} from './validation.js';

export type SupabaseAccess = 'publishable' | 'server';

export interface SupabasePublishableConfiguration {
  readonly url: string;
  readonly publishableKey: string;
}

export interface SupabaseServerConfiguration {
  readonly url: string;
  readonly secretKey: string;
}

const isLoopback = (hostname: string) =>
  hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';

export function readSupabase(
  reader: EnvironmentReader,
  environment: ApplicationEnvironment,
  requiredAccess: SupabaseAccess | undefined,
) {
  const urlSchema = z.string().refine((value) => {
    const url = parsedUrl(value);
    if (
      !url ||
      !url.hostname ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== '/'
    )
      return false;
    return (
      /^https:\/\//.test(value) ||
      (environment === 'local' &&
        /^http:\/\//.test(value) &&
        isLoopback(url.hostname))
    );
  });
  const options = (required: boolean) => ({
    required,
    severity: required ? ('fatal' as const) : ('feature' as const),
    emptyIsMissing: true,
  });

  const url = reader.read(
    'SUPABASE_URL',
    urlSchema,
    options(requiredAccess !== undefined),
  );
  const publishableKey = reader.read(
    'SUPABASE_PUBLISHABLE_KEY',
    z.string().regex(/^sb_publishable_[A-Za-z0-9_-]+(?![\s\S])/),
    options(requiredAccess === 'publishable'),
  );
  const secretKey = reader.read(
    'SUPABASE_SECRET_KEY',
    z.string().regex(/^sb_secret_[A-Za-z0-9_-]+(?![\s\S])/),
    options(requiredAccess === 'server'),
  );

  const issueFor = (key: string) =>
    reader.unavailable(url === undefined ? 'SUPABASE_URL' : key);

  return {
    publishableConfigured: url !== undefined && publishableKey !== undefined,
    publishable(): ConfigurationAccess<SupabasePublishableConfiguration> {
      return url !== undefined && publishableKey !== undefined
        ? { status: 'configured', value: { url, publishableKey } }
        : {
            status: 'unavailable',
            issues: [issueFor('SUPABASE_PUBLISHABLE_KEY')],
          };
    },
    server(): ConfigurationAccess<SupabaseServerConfiguration> {
      return url !== undefined && secretKey !== undefined
        ? { status: 'configured', value: { url, secretKey } }
        : { status: 'unavailable', issues: [issueFor('SUPABASE_SECRET_KEY')] };
    },
  };
}
