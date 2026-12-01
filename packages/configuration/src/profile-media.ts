import { z } from 'zod';
import type { ApplicationEnvironment } from './client.js';
import { type EnvironmentReader, parsedUrl } from './validation.js';

export const profileMediaVariables = [
  'PROFILE_MEDIA_STORAGE',
  'PROFILE_MEDIA_S3_ENDPOINT',
  'PROFILE_MEDIA_S3_REGION',
  'PROFILE_MEDIA_S3_BUCKET',
  'PROFILE_MEDIA_S3_ACCESS_KEY_ID',
  'PROFILE_MEDIA_S3_SECRET_ACCESS_KEY',
] as const;

export function readProfileMedia(
  reader: EnvironmentReader,
  environment: ApplicationEnvironment,
) {
  const mode = reader.read(
    'PROFILE_MEDIA_STORAGE',
    z.enum(['disabled', 'local', 'supabase']),
    {
      defaultValue: 'disabled',
    },
  );
  if (!mode || mode === 'disabled') return undefined;

  if (
    (mode === 'local' && environment !== 'local') ||
    (mode === 'supabase' && environment !== 'development')
  ) {
    reader.addIssue('PROFILE_MEDIA_STORAGE', 'protected');
    return undefined;
  }

  const required = { required: true, emptyIsMissing: true };
  const endpoint = reader.read(
    'PROFILE_MEDIA_S3_ENDPOINT',
    z.string().refine((value) => {
      const url = parsedUrl(value);
      if (!url || url.username || url.password || url.search || url.hash)
        return false;
      return mode === 'local'
        ? ['http:', 'https:'].includes(url.protocol) &&
            url.hostname === '127.0.0.1' &&
            !!url.port &&
            url.pathname === '/'
        : url.protocol === 'https:' &&
            url.port === '' &&
            /^[a-z0-9]+\.storage\.supabase\.co$/.test(url.hostname) &&
            url.pathname === '/storage/v1/s3';
    }),
    required,
  );
  const region = reader.read(
    'PROFILE_MEDIA_S3_REGION',
    z.string().regex(/^[a-z0-9-]{1,32}$/),
    required,
  );
  const bucket = reader.read(
    'PROFILE_MEDIA_S3_BUCKET',
    z.string().regex(/^[a-z0-9][a-z0-9-]{2,62}$/),
    required,
  );
  const accessKeyId = reader.read(
    'PROFILE_MEDIA_S3_ACCESS_KEY_ID',
    z.string().regex(/^[A-Za-z0-9_-]{16,128}$/),
    required,
  );
  const secretAccessKey = reader.read(
    'PROFILE_MEDIA_S3_SECRET_ACCESS_KEY',
    z.string().regex(/^[A-Za-z0-9+/_=-]{24,256}$/),
    required,
  );
  if (!endpoint || !region || !bucket || !accessKeyId || !secretAccessKey)
    return undefined;

  if (mode === 'supabase') {
    const authEndpoint = reader.read('SUPABASE_URL', z.string(), required);
    const project = new URL(endpoint).hostname.split('.')[0];
    if (
      !authEndpoint ||
      parsedUrl(authEndpoint)?.hostname !== project + '.supabase.co'
    ) {
      reader.addIssue('PROFILE_MEDIA_S3_ENDPOINT', 'prerequisite');
      return undefined;
    }
  }

  const value = {
    mode,
    endpoint,
    region,
    bucket,
    accessKeyId,
    secretAccessKey,
  };
  return () => value;
}
