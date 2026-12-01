// This catalog owns all public messages and localization keys.
export const errors = {
  INVALID_REQUEST: [400, 'invalid_request', 'Invalid request.'],
  VALIDATION_FAILED: [400, 'validation_failed', 'Request validation failed.'],
  ONBOARDING_AGE_REQUIRED: [
    400,
    'onboarding_age_required',
    'You must be at least 18 to continue.',
  ],
  AUTHENTICATION_REQUIRED: [
    401,
    'authentication_required',
    'Authentication required.',
  ],
  FORBIDDEN_OPERATION: [403, 'forbidden_operation', 'Operation forbidden.'],
  RESOURCE_NOT_FOUND: [404, 'resource_not_found', 'Resource not found.'],
  CONFLICT: [409, 'conflict', 'Request conflicts with the current state.'],
  REGISTRATION_UNAVAILABLE: [
    403,
    'registration_unavailable',
    'Registration is unavailable right now.',
  ],
  REGISTRATION_CAPACITY_REACHED: [
    409,
    'registration_capacity_reached',
    'We cannot accept new registrations right now.',
  ],
  PAYLOAD_TOO_LARGE: [
    413,
    'payload_too_large',
    'Request payload is too large.',
  ],
  URI_TOO_LONG: [414, 'uri_too_long', 'Request URI is too long.'],
  UNSUPPORTED_MEDIA_TYPE: [
    415,
    'unsupported_media_type',
    'Unsupported media type.',
  ],
  RATE_LIMIT_EXCEEDED: [429, 'rate_limit_exceeded', 'Too many requests.'],
  INTERNAL_SERVER_ERROR: [
    500,
    'internal_server_error',
    'Internal server error.',
  ],
  SERVICE_UNAVAILABLE: [503, 'service_unavailable', 'Service unavailable.'],
  DEPENDENCY_UNAVAILABLE: [
    503,
    'dependency_unavailable',
    'A required dependency is unavailable.',
  ],
  DEPENDENCY_TIMEOUT: [
    503,
    'dependency_timeout',
    'A required dependency timed out.',
  ],
  CONSTRAINT_CONFLICT: [
    409,
    'constraint_conflict',
    'Request conflicts with the current state.',
  ],
  TRANSACTION_CONFLICT: [
    409,
    'transaction_conflict',
    'Concurrent changes prevented completion.',
  ],
} as const;

// Standardized local contract. Hosted exposure remains separately authorized.
export const registrationCapacityCode = 'REGISTRATION_CAPACITY_REACHED';
export type ErrorCode = keyof typeof errors;
export const requestSections = ['body', 'query', 'params', 'headers'] as const;
export type ValidationSection = (typeof requestSections)[number];

export interface ErrorResponse {
  statusCode: number;
  code: ErrorCode;
  messageKey: string;
  message: string;
  requestId: string;
  retryable: boolean;
  fields?: { field: ValidationSection; code: 'INVALID' }[];
  retryAfterSeconds?: number;
}
