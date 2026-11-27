export const IMPORTS_STORE = Symbol('IMPORTS_STORE');

export type ImportsJobRecord = {
  id: string;
  jobType: string;
  status: string;
  progress: number;
  totalRows: number;
  committed: number;
  failed: number;
  createdAt: Date;
  completedAt: Date | null;
};

/** Persistence port — TypeORM today, any store later. No query-engine types here. */
export interface ImportsStore {
  listJobs(
    organizationId: string,
    jobType: string | undefined,
    page: number,
    limit: number,
  ): Promise<{ rows: ImportsJobRecord[]; total: number }>;
}
