import { httpResourceDefaults } from '@ibeseech/configuration/server';
import type { BackendLogger } from '../common/logging/backend-logger.js';
import { drainMaintenance } from '../common/maintenance-drain.js';
import { createWriteStream } from 'node:fs';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { finished, pipeline } from 'node:stream/promises';
import {
  measurePerformance,
  type DatabaseConnection,
} from '@ibeseech/database';
import { onboardingError } from '../auth/onboarding-drafts.js';
import { isRecord, uuidPattern } from '../auth/provider-contract.js';
import { ApplicationError } from '../common/errors/application-error.js';
import {
  InvalidMedia,
  type MediaKind,
  type MediaPolicy,
  processMedia,
} from './media-processor.js';
import type { MediaStorage } from './s3-media-storage.js';

type Client = DatabaseConnection['client'];
interface Owner {
  accountId: string;
  id: string;
  accessDigest: string;
  environment: string;
}
type PublicAction =
  'init' | 'grant' | 'finalize' | 'preview' | 'delete' | 'reorder';
type DbAction =
  | 'list'
  | Exclude<PublicAction, 'finalize'>
  | 'claim'
  | 'complete'
  | 'release'
  | 'reject';
interface StoredMedia {
  id: string;
  kind: MediaKind;
  member_storage: boolean;
}
interface CleanupMedia extends StoredMedia {
  account_id: string;
}
interface PrivateAsset extends StoredMedia {
  state: 'pending' | 'processing' | 'review' | 'rejected' | 'deleted';
  original_mime: string;
  declared_bytes: number;
  expires_at: string;
  attempt_id: string | null;
}
interface MediaSnapshot {
  items: unknown[];
  photoCount: number;
  mediaComplete: boolean;
  discoveryEligible: false;
  policy: MediaPolicy;
  eligibility: Record<string, unknown>;
}
interface MediaResult extends MediaSnapshot {
  reservationPolicy?: MediaPolicy;
  outcome: string;
  selected: PrivateAsset | null;
}

export const PROFILE_MEDIA = Symbol('PROFILE_MEDIA');
function mediaPath(accountId: string, asset: StoredMedia, attemptId?: string) {
  const folder = attemptId ? 'review' : 'quarantine';
  const id = attemptId ?? asset.id;
  if (!asset.member_storage) return `${folder}/${id}`;
  const kindFolder = asset.kind === 'photo' ? 'Photos' : 'videos';
  const extension = attemptId ? (asset.kind === 'photo' ? '.jpg' : '.mp4') : '';
  return `users/${accountId}/${kindFolder}/${folder}/${id}${extension}`;
}
const derivativeMime = (kind: MediaKind) =>
  kind === 'photo' ? 'image/jpeg' : 'video/mp4';
const isId = (value: unknown): value is string =>
  typeof value === 'string' && uuidPattern.test(value);
const invalid = () =>
  new ApplicationError('VALIDATION_FAILED', { validationSection: 'body' });

export function parseMediaCommand(body: unknown) {
  if (!isRecord(body)) throw invalid();
  const { action, id, kind, mime, bytes, replaceId, order, expectedOrder } =
    body;
  if (action === 'init') {
    if (
      !isId(id) ||
      (kind !== 'photo' && kind !== 'video') ||
      typeof mime !== 'string' ||
      !/^[a-z]+\/[a-z0-9]+$/.test(mime) ||
      typeof bytes !== 'number' ||
      !Number.isSafeInteger(bytes) ||
      bytes < 1 ||
      (replaceId !== undefined && !isId(replaceId)) ||
      !Object.keys(body).every((key) =>
        ['action', 'id', 'kind', 'mime', 'bytes', 'replaceId'].includes(key),
      )
    )
      throw invalid();
    return {
      action,
      id,
      parameters: { kind, mime, bytes, replaceId },
    } as const;
  }
  if (action === 'reorder') {
    if (
      Object.keys(body).length !== 3 ||
      !Array.isArray(order) ||
      !Array.isArray(expectedOrder) ||
      order.length > 10 ||
      expectedOrder.length > 10 ||
      !order.every(isId) ||
      !expectedOrder.every(isId)
    )
      throw invalid();
    return { action, id: null, parameters: { order, expectedOrder } } as const;
  }
  if (
    (action === 'grant' ||
      action === 'finalize' ||
      action === 'preview' ||
      action === 'delete') &&
    isId(id) &&
    Object.keys(body).length === 2
  )
    return { action, id, parameters: {} } as const;
  throw invalid();
}

export class ProfileMedia {
  private processing?: Promise<void>;
  private cleaning?: Promise<void>;
  private draining?: Promise<void>;
  private disposal?: Promise<void>;
  private drainTimedOut = false;
  private cleanupFailed = false;
  private readonly stopping = new AbortController();
  private readonly cleaner: ReturnType<typeof setInterval>;

  constructor(
    private readonly database: () => Client,
    private readonly storage: MediaStorage,
    private readonly locationCatalog?: string,
    private readonly logger?: BackendLogger,
    private readonly drainMs = httpResourceDefaults.HTTP_HANDLER_TIMEOUT_MS,
  ) {
    this.cleaner = setInterval(() => {
      if (this.cleaning || this.stopping.signal.aborted) return;
      this.cleaning = this.cleanup(this.stopping.signal).finally(() => {
        this.cleaning = undefined;
      });
    }, 60_000);
    this.cleaner.unref();
  }

  beforeApplicationShutdown(): Promise<void> {
    return (this.draining ??= this.drain());
  }

  onApplicationShutdown(): Promise<void> {
    return (this.disposal ??= this.dispose());
  }

  private async dispose() {
    await this.beforeApplicationShutdown();
    this.storage.close?.();
  }

  async waitForPendingMaintenance(): Promise<void> {
    await Promise.allSettled([this.cleaning, this.processing]);
  }

  private async drain() {
    clearInterval(this.cleaner);
    this.stopping.abort();
    if (
      !(await drainMaintenance([this.cleaning, this.processing], this.drainMs))
    ) {
      // A driver operation may already be in flight. Never start another one
      // after the application's dependency disposal phase can begin.
      this.drainTimedOut = true;
      this.logger?.lifecycle('media.maintenance.drain_timed_out');
    }
  }

  async discoveryRead(
    owner: Owner,
    memberId: string,
    mediaId: string,
    selectedSlot: number | null,
  ) {
    const [row] = await measurePerformance(
      'media_authorize',
      () => this.database().$queryRaw<
        {
          result: {
            outcome: string;
            id?: string;
            leaseId?: string;
            expiresInSeconds?: number;
          };
        }[]
      >`
      SELECT ibeseech.discovery_media_issue(${owner.accountId}::uuid,${owner.id}::uuid,
        ${owner.accessDigest}::text,${owner.environment}::text,${memberId}::uuid,
        ${mediaId}::uuid,${selectedSlot}::integer) AS result`,
    );
    const grant = row?.result;
    if (
      grant?.outcome !== 'ok' ||
      !grant.id ||
      !grant.leaseId ||
      !grant.expiresInSeconds
    )
      throw new ApplicationError('RESOURCE_NOT_FOUND');
    return {
      id: grant.id,
      url: `/auth/discovery/content/${grant.leaseId}`,
      expiresInSeconds: grant.expiresInSeconds,
    };
  }

  async discoveryDownload(
    owner: Owner,
    leaseId: string,
    range: string | undefined,
    signal: AbortSignal,
  ) {
    if (!isId(leaseId)) throw new ApplicationError('RESOURCE_NOT_FOUND');
    if (
      range !== undefined &&
      !/^bytes=(?:[0-9]{1,12}-[0-9]{0,12}|-[0-9]{1,12})$/.test(range)
    )
      throw new ApplicationError('INVALID_REQUEST');
    const [row] = await measurePerformance(
      'media_redeem',
      () => this.database().$queryRaw<
        {
          result: {
            outcome: string;
            id?: string;
            accountId?: string;
            kind?: MediaKind;
            attemptId?: string;
            memberStorage?: boolean;
          };
        }[]
      >`
      SELECT ibeseech.discovery_media_redeem(${owner.accountId}::uuid,${owner.id}::uuid,
        ${owner.accessDigest}::text,${owner.environment}::text,${leaseId}::uuid) AS result`,
    );
    const asset = row?.result;
    if (
      asset?.outcome !== 'ok' ||
      !asset.id ||
      !asset.accountId ||
      !asset.attemptId ||
      (asset.kind !== 'photo' && asset.kind !== 'video') ||
      typeof asset.memberStorage !== 'boolean'
    )
      throw new ApplicationError('RESOURCE_NOT_FOUND');
    signal.throwIfAborted();
    const path = mediaPath(
      asset.accountId,
      { id: asset.id, kind: asset.kind, member_storage: asset.memberStorage },
      asset.attemptId,
    );
    const body = await measurePerformance('storage_headers', () =>
      this.storage.readDerivative(path, range, signal),
    );
    if (!body) throw new ApplicationError('RESOURCE_NOT_FOUND');
    return { ...body, mime: derivativeMime(asset.kind) };
  }

  private async command(
    owner: Owner,
    action: DbAction,
    id: string | null,
    parameters: object = {},
  ) {
    const [row] = await this.database().$queryRaw<{ result: MediaResult }[]>`
      SELECT ibeseech.profile_media_member_command(${owner.accountId}::uuid,${owner.id}::uuid,${owner.accessDigest}::text,
        ${owner.environment}::text,${action}::text,${id}::uuid,${JSON.stringify(parameters)}::jsonb,${this.locationCatalog ?? null}::text,true) AS result
    `;
    if (row?.result.outcome !== 'ok') onboardingError(row?.result.outcome);
    return row.result;
  }

  async access(owner: Owner, request?: ReturnType<typeof parseMediaCommand>) {
    if (!request) return this.view(await this.command(owner, 'list', null));
    const { action, id, parameters } = request;
    if (action === 'finalize') return this.finalize(owner, id);
    const result = await this.command(
      owner,
      action as Exclude<PublicAction, 'finalize'>,
      id,
      parameters,
    );
    const asset = result.selected;
    if (
      (action === 'init' || action === 'grant') &&
      asset?.state === 'pending'
    ) {
      const seconds = Math.floor(
        (Date.parse(asset.expires_at) - Date.now()) / 1000,
      );
      if (seconds < 1) throw new ApplicationError('CONFLICT');
      const grant = await this.storage.uploadGrant(
        mediaPath(owner.accountId, asset),
        asset.original_mime,
        asset.declared_bytes,
        seconds,
      );
      return { ...this.view(result), upload: { ...grant, id: asset.id } };
    }
    if (action === 'preview' && asset?.attempt_id) {
      const url = await this.storage.readGrant(
        mediaPath(owner.accountId, asset, asset.attempt_id),
        derivativeMime(asset.kind),
        60,
      );
      return { ...this.view(result), preview: { id: asset.id, url } };
    }
    return this.view(result);
  }

  private view(result: MediaResult): MediaSnapshot {
    return {
      items: result.items,
      policy: result.policy,
      photoCount: result.photoCount,
      mediaComplete: result.mediaComplete,
      eligibility: result.eligibility,
      discoveryEligible: false,
    };
  }

  private async finalize(owner: Owner, id: string) {
    if (this.stopping.signal.aborted)
      throw new ApplicationError('SERVICE_UNAVAILABLE');
    if (this.processing)
      throw new ApplicationError('RATE_LIMIT_EXCEEDED', {
        retryAfterSeconds: 3,
      });
    // Reserve the local worker before the first await. The database lease fences other instances.
    let release!: () => void;
    this.processing = new Promise<void>((resolve) => {
      release = resolve;
    });
    try {
      const result = await this.command(owner, 'claim', id);
      const asset = result.selected;
      if (asset?.state === 'processing' && asset.attempt_id) {
        void this.process(
          owner,
          asset,
          asset.attempt_id,
          result.reservationPolicy ?? result.policy,
        )
          .catch(() => this.logger?.lifecycle('media.processing.failed'))
          .finally(() => {
            this.processing = undefined;
            release();
          });
      } else {
        this.processing = undefined;
        release();
      }
      return this.view(result);
    } catch (error) {
      this.processing = undefined;
      release();
      throw error;
    }
  }

  private async process(
    owner: Owner,
    asset: PrivateAsset,
    attemptId: string,
    policy: MediaPolicy,
  ) {
    let folder: string | undefined;
    try {
      const signal = AbortSignal.any([
        AbortSignal.timeout(45_000),
        this.stopping.signal,
      ]);
      signal.throwIfAborted();
      folder = await mkdtemp(join(tmpdir(), 'ibeseech-media-'));
      signal.throwIfAborted();
      const source = await this.storage.fetchOriginal(
        mediaPath(owner.accountId, asset),
        asset.declared_bytes,
        signal,
      );
      if (signal.aborted) {
        if (source) {
          const settled = finished(source, { cleanup: true }).catch(
            () => undefined,
          );
          source.destroy();
          await settled;
        }
        signal.throwIfAborted();
      }
      if (!source) {
        await this.command(owner, 'release', asset.id, { attemptId });
        return;
      }
      const input = join(folder, 'source');
      const output = join(
        folder,
        asset.kind === 'photo' ? 'preview.jpg' : 'preview.mp4',
      );
      let received = 0;
      await pipeline(
        source,
        new Transform({
          transform(chunk: Buffer, _encoding, done) {
            received += chunk.length;
            if (received > asset.declared_bytes) done(new InvalidMedia());
            else done(null, chunk);
          },
        }),
        createWriteStream(input, { flags: 'wx', mode: 0o600 }),
        { signal },
      );
      if ((await stat(input)).size !== asset.declared_bytes)
        throw new InvalidMedia();
      signal.throwIfAborted();
      const metadata = await processMedia(
        input,
        output,
        asset.original_mime,
        asset.kind,
        policy,
        signal,
      );
      signal.throwIfAborted();
      await this.storage.writeDerivative(
        mediaPath(owner.accountId, asset, attemptId),
        output,
        derivativeMime(asset.kind),
        signal,
      );
      signal.throwIfAborted();
      await this.command(owner, 'complete', asset.id, {
        ...metadata,
        attemptId,
      });
    } catch (error) {
      if (!this.drainTimedOut) {
        await this.command(
          owner,
          error instanceof InvalidMedia && !this.stopping.signal.aborted
            ? 'reject'
            : 'release',
          asset.id,
          { attemptId },
        ).catch(() => this.logger?.lifecycle('media.processing.failed'));
      }
      // A timed-out or unacknowledged attempt remains fenced by its DB lease.
    } finally {
      if (folder)
        await rm(folder, { recursive: true, force: true }).catch(
          () => undefined,
        );
    }
  }

  private async cleanup(signal: AbortSignal) {
    let failed = false;
    try {
      const [row] = await this.database().$queryRaw<
        { result: { originals: CleanupMedia[]; derivatives: CleanupMedia[] } }[]
      >`
        SELECT ibeseech.profile_media_storage_cleanup(NULL,NULL,true) AS result
      `;
      for (const [original, assets] of [
        [true, row?.result.originals ?? []],
        [false, row?.result.derivatives ?? []],
      ] as const) {
        for (const asset of assets) {
          if (signal.aborted) return;
          try {
            // S3 DELETE is idempotent. A failed acknowledgement leaves this
            // exact key eligible for the next bounded batch.
            await this.storage.delete(
              mediaPath(
                asset.account_id,
                asset,
                original ? undefined : asset.id,
              ),
              signal,
            );
            if (signal.aborted) return;
            await this.database()
              .$queryRaw`SELECT ibeseech.profile_media_storage_cleanup(${original ? asset.id : null}::uuid,${original ? null : asset.id}::uuid,true)`;
          } catch {
            failed = true;
          }
        }
      }
    } catch {
      failed = true;
    }
    if (signal.aborted || failed === this.cleanupFailed) return;
    this.cleanupFailed = failed;
    this.logger?.lifecycle(
      failed ? 'media.cleanup.failed' : 'media.cleanup.recovered',
    );
  }
}
