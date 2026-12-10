import { AsyncLocalStorage } from 'node:async_hooks';
import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { rawQueryCode } from './request-errors.js';

export type PerformanceStage =
  | 'authentication'
  | 'location_state'
  | 'discovery_capabilities'
  | 'session_fence'
  | 'pool_acquire'
  | 'transaction_start'
  | 'protected_sql'
  | 'media_authorize'
  | 'media_redeem'
  | 'storage_headers'
  | 'storage_first_byte'
  | 'storage_transfer'
  | 'dependency';

export type StageObserver = (
  stage: PerformanceStage,
  started: number,
) => (error?: unknown) => void;

export const performanceCapture = new AsyncLocalStorage<StageObserver>();

export function startPerformanceStage(stage: PerformanceStage) {
  const observe = performanceCapture.getStore();
  if (!observe) return undefined;
  const started = performance.now();
  return observe(stage, started);
}

export function measurePerformance<T>(
  stage: PerformanceStage,
  operation: () => Promise<T>,
): Promise<T> {
  const finish = startPerformanceStage(stage);
  if (!finish) return operation();
  return (async () => {
    try {
      const value = await operation();
      finish();
      return value;
    } catch (error) {
      finish(error);
      throw error;
    }
  })();
}

const postgresCodes = new Set([
  '55P03',
  '57014',
  '25P03',
  '40001',
  '40P01',
  '53300',
  '57P01',
  '08000',
  '08001',
  '08003',
  '08004',
  '08006',
  '23503',
  '23505',
]);
const prismaCodes = new Set([
  'P1001',
  'P1002',
  'P1008',
  'P1017',
  'P2010',
  'P2024',
  'P2028',
  'P2034',
]);
const transportCodes = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'EPIPE',
  'ENOTFOUND',
]);

export function diagnosticFailure(error: unknown) {
  if (typeof error !== 'object' || error === null)
    return { category: 'unexpected' };
  const code = 'code' in error ? error.code : undefined;
  const prisma =
    typeof code === 'string' && prismaCodes.has(code) ? code : undefined;
  const meta =
    'meta' in error && typeof error.meta === 'object' && error.meta !== null
      ? (error.meta as Record<string, unknown>)
      : undefined;
  const cause = 'cause' in error ? error.cause : undefined;
  const sqlCode =
    code === 'P2010'
      ? rawQueryCode(meta)
      : typeof cause === 'object' && cause !== null && 'originalCode' in cause
        ? cause.originalCode
        : code;
  if (typeof sqlCode === 'string' && postgresCodes.has(sqlCode))
    return {
      category: 'postgres',
      postgres: sqlCode,
      ...(prisma && { prisma }),
    };
  if (prisma) return { category: 'prisma', prisma };
  if (typeof code === 'string' && transportCodes.has(code))
    return { category: 'transport', transport: code };
  if (error instanceof Error) {
    if (error.message === 'timeout exceeded when trying to connect')
      return { category: 'pool_timeout' };
    if (error.message === 'Query read timeout')
      return { category: 'client_query_timeout' };
    if (error.name === 'AbortError' || error.name === 'TimeoutError')
      return { category: error.name === 'AbortError' ? 'aborted' : 'timeout' };
  }
  return { category: 'unexpected' };
}

function observeSql<
  T extends {
    queryRaw: (...args: never[]) => Promise<unknown>;
    executeRaw: (...args: never[]) => Promise<unknown>;
  },
>(target: T) {
  // Preserve the actual adapter/transaction instance and method receivers.
  const queryRaw = target.queryRaw.bind(target);
  const executeRaw = target.executeRaw.bind(target);
  Object.assign(target, {
    queryRaw: (...args: never[]) =>
      measurePerformance('protected_sql', () => queryRaw(...args)),
    executeRaw: (...args: never[]) =>
      measurePerformance('protected_sql', () => executeRaw(...args)),
  });
  return target;
}

export class PerformancePrismaPg extends PrismaPg {
  override async connect(): ReturnType<PrismaPg['connect']> {
    const adapter = await super.connect();
    const pool = adapter.underlyingDriver();
    const connect = pool.connect.bind(pool);
    type Callback = Parameters<pg.Pool['connect']>[0];
    function acquire(): Promise<pg.PoolClient>;
    function acquire(callback: Callback): void;
    function acquire(callback?: Callback): Promise<pg.PoolClient> | void {
      const finish = startPerformanceStage('pool_acquire');
      if (!callback) {
        const pending = connect();
        return finish
          ? pending.then(
              (client) => {
                finish();
                return client;
              },
              (error: unknown) => {
                finish(error);
                throw error;
              },
            )
          : pending;
      }
      return connect(
        finish
          ? (error, client, release) => {
              finish(error);
              callback(error, client, release);
            }
          : callback,
      );
    }
    pool.connect = acquire;
    const begin = adapter.startTransaction.bind(adapter);
    adapter.startTransaction = (isolation) =>
      measurePerformance('transaction_start', async () =>
        observeSql(await begin(isolation)),
      );
    return observeSql(adapter);
  }
}
