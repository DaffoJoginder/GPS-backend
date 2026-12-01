// Public API of the access module: other modules import only from here.
import type { Knex } from "knex";
import type {
  ActorResolver,
  EntitlementsProvider,
} from "../../core/authorization/index.js";
import { createAccessRepos } from "./access.repos.js";
import { AccessActorResolver } from "./actor-resolver.js";
import { ParentAccounts } from "./parent-accounts.js";
import { PermissionHolders } from "./permission-holders.js";
import { PermissionHolderRepository } from "./repository/index.js";

export { createAccessRouter } from "./route/index.js";
export { AccessActorResolver, toGrants } from "./actor-resolver.js";
export { createAccessRepos } from "./access.repos.js";
export { ParentAccounts } from "./parent-accounts.js";
export { PermissionHolders } from "./permission-holders.js";
export type { Recipient } from "./permission-holders.js";
export type { GuardianAccountInput } from "./parent-accounts.js";
export type { AccessRepos } from "./access.repos.js";
export {
  RolesRepository,
  UserRolesRepository,
  SitesRepository,
} from "./repository/index.js";

/**
 * The resolver api.router hands to core/authorization's guards. Entitlements
 * (plan features, enabled modules) come from the platform module, wired in
 * api.router so this module never imports it.
 */
export function createActorResolver(
  db: Knex,
  entitlements: EntitlementsProvider,
): ActorResolver {
  return new AccessActorResolver(createAccessRepos(db), entitlements);
}

/** Guardian accounts for the passenger module, bound to `db` (the app DB or a transaction). */
export function createParentAccounts(db: Knex): ParentAccounts {
  return new ParentAccounts(createAccessRepos(db));
}

/** Users holding a permission at a site (notification recipients). */
export function createPermissionHolders(
  db: Knex,
  entitlements: EntitlementsProvider,
): PermissionHolders {
  return new PermissionHolders(
    new PermissionHolderRepository(db),
    entitlements,
  );
}
