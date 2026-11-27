import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import { RbacErrorCodes, SystemErrorCodes } from '../../../../common/constants/error-codes.js';
import { paginate } from '../../../../common/dto/pagination.dto.js';
import { AppError } from '../../../../common/errors/app.error.js';
import { RedisService } from '../../../../common/redis/redis.service.js';
import type { AuthenticatedUser } from '../../../../common/types/authenticated-user.js';
import { FILE_STORAGE, type FileStorage } from '../../../../infra/storage/file-storage.port.js';
import type { ConfirmFileDto } from '../dto/confirm-file.dto.js';
import type { ListFilesDto } from '../dto/list-files.dto.js';
import type { RequestUploadUrlDto } from '../dto/request-upload-url.dto.js';
import { assertMimeAndSize, buildStorageKey } from '../utils/file-rules.util.js';
import { FILES_STORE, type FilesRecord, type FilesStore } from '../persistence/files.store.js';

const UPLOAD_TTL = 15 * 60;
const DOWNLOAD_TTL = 24 * 60 * 60;

@Injectable()
export class FilesService {
  constructor(
    @Inject(FILES_STORE) private readonly store: FilesStore,
    @Inject(FILE_STORAGE) private readonly storage: FileStorage,
    private readonly redis: RedisService,
    private readonly config: ConfigService,
  ) {}

  async requestUploadUrl(dto: RequestUploadUrlDto, actor: AuthenticatedUser) {
    const orgId = this.requireOrg(actor);
    assertMimeAndSize(dto.mime, dto.sizeBytes);
    const file = await this.store.createPendingFile({
      organizationId: orgId,
      purpose: dto.purpose,
      originalName: dto.filename,
      mime: dto.mime,
      sizeBytes: dto.sizeBytes,
      storageKey: buildStorageKey(orgId, dto.purpose, dto.filename, dto.mime),
      createdByUserId: actor.userId,
    });
    const token = randomUUID();
    await this.redis.client.set(
      `file:upload:${token}`,
      JSON.stringify({ fileId: file.id, organizationId: orgId, mime: dto.mime, sizeBytes: dto.sizeBytes }),
      'EX',
      UPLOAD_TTL,
    );
    return {
      fileId: file.id,
      uploadUrl: `${this.publicBase()}/files/raw/${token}`,
      expiresIn: UPLOAD_TTL,
      method: 'PUT',
    };
  }

  async receive(token: string, body: Buffer, contentType?: string) {
    const raw = await this.redis.client.get(`file:upload:${token}`);
    if (!raw) throw AppError.badRequest(SystemErrorCodes.FILE_UPLOAD_EXPIRED, 'Upload URL has expired');
    const meta = JSON.parse(raw) as { fileId: string; mime: string };
    assertMimeAndSize(contentType || meta.mime, body.length);
    const file = await this.store.findFileById(meta.fileId);
    if (!file) throw AppError.notFound(SystemErrorCodes.FILE_NOT_FOUND, 'File not found');
    await this.storage.put(file.storageKey, body);
    await this.store.saveUploadedFile(file.id, { sizeBytes: body.length, mime: contentType || file.mime });
    await this.redis.client.set(`file:uploaded:${file.id}`, '1', 'EX', UPLOAD_TTL);
    return { ok: true, fileId: file.id, bytes: body.length };
  }

  async confirm(dto: ConfirmFileDto, actor: AuthenticatedUser) {
    const orgId = this.requireOrg(actor);
    const file = await this.store.findFileInOrg(dto.fileId, orgId);
    if (!file) throw AppError.notFound(SystemErrorCodes.FILE_NOT_FOUND, 'File not found');
    const uploaded = await this.redis.client.get(`file:uploaded:${file.id}`);
    if (!uploaded && file.status !== 'READY') {
      throw AppError.badRequest(SystemErrorCodes.FILE_NOT_READY, 'Upload the file before confirming');
    }
    const saved = await this.store.confirmFile(file.id, new Date());
    return this.toPublic(saved ?? { ...file, status: 'READY', confirmedAt: new Date() });
  }

  async downloadUrl(id: string, actor: AuthenticatedUser) {
    const file = await this.requireFile(id, actor);
    if (file.status !== 'READY') throw AppError.badRequest(SystemErrorCodes.FILE_NOT_READY, 'File is not ready');
    const token = randomUUID();
    await this.redis.client.set(`file:download:${token}`, file.id, 'EX', DOWNLOAD_TTL);
    return {
      fileId: file.id,
      downloadUrl: `${this.publicBase()}/files/download/${token}`,
      expiresIn: DOWNLOAD_TTL,
    };
  }

  async streamDownload(token: string, res: Response) {
    const fileId = await this.redis.client.get(`file:download:${token}`);
    if (!fileId) throw AppError.notFound(SystemErrorCodes.FILE_NOT_FOUND, 'Download URL has expired');
    const file = await this.store.findFileById(fileId);
    if (!file || file.status !== 'READY') throw AppError.notFound(SystemErrorCodes.FILE_NOT_FOUND, 'File not found');
    if (!(await this.storage.exists(file.storageKey))) {
      throw AppError.notFound(SystemErrorCodes.FILE_NOT_FOUND, 'File missing from storage');
    }
    res.setHeader('Content-Type', file.mime);
    res.setHeader('Content-Disposition', `attachment; filename="${file.originalName.replaceAll('"', '')}"`);
    this.storage.open(file.storageKey).pipe(res);
  }

  async list(query: ListFilesDto, actor: AuthenticatedUser) {
    const orgId = this.requireOrg(actor);
    const { rows, total } = await this.store.listFiles(orgId, query.purpose, query.page, query.limit);
    return paginate(rows.map((row) => this.toPublic(row)), total, query);
  }

  private async requireFile(id: string, actor: AuthenticatedUser) {
    const file = await this.store.findFileInOrg(id, this.requireOrg(actor));
    if (!file) throw AppError.notFound(SystemErrorCodes.FILE_NOT_FOUND, 'File not found');
    return file;
  }

  private requireOrg(actor: AuthenticatedUser) {
    if (!actor.organizationId) throw AppError.forbidden(RbacErrorCodes.TENANT_ONLY, 'Tenant access only');
    return actor.organizationId;
  }

  private publicBase() {
    return (
      this.config.get<string>('app.publicApiUrl') ||
      process.env.PUBLIC_API_URL ||
      `http://localhost:${this.config.get<number>('app.port') ?? 4000}/${this.config.get<string>('app.apiPrefix') ?? 'api/v1'}`
    );
  }

  private toPublic(file: FilesRecord) {
    return {
      id: file.id,
      purpose: file.purpose,
      originalName: file.originalName,
      mime: file.mime,
      sizeBytes: file.sizeBytes,
      status: file.status,
      storageKey: file.storageKey,
      createdAt: file.createdAt.toISOString(),
      confirmedAt: file.confirmedAt?.toISOString() ?? null,
    };
  }
}
