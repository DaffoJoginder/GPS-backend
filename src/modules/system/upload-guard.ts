import { createHash } from "node:crypto";
import { Transform, type TransformCallback } from "node:stream";
import { HttpError } from "../../core/http/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import { SNIFF_BYTES, sniffMime } from "./file-sniff.js";

/**
 * Sits between the request and storage. Counts bytes and fails with 413 the
 * moment the limit is passed; holds back only the first few bytes until it
 * has seen enough to recognise the type, and fails with 415 for anything
 * not allowed — so a refused upload is never buffered and never stored
 * (review C5: the old endpoint buffered the whole body before any check).
 */
export class UploadGuard extends Transform {
  size = 0;
  mime: string | null = null;
  private head: Buffer[] = [];
  private headSize = 0;
  private readonly hash = createHash("sha256");

  constructor(
    private readonly maxBytes: number,
    private readonly allowed: readonly string[],
  ) {
    super();
  }

  get sha256(): string {
    return this.hash.digest("hex");
  }

  _transform(chunk: Buffer, _enc: BufferEncoding, done: TransformCallback) {
    this.size += chunk.length;
    if (this.size > this.maxBytes) {
      done(new HttpError(413, MessageKey.FILE_TOO_LARGE));
      return;
    }
    this.hash.update(chunk);
    if (this.mime) {
      done(null, chunk);
      return;
    }
    this.head.push(chunk);
    this.headSize += chunk.length;
    if (this.headSize < SNIFF_BYTES) {
      done();
      return;
    }
    this.decide(done);
  }

  _flush(done: TransformCallback) {
    if (this.size === 0) {
      done(new HttpError(400, MessageKey.FILE_EMPTY));
      return;
    }
    if (this.mime) {
      done();
      return;
    }
    this.decide(done);
  }

  private decide(done: TransformCallback) {
    const buffered = Buffer.concat(this.head);
    const mime = sniffMime(buffered);
    if (!mime || !this.allowed.includes(mime)) {
      done(new HttpError(415, MessageKey.FILE_TYPE_NOT_ALLOWED));
      return;
    }
    this.mime = mime;
    this.head = [];
    done(null, buffered);
  }
}
