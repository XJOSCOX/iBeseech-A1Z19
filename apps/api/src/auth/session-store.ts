import type { ProviderIdentity } from './provider-contract.js';

export interface SessionRecord {
  readonly id: string;
  readonly accountId: string;
  readonly principal: ProviderIdentity;
  readonly createdAt: number;
  readonly lastActivityAt: number;
  readonly accessUntil: number;
  readonly accessDigest: string;
  readonly refreshDigest: string;
  readonly sealedProvider: string | null;
  readonly state: 'active' | 'revoked';
  readonly refreshReservation: {
    readonly id: string;
    readonly until: number;
  } | null;
}

export interface SessionTransaction {
  find(id: string): Promise<SessionRecord | undefined>;
  forAccount(accountId: string): Promise<readonly SessionRecord[]>;
  insert(record: SessionRecord): Promise<void>;
  update(record: SessionRecord): Promise<void>;
}

export interface SessionAccessObservation {
  readonly accountId: string;
  readonly accessDigest: string;
  readonly outcome: 'active' | 'needs_locked_expiry_check';
}

export interface SessionStore {
  observeAccess?(
    id: string,
    environment: ProviderIdentity['environment'],
    digests: string[],
  ): Promise<SessionAccessObservation | undefined>;
  /** Shared durable transactions. All conflicting operations must serialize
   * across API instances. Provider network operations never run in this block. */
  transaction<T>(work: (tx: SessionTransaction) => Promise<T>): Promise<T>;
}
