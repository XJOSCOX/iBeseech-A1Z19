import { decimalInteger, type EnvironmentReader } from './validation.js';

// First value is the baseline, followed by the lower and upper bounds.
const policies = {
  HTTP_RECEIPT_TIMEOUT_MS: [5_000, 500, 15_000],
  HTTP_HANDLER_TIMEOUT_MS: [7_000, 500, 20_000],
  HTTP_CONNECTION_TIMEOUT_MS: [12_000, 1_000, 30_000],
  HTTP_KEEP_ALIVE_TIMEOUT_MS: [3_000, 500, 10_000],
  HTTP_MAX_URL_BYTES: [2_048, 256, 4_096],
  HTTP_MAX_BODY_BYTES: [16_384, 256, 65_536],
  HTTP_GENERAL_REQUESTS_PER_WINDOW: [120, 10, 240],
  HTTP_READINESS_REQUESTS_PER_WINDOW: [30, 5, 60],
  HTTP_GENERAL_CONCURRENCY: [32, 2, 64],
  HTTP_READINESS_CONCURRENCY: [24, 1, 32],
} as const;

export type HttpResourceLimits = Readonly<
  Record<keyof typeof policies, number>
>;
export const httpResourceVariables = Object.keys(
  policies,
) as (keyof typeof policies)[];
export const httpResourceDefaults = Object.freeze(
  Object.fromEntries(
    httpResourceVariables.map((key) => [key, policies[key][0]]),
  ),
) as HttpResourceLimits;

export function readHttpResources(
  reader: EnvironmentReader,
): HttpResourceLimits {
  const limits = { ...httpResourceDefaults };
  for (const key of httpResourceVariables) {
    const [defaultValue, min, max] = policies[key];
    const configured = reader.read(
      key,
      decimalInteger.refine((value) => value >= min && value <= max),
      {
        defaultValue,
        severity: 'fatal',
      },
    );
    if (configured !== undefined) limits[key] = configured;
  }
  if (
    limits.HTTP_HANDLER_TIMEOUT_MS <= limits.HTTP_RECEIPT_TIMEOUT_MS ||
    limits.HTTP_HANDLER_TIMEOUT_MS >= limits.HTTP_CONNECTION_TIMEOUT_MS
  ) {
    reader.addIssue('HTTP_HANDLER_TIMEOUT_MS', 'invalid', 'fatal');
  }
  return Object.freeze(limits);
}
