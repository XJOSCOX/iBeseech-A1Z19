import { Buffer } from 'node:buffer';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import type { DatabaseConnection } from '@ibeseech/database';
import { ApplicationError } from '../common/errors/application-error.js';
import { isRecord, uuidPattern } from '../auth/provider-contract.js';

type Client = DatabaseConnection['client'];
export interface Owner {
  accountId: string;
  id: string;
  accessDigest: string;
  environment: string;
}
export interface QueryInput {
  filters: Record<string, unknown>;
  pageSize: number;
  selectedSlot: number | null;
  detailId: string | null;
  cursor: string | null;
  live?: boolean;
  omit?: string[];
}
interface Cursor {
  owner: string;
  session: string;
  environment: string;
  revision: number;
  filterHash: string;
  selectedSlot: number | null;
  detailId: string | null;
  pageSize: number;
  snapshotId: string;
  key: number;
  expiresAt: number;
}
export interface QueryResult {
  outcome: string;
  revision?: number;
  items?: unknown[];
  hasMore?: boolean;
  snapshotId?: string | null;
  nextKey?: number | null;
  retryAfterSeconds?: number;
}

const invalid = () =>
  new ApplicationError('VALIDATION_FAILED', { validationSection: 'body' });
const exactKeys = (
  record: Record<string, unknown>,
  allowed: readonly string[],
) => Object.keys(record).every((key) => allowed.includes(key));

export function parseDiscoveryQuery(body: unknown): QueryInput {
  if (
    !isRecord(body) ||
    !exactKeys(body, [
      'filters',
      'pageSize',
      'selectedSlot',
      'detailId',
      'cursor',
      'live',
      'omit',
    ]) ||
    (body.live !== undefined && typeof body.live !== 'boolean') ||
    !isRecord(body.filters) ||
    JSON.stringify(body.filters).length > 4096
  )
    throw invalid();
  const pageSize = body.pageSize ?? 10;
  const selectedSlot = body.selectedSlot ?? null;
  const detailId = body.detailId ?? null;
  const cursor = body.cursor ?? null;
  const omit = body.omit;
  if (
    (omit !== undefined &&
      (body.live !== true ||
        detailId !== null ||
        !Array.isArray(omit) ||
        omit.length > 64 ||
        !omit.every((id) => typeof id === 'string' && uuidPattern.test(id)))) ||
    !Number.isInteger(pageSize) ||
    Number(pageSize) < 1 ||
    Number(pageSize) > 20 ||
    (selectedSlot !== null &&
      (!Number.isInteger(selectedSlot) ||
        Number(selectedSlot) < 1 ||
        Number(selectedSlot) > 10)) ||
    (detailId !== null &&
      (typeof detailId !== 'string' || !uuidPattern.test(detailId))) ||
    (cursor !== null &&
      (typeof cursor !== 'string' || !/^[A-Za-z0-9_-]{80,1400}$/.test(cursor)))
  )
    throw invalid();
  return {
    filters: body.filters,
    pageSize: Number(pageSize),
    selectedSlot: selectedSlot as number | null,
    detailId: detailId as string | null,
    cursor: cursor as string | null,
    ...(body.live === true ? { live: true } : {}),
    ...(Array.isArray(omit) && omit.length
      ? { omit: [...new Set(omit as string[])].sort() }
      : {}),
  };
}

export function parseSelectedLocations(body: unknown) {
  if (
    !isRecord(body) ||
    !exactKeys(body, ['operationId', 'cityIds']) ||
    typeof body.operationId !== 'string' ||
    !uuidPattern.test(body.operationId) ||
    !Array.isArray(body.cityIds) ||
    body.cityIds.length > 10 ||
    !body.cityIds.every(
      (id) => Number.isInteger(id) && id > 0 && id <= 999_999_999,
    )
  )
    throw invalid();
  return { operationId: body.operationId, cityIds: body.cityIds as number[] };
}

export function parseDiscoveryCitySearch(body: unknown) {
  if (
    !isRecord(body) ||
    !exactKeys(body, ['query']) ||
    typeof body.query !== 'string' ||
    body.query.trim().length < 2 ||
    body.query.trim().length > 80 ||
    /[%_\\\p{Cc}]/u.test(body.query)
  )
    throw invalid();
  return body.query.trim();
}

export function parseDiscoverySavedFilter(body: unknown) {
  if (
    !isRecord(body) ||
    !['list', 'save', 'delete'].includes(String(body.action))
  )
    throw invalid();
  if (body.action === 'list') {
    if (!exactKeys(body, ['action'])) throw invalid();
    return { action: 'list', input: {} };
  }
  if (typeof body.id !== 'string' || !uuidPattern.test(body.id))
    throw invalid();
  if (body.action === 'delete') {
    if (!exactKeys(body, ['action', 'id'])) throw invalid();
    return { action: 'delete', input: { id: body.id } };
  }
  if (
    !exactKeys(body, ['action', 'id', 'label', 'filters']) ||
    typeof body.label !== 'string' ||
    body.label.trim().length < 1 ||
    body.label.trim().length > 40 ||
    /\p{Cc}/u.test(body.label) ||
    !isRecord(body.filters) ||
    JSON.stringify(body.filters).length > 4096
  )
    throw invalid();
  return {
    action: 'save',
    input: { id: body.id, label: body.label.trim(), filters: body.filters },
  };
}

export function parseDiscoveryMedia(body: unknown) {
  if (
    !isRecord(body) ||
    !exactKeys(body, ['memberId', 'mediaId', 'selectedSlot']) ||
    typeof body.memberId !== 'string' ||
    !uuidPattern.test(body.memberId) ||
    typeof body.mediaId !== 'string' ||
    !uuidPattern.test(body.mediaId) ||
    (body.selectedSlot !== undefined &&
      body.selectedSlot !== null &&
      (!Number.isInteger(body.selectedSlot) ||
        Number(body.selectedSlot) < 1 ||
        Number(body.selectedSlot) > 10))
  )
    throw invalid();
  return {
    memberId: body.memberId,
    mediaId: body.mediaId,
    selectedSlot: (body.selectedSlot ?? null) as number | null,
  };
}

function canonicalFilters(filters: Record<string, unknown>) {
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(filters).sort(([a], [b]) => a.localeCompare(b)),
    ),
  );
}

export class DiscoveryService {
  private readonly sealKey: Buffer;
  private readonly macKey: Buffer;
  constructor(
    private readonly client: () => Client,
    sessionDigestKey: Buffer,
  ) {
    this.sealKey = createHmac('sha256', sessionDigestKey)
      .update('ibeseech/discovery/cursor/seal/v1')
      .digest();
    this.macKey = createHmac('sha256', sessionDigestKey)
      .update('ibeseech/discovery/cursor/mac/v1')
      .digest();
  }

  private seal(payload: Cursor): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.sealKey, iv);
    const ciphertext = Buffer.concat([
      cipher.update(JSON.stringify(payload)),
      cipher.final(),
    ]);
    const body = Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
    const mac = createHmac('sha256', this.macKey).update(body).digest();
    return Buffer.concat([body, mac]).toString('base64url');
  }

  private open(token: string): Cursor {
    try {
      const bytes = Buffer.from(token, 'base64url');
      if (bytes.length < 64 || bytes.length > 1050) throw invalid();
      const body = bytes.subarray(0, -32);
      const mac = bytes.subarray(-32);
      const expected = createHmac('sha256', this.macKey).update(body).digest();
      if (!timingSafeEqual(expected, mac)) throw invalid();
      const decipher = createDecipheriv(
        'aes-256-gcm',
        this.sealKey,
        body.subarray(0, 12),
      );
      decipher.setAuthTag(body.subarray(12, 28));
      const value: unknown = JSON.parse(
        Buffer.concat([
          decipher.update(body.subarray(28)),
          decipher.final(),
        ]).toString('utf8'),
      );
      if (
        !isRecord(value) ||
        typeof value.owner !== 'string' ||
        typeof value.session !== 'string' ||
        typeof value.environment !== 'string' ||
        typeof value.revision !== 'number' ||
        typeof value.filterHash !== 'string' ||
        typeof value.pageSize !== 'number' ||
        typeof value.snapshotId !== 'string' ||
        !uuidPattern.test(value.snapshotId) ||
        typeof value.key !== 'number' ||
        !Number.isSafeInteger(value.key) ||
        value.key < 1 ||
        typeof value.expiresAt !== 'number'
      )
        throw invalid();
      return value as unknown as Cursor;
    } catch {
      throw invalid();
    }
  }

  async updatePresence(owner: Owner, foreground: boolean) {
    const [row] = await this.client().$queryRaw<
      { result: { outcome: string; heartbeatSeconds: number } }[]
    >`
      SELECT ibeseech.member_presence_update(${owner.accountId}::uuid,${owner.id}::uuid,
        ${owner.accessDigest}::text,${owner.environment}::text,${foreground}::boolean) AS result`;
    if (row?.result.outcome !== 'ok')
      throw new ApplicationError('AUTHENTICATION_REQUIRED');
    return { heartbeatSeconds: row.result.heartbeatSeconds };
  }

  async capabilities(owner: Owner) {
    const [row] = await this.client().$queryRaw<
      { result: Record<string, unknown> }[]
    >`
      SELECT ibeseech.discovery_capabilities(${owner.accountId}::uuid,${owner.id}::uuid,
        ${owner.accessDigest}::text,${owner.environment}::text) AS result`;
    if (row?.result.outcome !== 'ok')
      throw new ApplicationError('AUTHENTICATION_REQUIRED');
    const response = { ...row.result };
    delete response.outcome;
    return {
      ...response,
      discoveryPreferencesWritable:
        typeof response.resultsIdentityOnly === 'boolean',
    };
  }

  async setLocations(
    owner: Owner,
    change: ReturnType<typeof parseSelectedLocations>,
  ) {
    const [row] = await this.client().$queryRaw<
      { result: { outcome: string } }[]
    >`
      SELECT ibeseech.discovery_location_set(${owner.accountId}::uuid,${owner.id}::uuid,
        ${owner.accessDigest}::text,${owner.environment}::text,
        ${change.operationId}::uuid,${JSON.stringify(change.cityIds)}::jsonb) AS result`;
    if (row?.result.outcome === 'rate_limited')
      throw new ApplicationError('RATE_LIMIT_EXCEEDED');
    if (row?.result.outcome === 'invalid') throw invalid();
    if (row?.result.outcome === 'conflict')
      throw new ApplicationError('CONFLICT');
    if (row?.result.outcome !== 'ok')
      throw new ApplicationError('FORBIDDEN_OPERATION');
    return this.capabilities(owner);
  }

  async searchCities(owner: Owner, query: string) {
    const [row] = await this.client().$queryRaw<
      {
        result: {
          outcome: string;
          cities?: { cityId: number; label: string }[];
        };
      }[]
    >`
      SELECT ibeseech.discovery_city_search(${owner.accountId}::uuid,${owner.id}::uuid,
        ${owner.accessDigest}::text,${owner.environment}::text,${query}::text) AS result`;
    if (row?.result.outcome === 'invalid') throw invalid();
    if (row?.result.outcome !== 'ok')
      throw new ApplicationError('FORBIDDEN_OPERATION');
    return { cities: row.result.cities ?? [] };
  }

  async savedFilters(
    owner: Owner,
    command: ReturnType<typeof parseDiscoverySavedFilter>,
  ) {
    const [row] = await this.client().$queryRaw<
      { result: { outcome: string; filters?: unknown[]; id?: string } }[]
    >`
      SELECT ibeseech.discovery_saved_filter_command(${owner.accountId}::uuid,
        ${owner.id}::uuid,${owner.accessDigest}::text,${owner.environment}::text,
        ${command.action}::text,${JSON.stringify(command.input)}::jsonb) AS result`;
    if (row?.result.outcome === 'invalid') throw invalid();
    if (row?.result.outcome === 'limit')
      throw new ApplicationError('RATE_LIMIT_EXCEEDED');
    if (row?.result.outcome === 'conflict')
      throw new ApplicationError('CONFLICT');
    if (row?.result.outcome !== 'ok')
      throw new ApplicationError('FORBIDDEN_OPERATION');
    return { filters: row.result.filters ?? [], id: row.result.id ?? null };
  }

  async query(owner: Owner, input: QueryInput) {
    const hash = createHash('sha256').update(canonicalFilters(input.filters));
    if (input.omit?.length) hash.update(JSON.stringify(input.omit));
    const filterHash = hash.digest('hex');
    const cursor = input.cursor ? this.open(input.cursor) : null;
    if (
      cursor &&
      (cursor.owner !== owner.accountId ||
        cursor.session !== owner.id ||
        cursor.environment !== owner.environment ||
        cursor.filterHash !== filterHash ||
        cursor.selectedSlot !== input.selectedSlot ||
        cursor.detailId !== input.detailId ||
        cursor.pageSize !== input.pageSize ||
        cursor.expiresAt <= Date.now())
    )
      throw invalid();
    const [row] = input.live
      ? await this.client().$queryRaw<{ result: QueryResult }[]>`
      SELECT ibeseech.discovery_query_live(${owner.accountId}::uuid,${owner.id}::uuid,
        ${owner.accessDigest}::text,${owner.environment}::text,
        ${canonicalFilters(input.filters)}::jsonb,${input.selectedSlot}::integer,
        ${input.detailId}::uuid,${input.pageSize}::integer,${cursor?.snapshotId ?? null}::uuid,
        ${cursor?.key ?? null}::bigint,
        ${cursor?.revision ?? null}::integer,${JSON.stringify(input.omit ?? [])}::jsonb) AS result`
      : await this.client().$queryRaw<{ result: QueryResult }[]>`
      SELECT ibeseech.discovery_query(${owner.accountId}::uuid,${owner.id}::uuid,
        ${owner.accessDigest}::text,${owner.environment}::text,
        ${canonicalFilters(input.filters)}::jsonb,${input.selectedSlot}::integer,
        ${input.detailId}::uuid,${input.pageSize}::integer,${cursor?.snapshotId ?? null}::uuid,
        ${cursor?.key ?? null}::bigint,
        ${cursor?.revision ?? null}::integer) AS result`;
    return this.presentPage(owner, input, row?.result, cursor?.expiresAt);
  }

  presentPage(
    owner: Owner,
    input: QueryInput,
    result: QueryResult | undefined,
    expiresAt?: number,
  ) {
    const hash = createHash('sha256').update(canonicalFilters(input.filters));
    if (input.omit?.length) hash.update(JSON.stringify(input.omit));
    const filterHash = hash.digest('hex');
    if (input.live && result?.outcome === 'retryable')
      throw new ApplicationError('SERVICE_UNAVAILABLE');
    if (result?.outcome === 'invalid') throw invalid();
    if (result?.outcome === 'conflict') throw new ApplicationError('CONFLICT');
    if (result?.outcome === 'rate_limited') {
      const retry = result.retryAfterSeconds;
      throw new ApplicationError(
        'RATE_LIMIT_EXCEEDED',
        input.live &&
          typeof retry === 'number' &&
          Number.isInteger(retry) &&
          retry > 0 &&
          retry <= 3600
          ? { retryAfterSeconds: retry }
          : undefined,
      );
    }
    if (
      result?.outcome !== 'ok' ||
      typeof result.revision !== 'number' ||
      !Number.isInteger(result.revision) ||
      !Array.isArray(result.items)
    )
      throw new ApplicationError('CONFLICT');
    const nextCursor =
      result.hasMore &&
      typeof result.snapshotId === 'string' &&
      typeof result.nextKey === 'number'
        ? this.seal({
            owner: owner.accountId,
            session: owner.id,
            environment: owner.environment,
            revision: result.revision,
            filterHash,
            selectedSlot: input.selectedSlot,
            detailId: input.detailId,
            pageSize: input.pageSize,
            snapshotId: result.snapshotId,
            key: result.nextKey,
            expiresAt: expiresAt ?? Date.now() + 5 * 60_000,
          })
        : null;
    return { revision: result.revision, items: result.items, nextCursor };
  }
}
