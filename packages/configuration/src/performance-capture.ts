import { z } from 'zod';
import { EnvironmentReader, type EnvironmentInput } from './validation.js';

export const performanceCaptureVariables = [
  'PERFORMANCE_CAPTURE_ENABLED',
  'PERFORMANCE_CAPTURE_EXPIRES_AT',
  'PERFORMANCE_CAPTURE_ANDROID_BUILD',
] as const;

export function readPerformanceCapture(
  input: EnvironmentInput,
  now = Date.now(),
) {
  const reader = new EnvironmentReader(input);
  const enabled = reader.permittedFlag(
    'PERFORMANCE_CAPTURE_ENABLED',
    input.APP_ENV === 'development',
  );
  if (!enabled) return undefined;
  const expiry = reader.read(
    'PERFORMANCE_CAPTURE_EXPIRES_AT',
    z.iso.datetime({ precision: 0 }),
  );
  const androidBuild = reader.read(
    'PERFORMANCE_CAPTURE_ANDROID_BUILD',
    z.string().regex(/^1-dev-[0-9a-f]{12}$/),
  );
  const expiresAt = expiry ? Date.parse(expiry) : 0;
  if (!androidBuild || expiresAt <= now || expiresAt - now > 15 * 60_000)
    return undefined;
  return { expiresAt, androidBuild };
}
