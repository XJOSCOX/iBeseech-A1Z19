import { createHash } from 'node:crypto';
import type { DatabaseConnection } from '@ibeseech/database';
import { ApplicationError } from '../common/errors/application-error.js';
import { isRecord, uuidPattern } from './provider-contract.js';

const requirementsVersion = 1;
const text = (key: string, max: number, required = false) => ({
  key,
  max,
  required,
});
const choice = (key: string, options: readonly string[], required = false) => ({
  ...text(key, 64, required),
  options,
});
const fields: readonly {
  key: string;
  max: number;
  required: boolean;
  options?: readonly string[];
}[] = [
  text('firstName', 80, true),
  text('sex', 80, true),
  text('birthDate', 10, true),
  choice('datingPreference', ['men', 'women', 'both'], true),
  text('religion', 100),
  choice(
    'relationshipIntentions',
    [
      'marriage',
      'life_partner',
      'long_term',
      'short_term',
      'casual',
      'friendship',
      'exploring',
      'undecided',
    ],
    true,
  ),
  text('educationLevel', 100),
  text('school', 160),
  text('occupation', 160),
  text('smoking', 80),
  text('drinking', 80),
  choice('relationshipStructure', [
    'monogamous',
    'non_monogamous',
    'open',
    'polyamorous',
    'undecided',
  ]),
  text('height', 30),
  text('children', 100),
  text('familyPlans', 100),
  text('languages', 240),
  text('interests', 400),
  text('biography', 1500),
  ...Array.from({ length: 5 }, (_, index) => text('prompt' + (index + 1), 350)),
  text('preferredAgeRange', 24),
  text('preferredDistance', 40),
];
const byKey = new Map(fields.map((field) => [field.key, field]));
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

export function parseDraftMutation(body: unknown, now: Date = new Date()) {
  if (!isRecord(body) || Object.keys(body).length !== 5) invalid();
  const { operationId, revision, version, field, value } = body;
  if (
    typeof operationId !== 'string' ||
    !uuidPattern.test(operationId) ||
    typeof revision !== 'number' ||
    !Number.isInteger(revision) ||
    revision < 0 ||
    revision >= 2147483647 ||
    version !== requirementsVersion ||
    typeof field !== 'string'
  )
    invalid();
  const definition = byKey.get(field);
  if (
    !definition ||
    (value === null && definition.required) ||
    (value !== null && typeof value !== 'string')
  )
    invalid();
  const answer = value?.trim() ?? null;
  if (answer !== null) {
    if (
      !answer ||
      Array.from(answer).length > definition.max ||
      Array.from(answer).some((character) => {
        const code = character.charCodeAt(0);
        return (
          (code < 32 && !['\t', '\n', '\r'].includes(character)) || code === 127
        );
      }) ||
      (definition.options && !definition.options.includes(answer))
    )
      invalid();
    if (field === 'birthDate') {
      const age = ageOn(answer, now);
      if (age === null) invalid();
      if (age < 18) throw new ApplicationError('ONBOARDING_AGE_REQUIRED');
    }
    if (field === 'preferredAgeRange') {
      const bounds = /^(\d{2,4})\s*-\s*(\d{2,4})$/.exec(answer);
      if (
        !bounds ||
        Number(bounds[1]) < 18 ||
        Number(bounds[1]) > Number(bounds[2])
      )
        invalid();
    }
  }
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([version, revision, field, answer]))
    .digest('hex');
  return { operationId, revision, fingerprint, patch: { [field]: answer } };
}

interface Owner {
  accountId: string;
  id: string;
  accessDigest: string;
  environment: string;
}

export class OnboardingDrafts {
  constructor(private readonly client: () => DatabaseConnection['client']) {}

  async access(owner: Owner, mutation?: ReturnType<typeof parseDraftMutation>) {
    const [row] = await this.client().$queryRaw<
      {
        result:
          | { outcome: 'ok'; revision: number; answers: Answers }
          | { outcome: 'denied' | 'conflict' };
      }[]
    >`
      SELECT ibeseech.onboarding_draft(
        ${owner.accountId}::uuid,${owner.id}::uuid,${owner.accessDigest}::text,${owner.environment}::text,
        ${requirementsVersion}::integer,${mutation?.operationId ?? null}::uuid,${mutation?.revision ?? null}::integer,
        ${mutation?.fingerprint ?? null}::text,${mutation ? JSON.stringify(mutation.patch) : null}::jsonb
      ) AS result
    `;
    const result = row?.result;
    if (!result || result.outcome === 'denied')
      throw new ApplicationError('AUTHENTICATION_REQUIRED');
    if (result.outcome !== 'ok') throw new ApplicationError('CONFLICT');
    return draftView(result.revision, result.answers);
  }
}

export function draftView(
  revision: number,
  answers: Answers,
  now: Date = new Date(),
) {
  const age = answers.birthDate ? ageOn(answers.birthDate, now) : null;
  const missingRequired = fields
    .filter(
      ({ key, required }) =>
        required &&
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
