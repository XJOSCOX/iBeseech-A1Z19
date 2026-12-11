import { httpResourceDefaults } from '@ibeseech/configuration/server';
import type { BackendLogger } from '../common/logging/backend-logger.js';
import { drainMaintenance } from '../common/maintenance-drain.js';
import type { DatabaseConnection } from '@ibeseech/database';
import type { LocationCommand } from './location-command.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { isRecord, uuidPattern } from './provider-contract.js';

const requirementsVersion = 1;
const unsupportedJsonbText = (value: string) =>
  value.includes('\0') || /[\uD800-\uDFFF]/u.test(value);
const savedDeviceLabels = {
  en: 'Refresh to update',
  de: 'Zum Aktualisieren neu laden',
  es: 'Actualiza la ubicación',
  fr: 'Actualisez la position',
  ht: 'Rafrechi kote a',
  it: 'Aggiorna la posizione',
  nl: 'Vernieuw de locatie',
  pt: 'Atualize a localização',
};

function savedDeviceLabel(language?: string): string {
  const primary = language?.split(/[-,;]/, 1)[0]?.toLowerCase();
  return primary && Object.hasOwn(savedDeviceLabels, primary)
    ? savedDeviceLabels[primary as keyof typeof savedDeviceLabels]
    : savedDeviceLabels.en;
}

interface FieldDefinition {
  key: string;
  max: number;
  required: boolean;
  options?: readonly string[];
  multiple?: boolean;
  minSelections?: number;
  maxSelections?: number;
}

type Answers = Record<string, string | null>;

export function ageOn(birthday: string, now: Date): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthday) || birthday.startsWith('0000'))
    return null;
  const date = new Date(birthday + 'T00:00:00Z');
  if (
    !Number.isFinite(date.valueOf()) ||
    date.toISOString().slice(0, 10) !== birthday ||
    date > now
  )
    return null;
  const age = now.getUTCFullYear() - date.getUTCFullYear();
  // A leap-day birthday reaches the new age on March 1 in a non-leap year.
  const beforeBirthday = now.toISOString().slice(5, 10) < birthday.slice(5);
  return age - Number(beforeBirthday);
}

function invalid(): never {
  throw new ApplicationError('VALIDATION_FAILED', {
    validationSection: 'body',
  });
}

export function parseDraftMutation(body: unknown) {
  if (!isRecord(body)) invalid();
  const {
    operationId,
    revision,
    version,
    field,
    value,
    configurationRevision,
  } = body;
  if (
    Object.keys(body).some(
      (key) =>
        ![
          'operationId',
          'revision',
          'version',
          'field',
          'value',
          'configurationRevision',
        ].includes(key),
    )
  )
    invalid();
  if (
    typeof operationId !== 'string' ||
    !uuidPattern.test(operationId) ||
    typeof revision !== 'number' ||
    !Number.isInteger(revision) ||
    revision < 0 ||
    revision >= 2147483647 ||
    (configurationRevision !== undefined &&
      (typeof configurationRevision !== 'number' ||
        !Number.isInteger(configurationRevision) ||
        configurationRevision < 1 ||
        configurationRevision > 2147483647)) ||
    version !== requirementsVersion ||
    typeof field !== 'string'
  )
    invalid();
  if (value !== null && typeof value !== 'string') invalid();
  // Reject transport values PostgreSQL cannot represent as JSONB strings.
  const answer = value?.trim() ?? null;
  if (
    unsupportedJsonbText(field) ||
    (answer !== null && unsupportedJsonbText(answer))
  )
    invalid();
  return {
    operationId,
    revision,
    configurationRevision,
    patch: { [field]: answer },
  };
}

export function parseProfileCompletion(body: unknown): string {
  if (
    !isRecord(body) ||
    Object.keys(body).length !== 1 ||
    typeof body.reviewToken !== 'string' ||
    !/^[0-9a-f]{64}$/.test(body.reviewToken)
  )
    invalid();
  return body.reviewToken;
}

interface Owner {
  accountId: string;
  id: string;
  accessDigest: string;
  environment: string;
}

const datingPreferenceCommands = new Set([
  'radius',
  'unit',
  'ageRange',
  'modes',
  'smoking',
  'drinking',
  'relationshipStructure',
  'deviceChallenge',
  'deviceFix',
  'clearDevice',
]);

export function parseDatingPreferenceMutation(body: unknown) {
  if (!isRecord(body) || Object.keys(body).length !== 5) invalid();
  const { operationId, revision, version, field, value } = body;
  if (
    typeof operationId !== 'string' ||
    !uuidPattern.test(operationId) ||
    typeof revision !== 'number' ||
    !Number.isInteger(revision) ||
    revision < 0 ||
    revision >= 2147483647 ||
    version !== 1 ||
    typeof field !== 'string' ||
    !datingPreferenceCommands.has(field) ||
    !Object.hasOwn(body, 'value')
  )
    invalid();
  const payload = JSON.stringify(value);
  if (
    !payload ||
    payload.length > 1024 ||
    /\\u0000|\\ud[89a-f][0-9a-f]{2}/i.test(payload)
  )
    invalid();
  return { operationId, revision, version, field, payload };
}

export function onboardingError(outcome: unknown): never {
  if (outcome === 'invalid') invalid();
  if (outcome === 'conflict') throw new ApplicationError('CONFLICT');
  if (outcome === 'age_required')
    throw new ApplicationError('ONBOARDING_AGE_REQUIRED');
  throw new ApplicationError('AUTHENTICATION_REQUIRED');
}

export class OnboardingDrafts {
  constructor(
    private readonly client: () => Pick<
      DatabaseConnection['client'],
      '$queryRaw'
    >,
    private readonly locationCatalog?: string,
  ) {}

  async privacy(
    owner: Owner,
    change?: unknown,
    extended = false,
    activityPrivacy = false,
  ) {
    if (
      change !== undefined &&
      (!isRecord(change) ||
        Object.keys(change).length !==
          (Object.hasOwn(change, 'resultsIdentityOnly') ? 8 : 7))
    )
      invalid();
    const payload = change === undefined ? null : JSON.stringify(change);
    if (
      payload &&
      (payload.length > 1500 || /\\u0000|\\ud[89a-f][0-9a-f]{2}/i.test(payload))
    )
      invalid();
    const [row] = await this.client().$queryRaw<
      { result: Record<string, unknown> }[]
    >`
      SELECT CASE WHEN ${activityPrivacy}::boolean THEN ibeseech.profile_privacy_presence(
        ${owner.accountId}::uuid,${owner.id}::uuid,${owner.accessDigest}::text,${owner.environment}::text,${payload}::jsonb
      ) WHEN ${extended}::boolean THEN ibeseech.profile_privacy_full(
        ${owner.accountId}::uuid,${owner.id}::uuid,${owner.accessDigest}::text,${owner.environment}::text,${payload}::jsonb
      ) ELSE ibeseech.profile_privacy_command(
        ${owner.accountId}::uuid,${owner.id}::uuid,${owner.accessDigest}::text,${owner.environment}::text,${payload}::jsonb
      ) END AS result
    `;
    const { outcome, ...snapshot } = row?.result ?? {};
    if (outcome === 'verification_required')
      throw new ApplicationError('FORBIDDEN_OPERATION');
    if (outcome !== 'ok') onboardingError(outcome);
    return snapshot;
  }

  async location(owner: Owner, command: LocationCommand) {
    const [row] = await this.client().$queryRaw<
      { result: Record<string, unknown> }[]
    >`
      SELECT ibeseech.member_location_command(
        ${owner.accountId}::uuid,${owner.id}::uuid,${owner.accessDigest}::text,${owner.environment}::text,
        ${this.locationCatalog ?? null}::text,${command.operationId}::uuid,${command.action}::text,${command.payload}::jsonb
      ) AS result
    `;
    const result = row?.result;
    if (
      !result ||
      result.outcome === 'denied' ||
      result.outcome === 'age_required'
    ) {
      onboardingError(result?.outcome);
    }
    return command.action !== 'export' &&
      isRecord(result?.location) &&
      isRecord(result.location.refresh)
      ? { ...result, observationProtocol: 3 }
      : result;
  }

  async datingPreferences(
    owner: Owner,
    mutation?: ReturnType<typeof parseDatingPreferenceMutation>,
    language?: string,
  ) {
    const [row] = await this.client().$queryRaw<
      { result: Record<string, unknown> }[]
    >`
      SELECT ibeseech.dating_preferences_with_location(
        ${owner.accountId}::uuid,${owner.id}::uuid,${owner.accessDigest}::text,${owner.environment}::text,
        ${mutation?.version ?? 1}::integer,${mutation?.operationId ?? null}::uuid,${mutation?.revision ?? null}::integer,
        ${mutation?.field ?? null}::text,${mutation?.payload ?? null}::jsonb,${this.locationCatalog ?? null}::text
      ) AS result
    `;
    const { outcome, ...snapshot } = row?.result ?? {};
    if (outcome !== 'ok') onboardingError(outcome);
    if (
      isRecord(snapshot.deviceCity) &&
      snapshot.deviceCity.code === 'saved-device'
    ) {
      const deviceCity = {
        ...snapshot.deviceCity,
        label: savedDeviceLabel(language),
      };
      return { ...snapshot, location: deviceCity, deviceCity };
    }
    return snapshot;
  }

  async completion(
    owner: Owner,
    reviewedToken?: string,
    extended = false,
    locationManagement = false,
    language?: string,
  ) {
    const [row] = await this.client().$queryRaw<
      {
        result:
          | {
              outcome: 'ok';
              revision: number;
              configurationRevision: number;
              answers: Answers;
              fields: FieldDefinition[];
              missingRequired: string[];
              photoCount: number;
              minPhotos: number;
              videoCount: number;
              minVideos: number;
              datingCity: string | null;
              datingCityNeedsRefresh?: boolean;
              datingRegionCode: string | null;
              locationReady: boolean;
              ready: boolean;
              completed: boolean;
              reviewToken: string;
              locationManagement?: Record<string, unknown>;
            }
          | { outcome: 'denied' | 'conflict' | 'invalid' };
      }[]
    >`
      SELECT CASE WHEN ${extended}::boolean THEN ibeseech.profile_completion_full(
        ${owner.accountId}::uuid,${owner.id}::uuid,${owner.accessDigest}::text,${owner.environment}::text,
        ${this.locationCatalog ?? null}::text,${reviewedToken ?? null}::text
      ) ELSE ibeseech.profile_completion(
        ${owner.accountId}::uuid,${owner.id}::uuid,${owner.accessDigest}::text,${owner.environment}::text,
        ${this.locationCatalog ?? null}::text,${reviewedToken ?? null}::text
      ) END AS result
    `;
    const result = row?.result;
    if (result?.outcome !== 'ok') onboardingError(result?.outcome);
    return {
      draft: {
        ...draftView(result.revision, result.answers, result.fields),
        configurationRevision: result.configurationRevision,
      },
      missingRequired: result.missingRequired,
      photoCount: result.photoCount,
      minPhotos: result.minPhotos,
      videoCount: result.videoCount,
      minVideos: result.minVideos,
      datingCity: result.datingCityNeedsRefresh
        ? savedDeviceLabel(language)
        : result.datingCity,
      datingRegionCode: result.datingRegionCode,
      locationReady: result.locationReady,
      ready: result.ready,
      completed: result.completed,
      reviewToken: result.reviewToken,
      ...(locationManagement
        ? { locationManagement: result.locationManagement }
        : {}),
    };
  }

  async access(
    owner: Owner,
    mutation?: ReturnType<typeof parseDraftMutation>,
    extended = false,
  ) {
    const [row] = await this.client().$queryRaw<
      {
        result:
          | {
              outcome: 'ok';
              revision: number;
              configurationRevision: number;
              answers: Answers;
              fields: FieldDefinition[];
            }
          | { outcome: 'denied' | 'conflict' | 'invalid' | 'age_required' };
      }[]
    >`
      SELECT CASE WHEN ${extended}::boolean THEN ibeseech.onboarding_draft_full(
        ${owner.accountId}::uuid,${owner.id}::uuid,${owner.accessDigest}::text,${owner.environment}::text,
        ${requirementsVersion}::integer,${mutation?.operationId ?? null}::uuid,${mutation?.revision ?? null}::integer,
        ${mutation ? JSON.stringify(mutation.patch) : null}::jsonb, ${mutation?.configurationRevision ?? null}::integer
      ) ELSE ibeseech.onboarding_draft(
        ${owner.accountId}::uuid,${owner.id}::uuid,${owner.accessDigest}::text,${owner.environment}::text,
        ${requirementsVersion}::integer,${mutation?.operationId ?? null}::uuid,${mutation?.revision ?? null}::integer,
        ${mutation ? JSON.stringify(mutation.patch) : null}::jsonb, ${mutation?.configurationRevision ?? null}::integer
      ) END AS result
    `;
    const result = row?.result;
    if (result?.outcome !== 'ok') onboardingError(result?.outcome);
    return {
      ...draftView(result.revision, result.answers, result.fields),
      configurationRevision: result.configurationRevision,
    };
  }
}

export const DEVICE_LOCATION_RETENTION = Symbol('DEVICE_LOCATION_RETENTION');

export class DeviceLocationRetention {
  private readonly timer: ReturnType<typeof setInterval>;
  private running?: Promise<void>;
  private shutdown?: Promise<void>;
  private drainTimedOut = false;
  private failed = false;

  constructor(
    client: () => DatabaseConnection['client'],
    private readonly logger?: BackendLogger,
    private readonly drainMs = httpResourceDefaults.HTTP_HANDLER_TIMEOUT_MS,
  ) {
    this.timer = setInterval(() => {
      if (this.running || this.shutdown) return;
      this.running = Promise.resolve()
        .then(async () => {
          if (this.shutdown) return;
          try {
            await client()
              .$executeRaw`SELECT ibeseech.cleanup_device_dating_location()`;
            this.recordOutcome(false);
          } catch {
            this.recordOutcome(true);
          }
        })
        .finally(() => {
          this.running = undefined;
        });
    }, 60_000);
    this.timer.unref();
  }

  private recordOutcome(failed: boolean) {
    if (this.drainTimedOut || failed === this.failed) return;
    this.failed = failed;
    this.logger?.lifecycle(
      failed ? 'location.cleanup.failed' : 'location.cleanup.recovered',
    );
  }

  beforeApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    return (this.shutdown ??= this.drain());
  }

  async waitForPendingMaintenance(): Promise<void> {
    await this.running;
  }

  private async drain() {
    if (!(await drainMaintenance([this.running], this.drainMs))) {
      this.drainTimedOut = true;
      this.logger?.lifecycle('location.cleanup.drain_timed_out');
    }
  }
}

export function draftView(
  revision: number,
  answers: Answers,
  fields: readonly FieldDefinition[],
  now: Date = new Date(),
) {
  const age = answers.birthDate ? ageOn(answers.birthDate, now) : null;
  const missingRequired = fields
    .filter(
      ({ key, required }) =>
        required &&
        (key !== 'school' || answers.school !== null) &&
        (!answers[key] || (key === 'birthDate' && (age === null || age < 18))),
    )
    .map(({ key }) => key);
  const answered = fields.filter(
    ({ key }) => Object.hasOwn(answers, key) && !missingRequired.includes(key),
  ).length;
  return {
    version: requirementsVersion,
    revision,
    fields,
    answers,
    age,
    progress: {
      answered,
      total: fields.length,
      missingRequired,
      nextField:
        fields.find(
          ({ key }) =>
            !Object.hasOwn(answers, key) || missingRequired.includes(key),
        )?.key ?? null,
      pendingStages: ['location', 'media', 'verification', 'review'],
      discoveryEligible: false,
    },
  };
}
