import { randomUUID } from 'node:crypto';

export const requestIdHeader = 'x-request-id';
export const createRequestId = () => randomUUID();
