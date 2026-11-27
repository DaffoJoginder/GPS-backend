export const JOBS_STORE = Symbol('JOBS_STORE');

/** Persistence port — TypeORM today, any store later. No query-engine types here. */
export interface JobsStore {
  createPositionsPartition(name: string, from: string, to: string): Promise<void>;
  dropPositionsPartition(name: string): Promise<void>;
}
