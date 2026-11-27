import { extname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { SystemErrorCodes } from '../../../../common/constants/error-codes.js';
import { AppError } from '../../../../common/errors/app.error.js';

export const FILE_PURPOSES = ['avatar', 'document', 'import', 'export', 'invoice', 'other'] as const;
export type FilePurpose = (typeof FILE_PURPOSES)[number];

export const FILE_LIMITS = {
  imageBytes: 5 * 1024 * 1024,
  csvBytes: 20 * 1024 * 1024,
  documentBytes: 10 * 1024 * 1024,
} as const;

export const FILE_MIME_WHITELIST = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'text/csv',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
]);

export function mimeExtension(mime: string) {
  if (mime === 'image/jpeg') return 'jpg';
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  if (mime === 'text/csv') return 'csv';
  if (mime === 'application/pdf') return 'pdf';
  return 'bin';
}

export function assertMimeAndSize(mime: string, size: number) {
  if (!FILE_MIME_WHITELIST.has(mime)) {
    throw AppError.badRequest(SystemErrorCodes.FILE_MIME_NOT_ALLOWED, 'This file type is not allowed');
  }
  const limit = mime.startsWith('image/')
    ? FILE_LIMITS.imageBytes
    : mime === 'text/csv'
      ? FILE_LIMITS.csvBytes
      : FILE_LIMITS.documentBytes;
  if (size > limit) {
    throw AppError.badRequest(SystemErrorCodes.FILE_TOO_LARGE, `File exceeds the ${Math.round(limit / 1024 / 1024)} MB limit`);
  }
}

export function buildStorageKey(orgId: string, purpose: string, filename: string, mime: string, now = new Date()) {
  const ext = (extname(filename) || mimeExtension(mime)).replace(/^\./, '') || 'bin';
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `org/${orgId}/${purpose}/${now.getUTCFullYear()}/${month}/${randomUUID()}.${ext}`;
}
