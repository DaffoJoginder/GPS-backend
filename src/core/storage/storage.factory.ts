import type { StorageConfig } from "../../config.js";
import type { FileStorage } from "./file-storage.js";
import { LocalFileStorage } from "./providers/local-file-storage.js";

/** A real object store (S3) is a new case here plus a provider file; callers never change. */
export function createFileStorage(config: StorageConfig): FileStorage {
  switch (config.provider) {
    case "local":
      return new LocalFileStorage(config.localDir);
    default:
      throw new Error(`Unknown STORAGE_PROVIDER: ${String(config.provider)}`);
  }
}
