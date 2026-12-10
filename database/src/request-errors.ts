import pg from 'pg';
import { Prisma } from '../generated/client/client.js';

type DatabaseFailure =
  'unavailable' | 'timeout' | 'constraint' | 'transaction' | 'unexpected';

const prismaFailures: Readonly<Partial<Record<string, DatabaseFailure>>> = {
  P1001: 'unavailable',
  P1002: 'timeout',
  P1008: 'timeout',
  P1017: 'unavailable',
  P2002: 'constraint',
  P2003: 'constraint',
  P2004: 'constraint',
  P2011: 'constraint',
  P2024: 'timeout',
  P2034: 'transaction',
};

function prismaFailure(code: string): DatabaseFailure {
  return Object.hasOwn(prismaFailures, code)
    ? (prismaFailures[code] ?? 'unexpected')
    : 'unexpected';
}

function postgresFailure(code: unknown): DatabaseFailure {
  if (typeof code !== 'string') return 'unexpected';
  if (/^23[0-9A-Z]{3}$/.test(code)) return 'constraint';
  if (code === '40001' || code === '40P01') return 'transaction';
  if (code === '57014' || code === '55P03') return 'timeout';
  if (
    /^08[0-9A-Z]{3}$/.test(code) ||
    code === '57P01' ||
    code === '25P03' ||
    code === '53300'
  ) {
    return 'unavailable';
  }
  return 'unexpected';
}

export function rawQueryCode(
  meta: Record<string, unknown> | undefined,
): unknown {
  if (meta?.code !== undefined) return meta.code;
  const adapter = meta?.driverAdapterError;
  if (typeof adapter !== 'object' || adapter === null || !('cause' in adapter))
    return undefined;
  const { cause } = adapter;
  if (typeof cause === 'object' && cause !== null && 'originalCode' in cause) {
    return cause.originalCode;
  }
  return undefined;
}

export function classifyDatabaseFailure(
  error: unknown,
): DatabaseFailure | undefined {
  if (error instanceof pg.DatabaseError) return postgresFailure(error.code);
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return error.code === 'P2010'
      ? postgresFailure(rawQueryCode(error.meta))
      : prismaFailure(error.code);
  }
  if (error instanceof Prisma.PrismaClientInitializationError) {
    return prismaFailure(error.errorCode ?? '');
  }
  if (
    error instanceof Prisma.PrismaClientUnknownRequestError ||
    error instanceof Prisma.PrismaClientValidationError ||
    error instanceof Prisma.PrismaClientRustPanicError
  )
    return 'unexpected';
  return undefined;
}
