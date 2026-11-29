import { randomUUID } from 'node:crypto';

export const requestIdHeader = 'x-request-id';
export const createRequestId = () => randomUUID();

export function isRequestId(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
    value,
  );
}
