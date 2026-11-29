import console from 'node:console';
import type { ApiConfiguration } from '../../config/api-configuration.js';
import { healthPaths } from '../../health/health-paths.js';
import { errors } from '../errors/error-contract.js';
import { isRequestId } from '../request-correlation.js';
import {
  lifecycleEvents,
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
    event: LifecycleEvent | 'http.request.completed',
    module: string,
    attributes: Record<string, string | number>,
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
