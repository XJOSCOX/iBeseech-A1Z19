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

export interface SessionStore {
  /** Shared durable transactions. All conflicting operations must serialize
   * across API instances. Provider network operations never run in this block. */
  transaction<T>(work: (tx: SessionTransaction) => Promise<T>): Promise<T>;
}
