export const FILES_STORE = Symbol('FILES_STORE');

export type FilesRecord = {
  id: string;
  organizationId: string | null;
  purpose: string;
  originalName: string;
  mime: string;
  sizeBytes: number;
  storageKey: string;
  status: 'PENDING' | 'READY' | 'REJECTED';
  createdByUserId: string | null;
  createdAt: Date;
  confirmedAt: Date | null;
};

export type FilesCreateInput = {
  organizationId: string;
  purpose: string;
  originalName: string;
  mime: string;
  sizeBytes: number;
  storageKey: string;
  createdByUserId: string;
};

/** Persistence port — TypeORM today, any store later. No query-engine types here. */
export interface FilesStore {
  createPendingFile(input: FilesCreateInput): Promise<FilesRecord>;
  findFileById(id: string): Promise<FilesRecord | null>;
  findFileInOrg(id: string, organizationId: string): Promise<FilesRecord | null>;
  saveUploadedFile(id: string, patch: { sizeBytes: number; mime: string }): Promise<FilesRecord | null>;
  confirmFile(id: string, confirmedAt: Date): Promise<FilesRecord | null>;
  listFiles(
    organizationId: string,
    purpose: string | undefined,
    page: number,
    limit: number,
  ): Promise<{ rows: FilesRecord[]; total: number }>;
}
