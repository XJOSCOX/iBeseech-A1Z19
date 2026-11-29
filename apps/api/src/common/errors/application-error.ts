import type { ErrorCode } from './error-contract.js';

export class ApplicationError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly details?: {
      validationSection?: string;
      retryAfterSeconds?: number;
    },
  ) {
    super('Application request failed.');
  }
}
