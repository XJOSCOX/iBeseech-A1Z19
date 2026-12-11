import { Buffer } from 'node:buffer';
import { createHmac } from 'node:crypto';
import type { DatabaseConnection } from '@ibeseech/database';
import { OnboardingDrafts } from '../auth/onboarding-drafts.js';
import { isRecord, uuidPattern } from '../auth/provider-contract.js';
import { ApplicationError } from '../common/errors/application-error.js';
import {
  parseDiscoveryQuery,
  type DiscoveryService,
  type Owner,
  type QueryResult,
} from './discovery-service.js';

type Client = DatabaseConnection['client'];
type Transaction = Pick<Client, '$queryRaw'>;
type Decision = { outcome: string; ordinal?: number };
type ReceiptPage = QueryResult & {
  receiptOutcome?: 'page' | 'empty';
  snapshotExpiresAt?: string;
  grant?: { id: string; leaseId: string; expiresAt: string } | null;
};

export const startupResponseLimit = 16_384;
const invalid = () =>
  new ApplicationError('VALIDATION_FAILED', { validationSection: 'body' });

export function parseStartupIntent(body: unknown) {
  if (
    !isRecord(body) ||
    Object.keys(body).some(
      (key) =>
        ![
          'permission',
          'ordinal',
          'operationId',
          'action',
          'selectedSlot',
          'filters',
        ].includes(key),
    ) ||
    (body.permission !== 'approximate' && body.permission !== 'precise') ||
    (body.action !== 'bootstrap' && body.action !== 'abandon') ||
    typeof body.ordinal !== 'number' ||
    !Number.isInteger(body.ordinal) ||
    body.ordinal < 1 ||
    body.ordinal > 2_147_483_647 ||
    typeof body.operationId !== 'string' ||
    !uuidPattern.test(body.operationId)
  )
    throw invalid();
  const input = parseDiscoveryQuery({
    filters: body.filters ?? {},
    selectedSlot: body.selectedSlot ?? null,
    pageSize: 1,
  });
  return {
    permission: body.permission,
    action: body.action,
    ordinal: body.ordinal,
    operationId: body.operationId,
    input,
  };
}

type Intent = ReturnType<typeof parseStartupIntent>;
type Budget = (
  category: 'onboarding' | 'discovery',
  action: () => Promise<void>,
) => Promise<void>;
type Context = {
  session: object;
  location?: object;
  capabilities?: Record<string, unknown>;
  observedAt?: string;
};
class Oversize extends Error {}

export class DiscoveryStartup {
  private readonly intentKey: Buffer;

  constructor(
    private readonly database: () => Client,
    private readonly discovery: DiscoveryService,
    bindingKey: Buffer,
    private readonly catalog: string | undefined,
  ) {
    this.intentKey = createHmac('sha256', bindingKey)
      .update('ibeseech.discovery.startup.intent.v2')
      .digest();
  }

  async respond(
    owner: Owner,
    intent: Intent,
    context: Context,
    checkOpen: () => void,
    budget: Budget,
  ) {
    // Sorting the allowed filter map matches the ordinary discovery cursor contract.
    const canonical = Object.entries(intent.input.filters).sort(
      ([first], [second]) => first.localeCompare(second),
    );
    const fingerprint = createHmac('sha256', this.intentKey)
      .update(
        JSON.stringify([
          2,
          owner.environment,
          owner.id,
          intent.ordinal,
          intent.operationId,
          intent.permission,
          intent.input.selectedSlot,
          canonical,
        ]),
      )
      .digest();
    const args = [
      owner.accountId,
      owner.id,
      owner.accessDigest,
      owner.environment,
      intent.ordinal,
      intent.operationId,
      fingerprint,
    ] as const;
    const begin = async (
      tx: Transaction,
      mode: 'claim' | 'abandon' | 'fallback',
    ) => {
      const [row] = await tx.$queryRaw<{ result: Decision }[]>`
        SELECT ibeseech.begin_discovery_startup(${args[0]}::uuid,${args[1]}::uuid,${args[2]},${args[3]},${args[4]}::int,${args[5]}::uuid,${args[6]}::bytea,${mode}) AS result
      `;
      if (!row || row.result.outcome === 'denied')
        throw new ApplicationError('AUTHENTICATION_REQUIRED');
      if (row.result.outcome === 'invalid') throw invalid();
      return row.result;
    };
    const finish = async (tx: Transaction, expected: string) => {
      checkOpen();
      const [row] = await tx.$queryRaw<{ result: string }[]>`
        SELECT ibeseech.finish_discovery_startup(${args[0]}::uuid,${args[1]}::uuid,${args[2]},${args[3]},${args[4]}::int,${args[5]}::uuid,${args[6]}::bytea) AS result
      `;
      if (row?.result === 'denied')
        throw new ApplicationError('AUTHENTICATION_REQUIRED');
      if (row?.result !== expected) throw new ApplicationError('CONFLICT');
      checkOpen();
    };
    const envelope = (outcome: string, ordinal?: number) => ({
      version: 2,
      context,
      outcome,
      ordinal,
    });
    const bounded = <T>(value: T) => {
      if (Buffer.byteLength(JSON.stringify(value)) > startupResponseLimit)
        throw new Oversize();
      return value;
    };
    const contextOnly = (outcome: string, ordinal?: number) => {
      const result = envelope(outcome, ordinal);
      if (Buffer.byteLength(JSON.stringify(result)) <= startupResponseLimit)
        return result;
      return { ...result, context: { session: context.session } };
    };
    const transact = <T>(work: (tx: Transaction) => Promise<T>) =>
      this.database().$transaction(work, { isolationLevel: 'ReadCommitted' });

    const capabilities = context.capabilities;
    const policy = capabilities?.policy;
    const revision = capabilities?.revision;
    if (intent.action === 'abandon') {
      return transact(async (tx) => {
        checkOpen();
        const decision = await begin(tx, 'abandon');
        checkOpen();
        return contextOnly(
          decision.outcome === 'sequence_conflict'
            ? decision.outcome
            : 'history_unavailable',
          decision.ordinal,
        );
      });
    }
    if (
      capabilities?.locationReady !== true ||
      !isRecord(policy) ||
      policy.status !== 'enabled' ||
      typeof revision !== 'number' ||
      !Number.isSafeInteger(revision)
    )
      return contextOnly('context_only');

    try {
      return await transact(async (tx) => {
        checkOpen();
        const decision = await begin(tx, 'claim');
        const fresh = decision.outcome === 'claimed';
        if (
          !fresh &&
          decision.outcome !== 'page' &&
          decision.outcome !== 'empty'
        )
          return contextOnly(decision.outcome, decision.ordinal);
        const filters = { ...intent.input.filters };
        const age = Array.isArray(policy.filters)
          ? policy.filters.find(
              (item: unknown) => isRecord(item) && item.filterId === 'age',
            )
          : undefined;
        if (
          filters.age === undefined &&
          isRecord(age) &&
          age.enabled === true &&
          Array.isArray(age.allowedTiers) &&
          age.allowedTiers.includes(capabilities.tier)
        ) {
          await budget('onboarding', async () => {
            checkOpen();
            const saved = await new OnboardingDrafts(
              () => tx,
              this.catalog,
            ).datingPreferences(owner);
            const prefs = saved.preferences;
            if (isRecord(prefs) && Array.isArray(prefs.ageRange)) {
              const [lo, hi] = prefs.ageRange;
              if (
                Number.isInteger(lo) &&
                Number.isInteger(hi) &&
                lo >= 18 &&
                lo <= 120 &&
                hi >= lo
              )
                filters.age = [lo, Math.min(hi, 120)];
            }
          });
        }
        let page: ReceiptPage | undefined;
        await budget('discovery', async () => {
          checkOpen();
          const rows = fresh
            ? await tx.$queryRaw<{ result: ReceiptPage }[]>`
            SELECT ibeseech.query_discovery_startup_page(${args[0]}::uuid,${args[1]}::uuid,${args[2]},${args[3]},${args[4]}::int,${args[5]}::uuid,${args[6]}::bytea,${JSON.stringify(filters)}::jsonb,${intent.input.selectedSlot}::int,${revision}::int) AS result
          `
            : await tx.$queryRaw<{ result: ReceiptPage }[]>`
            SELECT ibeseech.recover_discovery_startup(${args[0]}::uuid,${args[1]}::uuid,${args[2]},${args[3]},${args[4]}::int,${args[5]}::uuid,${args[6]}::bytea,${JSON.stringify(filters)}::jsonb,${intent.input.selectedSlot}::int,${revision}::int) AS result
          `;
          page = rows[0]?.result;
        });
        checkOpen();
        if (page?.outcome === 'denied')
          throw new ApplicationError('AUTHENTICATION_REQUIRED');
        if (!fresh && page?.outcome === 'history_unavailable')
          return contextOnly('history_unavailable', decision.ordinal);
        const expiry = Date.parse(page?.snapshotExpiresAt ?? '');
        const projected = this.discovery.presentPage(
          owner,
          { ...intent.input, filters },
          page,
          expiry,
        );
        if (!Number.isFinite(expiry) || expiry <= Date.now())
          throw new ApplicationError('CONFLICT');
        const source = page?.grant;
        if (source) await budget('discovery', async () => checkOpen());
        const remaining = source
          ? Math.floor((Date.parse(source.expiresAt) - Date.now()) / 1000)
          : 0;
        const grant =
          source && remaining > 0
            ? {
                mediaId: source.id,
                url: '/auth/discovery/content/' + source.leaseId,
                expiresInSeconds: remaining,
              }
            : null;
        const disposition = projected.items.length ? 'page' : 'empty';
        if (fresh && page?.receiptOutcome !== disposition)
          throw new ApplicationError('CONFLICT');
        const result = bounded({
          ...envelope(disposition, intent.ordinal),
          page: projected,
          filters,
          selectedSlot: intent.input.selectedSlot,
          traversalExpiresInMs: Math.max(0, expiry - Date.now()),
          grant,
        });
        checkOpen();
        return result;
      });
    } catch (error) {
      if (!(error instanceof Oversize)) throw error;
      // Rollback is complete. Reconcile under the same account lock before
      // certifying that an ordinary first page could safely run.
      return transact(async (tx) => {
        checkOpen();
        const decision = await begin(tx, 'fallback');
        if (decision.outcome === 'claimed') {
          await finish(tx, 'fallback_allowed');
          return contextOnly('fallback_allowed', intent.ordinal);
        }
        checkOpen();
        const outcome =
          decision.outcome === 'fallback_allowed'
            ? decision.outcome
            : 'history_unavailable';
        return contextOnly(outcome, decision.ordinal);
      });
    }
  }
}
