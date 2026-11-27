export const OUTBOX_STORE = Symbol('OUTBOX_STORE');

export type OutboxEventRecord = {
  id: string;
  organizationId: string | null;
  name: string;
  payload: Record<string, unknown>;
  status: 'PENDING' | 'PUBLISHING' | 'PUBLISHED' | 'FAILED';
  streamId: string | null;
  attempts: number;
  lockedAt: Date | null;
  publishedAt: Date | null;
  createdAt: Date;
};

/** Persistence port — TypeORM today, any store later. No query-engine types here. */
export interface OutboxStore {
  insertEvent(input: {
    organizationId: string | null;
    name: string;
    payload: Record<string, unknown>;
  }): Promise<OutboxEventRecord>;
  reclaimStale(cutoff: Date): Promise<void>;
  findPending(limit: number): Promise<OutboxEventRecord[]>;
  claimEvent(id: string, attempts: number): Promise<boolean>;
  markPublished(id: string, input: { publishedAt: Date; streamId?: string }): Promise<void>;
  markPending(id: string): Promise<void>;
  countByStatus(): Promise<{ pending: number; publishing: number; published: number }>;
}
