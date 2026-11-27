import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { FileEntity } from '../../../../database/entities/file.entity.js';
import type { FilesCreateInput, FilesRecord, FilesStore } from './files.store.js';

@Injectable()
export class TypeOrmFilesStore implements FilesStore {
  constructor(@InjectRepository(FileEntity) private readonly files: Repository<FileEntity>) {}

  async createPendingFile(input: FilesCreateInput): Promise<FilesRecord> {
    const row = await this.files.save(
      this.files.create({
        organizationId: input.organizationId,
        purpose: input.purpose,
        originalName: input.originalName,
        mime: input.mime,
        sizeBytes: input.sizeBytes,
        storageKey: input.storageKey,
        status: 'PENDING',
        createdByUserId: input.createdByUserId,
      }),
    );
    return this.toRecord(row);
  }

  async findFileById(id: string): Promise<FilesRecord | null> {
    const row = await this.files.findOneBy({ id });
    return row ? this.toRecord(row) : null;
  }

  async findFileInOrg(id: string, organizationId: string): Promise<FilesRecord | null> {
    const row = await this.files.findOneBy({ id, organizationId });
    return row ? this.toRecord(row) : null;
  }

  async saveUploadedFile(id: string, patch: { sizeBytes: number; mime: string }): Promise<FilesRecord | null> {
    const row = await this.files.findOneBy({ id });
    if (!row) return null;
    row.sizeBytes = patch.sizeBytes;
    row.mime = patch.mime;
    await this.files.save(row);
    return this.toRecord(row);
  }

  async confirmFile(id: string, confirmedAt: Date): Promise<FilesRecord | null> {
    const row = await this.files.findOneBy({ id });
    if (!row) return null;
    row.status = 'READY';
    row.confirmedAt = confirmedAt;
    await this.files.save(row);
    return this.toRecord(row);
  }

  async listFiles(
    organizationId: string,
    purpose: string | undefined,
    page: number,
    limit: number,
  ): Promise<{ rows: FilesRecord[]; total: number }> {
    const [rows, total] = await this.files.findAndCount({
      where: { organizationId, ...(purpose ? { purpose } : {}) },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { rows: rows.map((row) => this.toRecord(row)), total };
  }

  private toRecord(row: FileEntity): FilesRecord {
    return {
      id: row.id,
      organizationId: row.organizationId,
      purpose: row.purpose,
      originalName: row.originalName,
      mime: row.mime,
      sizeBytes: row.sizeBytes,
      storageKey: row.storageKey,
      status: row.status,
      createdByUserId: row.createdByUserId,
      createdAt: row.createdAt,
      confirmedAt: row.confirmedAt,
    };
  }
}
