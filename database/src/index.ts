export { openDatabaseClient, type DatabaseConnection } from './client.js';
export {
  openDevelopmentRuntime,
  RuntimeDatabaseError,
} from './development-runtime.js';
export { classifyDatabaseFailure } from './request-errors.js';
export {
  PerformancePrismaPg,
  diagnosticFailure,
  measurePerformance,
  performanceCapture,
  startPerformanceStage,
  type PerformanceStage,
} from './performance-capture.js';
export {
  StaffAuthorizationStore,
  type PlatformRole,
  type StaffAuthorizationContext,
} from './authorization.js';
export {
  admitLocalTester,
  withAuthorizedAccountScope,
  type AdmissionEvidence,
  type AdmissionResult,
  type LocalAdmissionRequest,
  type VerifiedAdmissionPrincipal,
} from './admission.js';
