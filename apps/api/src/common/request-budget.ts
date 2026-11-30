import type { HttpResourceLimits } from '@ibeseech/configuration/server';

const windowMs = 10_000;

export function createRequestBudget(
  limits: HttpResourceLimits,
  now = () => performance.now(),
) {
  const general = { windowEnd: 0, used: 0, active: 0 };
  const readiness = { windowEnd: 0, used: 0, active: 0 };

  return (isReadiness: boolean) => {
    const bucket = isReadiness ? readiness : general;
    const quota = isReadiness
      ? limits.HTTP_READINESS_REQUESTS_PER_WINDOW
      : limits.HTTP_GENERAL_REQUESTS_PER_WINDOW;
    const concurrency = isReadiness
      ? limits.HTTP_READINESS_CONCURRENCY
      : limits.HTTP_GENERAL_CONCURRENCY;
    const current = now();
    if (current >= bucket.windowEnd) {
      bucket.windowEnd = current + windowMs;
      bucket.used = 0;
    }
    if (bucket.used >= quota) {
      return {
        retryAfterSeconds: Math.ceil((bucket.windowEnd - current) / 1_000),
      };
    }
    if (bucket.active >= concurrency) return { retryAfterSeconds: 1 };

    bucket.used++;
    bucket.active++;
    return {
      release: () => {
        bucket.active--;
      },
    };
  };
}
