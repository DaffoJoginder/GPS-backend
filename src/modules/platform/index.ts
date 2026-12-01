// Public API of the platform module: other modules import only from here.
import type { Knex } from "knex";
import type { EntitlementsProvider } from "../../core/authorization/index.js";
import { PlatformEntitlementsProvider } from "./entitlements/entitlements.provider.js";
import { createPlatformRepos } from "./platform.repos.js";

export { createPlatformRouter } from "./route/index.js";
export type { PlatformRouterOptions } from "./route/index.js";
export {
  DevicesRepository,
  LogDeviceDirectory,
  ValkeyDeviceDirectory,
  syncDeviceDirectory,
  withDirectoryChanges,
} from "./device/index.js";
export type { DirectorySyncResult } from "./device/index.js";
export type { DeviceDirectory } from "./device/index.js";
export { createPlatformRepos } from "./platform.repos.js";
export { toInvoiceView, INVOICE_STATUSES } from "./invoice/index.js";
export type { InvoiceView, InvoiceStatus } from "./invoice/index.js";
export type { PlatformRepos } from "./platform.repos.js";
export { PlatformEntitlementsProvider } from "./entitlements/entitlements.provider.js";

/** Plan features, limits and enabled modules per organisation, for the access module. */
export function createEntitlementsProvider(db: Knex): EntitlementsProvider {
  return new PlatformEntitlementsProvider(createPlatformRepos(db));
}
