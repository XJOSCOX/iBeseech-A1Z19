import { decimalInteger, type EnvironmentReader } from './validation.js';

export function readRegistration(
  reader: EnvironmentReader,
  emergencyWritesOff: boolean,
) {
  const publicRegistrationRequested = reader.flag(
    'PUBLIC_REGISTRATION_ALLOWED',
  );
  const environmentMaximum = reader.read('LIMIT_USER', decimalInteger, {
    required: publicRegistrationRequested,
    emptyIsMissing: true,
  });

  return {
    publicRegistrationRequested,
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
