import console from 'node:console';
import type { RegistrationProviderStage } from '../../auth/provider-contract.js';
import type { ApiConfiguration } from '../../config/api-configuration.js';
import { healthPaths } from '../../health/health-paths.js';
import { errors } from '../errors/error-contract.js';
import { isRequestId } from '../request-correlation.js';
import {
  discoveryRetentionCategories,
  lifecycleEvents,
  type DiscoveryRetentionCategory,
  severity,
  type DatabaseFailureCategory,
  type LifecycleEvent,
  type LogSeverity,
} from './log-events.js';

const methods = new Set([
  'GET',
  'HEAD',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'OPTIONS',
  'CONNECT',
  'TRACE',
]);

const failureCategories = new Set([
  'configuration',
  'target',
  'connection',
  'identity',
  'timeout',
]);
const healthRoutes = new Set<string>(Object.values(healthPaths));

export type RegistrationFailureStage =
  RegistrationProviderStage | 'application-admission';
export type RegistrationFailureCategory =
  | 'timeout'
  | 'connection'
  | 'provider-http'
  | 'denied'
  | 'unavailable'
  | 'unexpected';

const registrationStages = new Set<RegistrationFailureStage>([
  'provider-provisioning',
  'provider-password-grant',
  'provider-token-verification',
  'provider-session-revocation',
  'application-admission',
]);
const registrationCategories = new Set<RegistrationFailureCategory>([
  'timeout',
  'connection',
  'provider-http',
  'denied',
  'unavailable',
  'unexpected',
]);

interface RequestDiagnostic {
  requestId: string;
  method: string;
  route: string;
  statusCode: number;
  durationMs: number;
  errorCode?: string;
}

type LogSink = (line: string, stream: 'stdout' | 'stderr') => void;

function writeLine(line: string, stream: 'stdout' | 'stderr'): void {
  if (stream === 'stderr') console.error(line);
  else console.log(line);
}

export class BackendLogger {
  constructor(
    private readonly configuration?: ApiConfiguration,
    private readonly sink: LogSink = writeLine,
  ) {}

  lifecycle(event: LifecycleEvent, category?: DatabaseFailureCategory): void {
    if (!Object.hasOwn(lifecycleEvents, event)) return;
    const [level, module] = lifecycleEvents[event];
    const failure: Record<string, string> =
      event === 'database.connection.failed' &&
      category &&
      failureCategories.has(category)
        ? { category }
        : {};
    this.write(level, event, module, failure);
  }

  discoveryRetention(
    event:
      | 'discovery.retention.failed'
      | 'discovery.retention.recovered'
      | 'discovery.retention.backlog'
      | 'discovery.retention.contended',
    category: DiscoveryRetentionCategory,
    details?: {
      ageSeconds?: number | null;
      saturated?: boolean;
      consecutiveBusySweeps?: number;
    },
  ): void {
    if (!discoveryRetentionCategories.includes(category)) return;
    const [level, module] = lifecycleEvents[event];
    const { ageSeconds, saturated, consecutiveBusySweeps } = details ?? {};
    this.write(level, event, module, {
      category,
      ...(event === 'discovery.retention.backlog' && {
        ...(typeof ageSeconds === 'number' &&
          Number.isSafeInteger(ageSeconds) &&
          ageSeconds >= 0 && {
            oldestEligibleAgeSeconds: ageSeconds,
          }),
        batchSaturated: saturated === true,
      }),
      ...(event === 'discovery.retention.contended' &&
        typeof consecutiveBusySweeps === 'number' &&
        Number.isSafeInteger(consecutiveBusySweeps) &&
        consecutiveBusySweeps > 0 && { consecutiveBusySweeps }),
    });
  }

  registrationFailed(
    stage: RegistrationFailureStage,
    category: RegistrationFailureCategory,
    elapsedMs: number,
  ): void {
    if (!registrationStages.has(stage) || !registrationCategories.has(category))
      return;
    this.write('warn', 'auth.registration.failed', 'auth', {
      stage,
      category,
      elapsedMs: Number.isFinite(elapsedMs)
        ? Math.round(Math.max(0, elapsedMs))
        : 0,
    });
  }

  requestCompleted(data: RequestDiagnostic): void {
    const { requestId, method, route, statusCode, durationMs, errorCode } =
      data;
    if (
      !isRequestId(requestId) ||
      !Number.isInteger(statusCode) ||
      statusCode < 100 ||
      statusCode > 599
    )
      return;
    const health = healthRoutes.has(route);
    const level =
      statusCode >= 500
        ? 'error'
        : statusCode >= 400
          ? 'warn'
          : health
            ? 'trace'
            : 'info';
    this.write(level, 'http.request.completed', 'http', {
      requestId,
      method: methods.has(method) ? method : 'OTHER',
      route: health || route === 'unmatched' ? route : 'unclassified',
      statusCode,
      durationMs: Number.isFinite(durationMs)
        ? Math.round(Math.max(0, Math.min(durationMs, 86_400_000)))
        : 0,
      ...(errorCode && Object.hasOwn(errors, errorCode) ? { errorCode } : {}),
    });
  }

  private write(
    level: LogSeverity,
    event:
      LifecycleEvent | 'http.request.completed' | 'auth.registration.failed',
    module: string,
    attributes: Record<string, string | number | boolean>,
  ): void {
    if (severity[level] < severity[this.configuration?.logLevel ?? 'info'])
      return;
    try {
      this.sink(
        JSON.stringify({
          timestamp: new Date().toISOString(),
          level,
          event,
          application: this.configuration?.name ?? 'iBeseech',
          environment: this.configuration?.environment ?? 'unknown',
          module,
          ...attributes,
        }),
        severity[level] >= severity.warn ? 'stderr' : 'stdout',
      );
    } catch {
      // Diagnostics must never prevent a response or resource cleanup.
    }
  }
}
