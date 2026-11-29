import { isRestrictedDevelopment } from './application.js';
import type { ApplicationEnvironment } from './client.js';
import { decimalInteger, type EnvironmentReader } from './validation.js';

export function readRegistration(
  reader: EnvironmentReader,
  environment: ApplicationEnvironment,
  emergencyWritesOff: boolean,
) {
  const publicRegistrationRequested = reader.permittedFlag(
    'PUBLIC_REGISTRATION_ALLOWED',
    !isRestrictedDevelopment(environment),
  );
  const environmentMaximum = reader.read('LIMIT_USER', decimalInteger, {
    required: publicRegistrationRequested,
    emptyIsMissing: true,
  });

  return {
    environmentMaximum,
    publicRegistrationAvailable:
      publicRegistrationRequested &&
      environmentMaximum !== undefined &&
      environmentMaximum > 0 &&
      !emergencyWritesOff,
  };
}

export function effectiveRegistrationCapacity(
  environmentMaximum: number | undefined,
  operationalMaximum: number | undefined,
): number | undefined {
  if (
    environmentMaximum === undefined ||
    operationalMaximum === undefined ||
    !Number.isSafeInteger(environmentMaximum) ||
    !Number.isSafeInteger(operationalMaximum) ||
    environmentMaximum < 0 ||
    operationalMaximum < 0
  )
    return undefined;
  return Math.min(environmentMaximum, operationalMaximum);
}
