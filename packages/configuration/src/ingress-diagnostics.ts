import { z } from 'zod';
import { runtimeKey } from './auth-runtime.js';
import type { EnvironmentReader } from './validation.js';

export const ingressDiagnosticsVariables = [
  'INGRESS_DIAGNOSTICS_ENABLED',
  'INGRESS_DIAGNOSTICS_EXPIRES_AT',
  'INGRESS_DIAGNOSTICS_OPERATOR_KEY',
] as const;

const utcExpiry = z.iso.datetime({ precision: 0 }).refine((value) => {
  const time = Date.parse(value);
  return (
    Number.isFinite(time) &&
    new Date(time).toISOString().replace('.000Z', 'Z') === value
  );
});

export function readIngressDiagnostics(
  reader: EnvironmentReader,
  permitted: boolean,
) {
  const enabled = reader.permittedFlag(
    'INGRESS_DIAGNOSTICS_ENABLED',
    permitted,
  );
  const expiresAt = reader.read('INGRESS_DIAGNOSTICS_EXPIRES_AT', utcExpiry, {
    required: enabled,
    emptyIsMissing: true,
  });
  const operatorKey = reader.read(
    'INGRESS_DIAGNOSTICS_OPERATOR_KEY',
    runtimeKey,
    {
      required: enabled,
      emptyIsMissing: true,
    },
  );
  return () =>
    enabled && expiresAt && operatorKey
      ? { expiresAt: Date.parse(expiresAt), operatorKey }
      : undefined;
}
