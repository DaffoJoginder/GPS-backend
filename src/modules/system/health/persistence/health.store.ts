export const HEALTH_STORE = Symbol('HEALTH_STORE');

/** Persistence port — TypeORM today, any store later. No query-engine types here. */
export interface HealthStore {
  pingDatabase(): Promise<void>;
}
