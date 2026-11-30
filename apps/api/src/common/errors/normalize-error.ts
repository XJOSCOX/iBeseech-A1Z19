import { HttpException } from '@nestjs/common';
import { classifyDatabaseFailure } from '@ibeseech/database';
import { ApplicationError } from './application-error.js';
import {
  errors,
  requestSections,
  type ErrorCode,
  type ErrorResponse,
} from './error-contract.js';

const statusCodes: Readonly<Partial<Record<number, ErrorCode>>> = {
  400: 'INVALID_REQUEST',
  401: 'AUTHENTICATION_REQUIRED',
  403: 'FORBIDDEN_OPERATION',
  404: 'RESOURCE_NOT_FOUND',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  414: 'URI_TOO_LONG',
  415: 'UNSUPPORTED_MEDIA_TYPE',
  422: 'VALIDATION_FAILED',
  429: 'RATE_LIMIT_EXCEEDED',
  503: 'SERVICE_UNAVAILABLE',
};

const transportCodes: Readonly<Partial<Record<string, ErrorCode>>> = {
  FST_ERR_HANDLER_TIMEOUT: 'SERVICE_UNAVAILABLE',
  FST_ERR_VALIDATION: 'VALIDATION_FAILED',
  FST_ERR_BAD_URL: 'INVALID_REQUEST',
  FST_ERR_INVALID_URL: 'INVALID_REQUEST',
  FST_ERR_MAX_PARAM_LENGTH: 'URI_TOO_LONG',
  FST_ERR_CTP_INVALID_CONTENT_LENGTH: 'INVALID_REQUEST',
  FST_ERR_CTP_EMPTY_JSON_BODY: 'INVALID_REQUEST',
  FST_ERR_CTP_INVALID_JSON_BODY: 'INVALID_REQUEST',
  FST_ERR_CTP_BODY_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  FST_ERR_CTP_INVALID_MEDIA_TYPE: 'UNSUPPORTED_MEDIA_TYPE',
};

const databaseCodes = {
  unavailable: 'DEPENDENCY_UNAVAILABLE',
  timeout: 'DEPENDENCY_TIMEOUT',
  constraint: 'CONSTRAINT_CONFLICT',
  transaction: 'TRANSACTION_CONFLICT',
  unexpected: 'INTERNAL_SERVER_ERROR',
} as const;

interface NormalizedError {
  code: ErrorCode;
  status?: number;
  validationSection?: unknown;
  retryAfter?: number;
}

function recognize(error: unknown, transport: boolean): NormalizedError {
  if (error instanceof ApplicationError && Object.hasOwn(errors, error.code)) {
    return {
      code: error.code,
      validationSection: error.details?.validationSection,
      retryAfter: error.details?.retryAfterSeconds,
    };
  }
  if (error instanceof HttpException) {
    const status = error.getStatus();
    if (Number.isInteger(status) && status >= 400 && status <= 599) {
      return {
        code:
          statusCodes[status] ??
          (status < 500 ? 'INVALID_REQUEST' : 'INTERNAL_SERVER_ERROR'),
        status,
      };
    }
  }
  if (
    transport &&
    error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string' &&
    Object.hasOwn(transportCodes, error.code)
  ) {
    const code = transportCodes[error.code];
    if (code)
      return {
        code,
        validationSection:
          'validationContext' in error ? error.validationContext : undefined,
      };
  }
  const database = classifyDatabaseFailure(error);
  return { code: database ? databaseCodes[database] : 'INTERNAL_SERVER_ERROR' };
}

export function normalizeError(
  error: unknown,
  requestId: string,
  transport = false,
): ErrorResponse {
  let known: NormalizedError;
  try {
    known = recognize(error, transport);
  } catch {
    // A malformed exception object must also get a safe response.
    known = { code: 'INTERNAL_SERVER_ERROR' };
  }
  const [defaultStatus, key, message] = errors[known.code];
  const statusCode = known.status ?? defaultStatus;
  const body: ErrorResponse = {
    statusCode,
    code: known.code,
    messageKey: `error.${key}`,
    message,
    requestId,
    retryable: statusCode === 429 || statusCode === 503,
  };
  if (known.code === 'VALIDATION_FAILED') {
    const field = requestSections.find(
      (section) =>
        section === known.validationSection ||
        (section === 'query' && known.validationSection === 'querystring'),
    );
    if (field) body.fields = [{ field, code: 'INVALID' }];
  }
  const delay = known.retryAfter;
  if (
    body.retryable &&
    typeof delay === 'number' &&
    Number.isSafeInteger(delay) &&
    delay >= 0 &&
    delay <= 86_400
  ) {
    body.retryAfterSeconds = delay;
  }
  return body;
}
