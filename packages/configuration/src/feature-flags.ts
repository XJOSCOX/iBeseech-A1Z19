import { isRestrictedDevelopment } from './application.js';
import type { ApplicationEnvironment } from './client.js';
import type { EnvironmentReader } from './validation.js';

export function readAvailability(
  reader: EnvironmentReader,
  environment: ApplicationEnvironment,
) {
  const outsideRestrictedDevelopment = !isRestrictedDevelopment(environment);
  return {
    realtimeAvailable: reader.flag('REALTIME_ENABLED'),
    realUserOperationsAllowed: reader.permittedFlag(
      'REAL_USER_OPERATIONS_ALLOWED',
      outsideRestrictedDevelopment,
    ),
    biometricProcessingAllowed: reader.permittedFlag(
      'BIOMETRIC_PROCESSING_ALLOWED',
      outsideRestrictedDevelopment,
    ),
    safetyScreeningAllowed: reader.permittedFlag(
      'SAFETY_SCREENING_ALLOWED',
      outsideRestrictedDevelopment,
    ),
    livePaymentsAllowed: reader.permittedFlag(
      'LIVE_PAYMENTS_ALLOWED',
      outsideRestrictedDevelopment,
    ),
    hotMatchPublicAllowed: reader.permittedFlag(
      'HOT_MATCH_PUBLIC_ALLOWED',
      outsideRestrictedDevelopment,
    ),
    emergencyAdminOff: reader.flag('EMERGENCY_ADMIN_OFF', true),
    emergencyWritesOff: reader.flag('EMERGENCY_WRITES_OFF', true),
  };
}

export interface ActivationPrerequisites {
  readonly protectedRulesAllow?: boolean;
  readonly environmentAvailable?: boolean;
  readonly operationsEnabled?: boolean;
  readonly readinessVerified?: boolean;
  readonly marketReady?: boolean;
  readonly providerReady?: boolean;
  readonly eligible?: boolean;
  readonly authorized?: boolean;
  readonly ownerApproved?: boolean;
}

export function meetsActivationPrerequisites(
  gates: ActivationPrerequisites,
): boolean {
  return (
    gates.protectedRulesAllow === true &&
    gates.environmentAvailable === true &&
    gates.operationsEnabled === true &&
    gates.readinessVerified === true &&
    gates.marketReady === true &&
    gates.providerReady === true &&
    gates.eligible === true &&
    gates.authorized === true &&
    gates.ownerApproved === true
  );
}
