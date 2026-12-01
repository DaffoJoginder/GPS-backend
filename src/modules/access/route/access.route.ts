import { Router } from "express";
import type { Knex } from "knex";
import { getConfig } from "../../../config.js";
import type {
  AuthGuards,
  EntitlementsProvider,
} from "../../../core/authorization/index.js";
import { createMailProvider } from "../../../core/mail/index.js";
import { createTransactionRunner } from "../../../core/repository/index.js";
import { createSmsProvider } from "../../../core/sms/index.js";
import { validateBody } from "../../../core/validation/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";
import { AuthNotifier } from "../../auth/index.js";
import { createAccessRepos } from "../access.repos.js";
import {
  cloneRoleSchema,
  createRoleSchema,
  inviteUserSchema,
  replaceRolesSchema,
  updateRoleSchema,
  updateUserSchema,
  userStatusSchema,
} from "../access.validation.js";
import { createAccessController } from "../controller/index.js";
import { RolesService } from "../roles.service.js";
import { UsersService } from "../users.service.js";

/** /api/permissions, /api/roles and /api/users — tenant audience only (every code is a tenant permission). Role pickers get their sites from GET /api/sites/options?permission=user.manage. */
export function createAccessRouter(
  db: Knex,
  guards: AuthGuards,
  entitlements: EntitlementsProvider,
): Router {
  const config = getConfig();
  const repos = createAccessRepos(db);
  const transaction = createTransactionRunner(db, createAccessRepos);
  const notifier = new AuthNotifier(
    createSmsProvider(config),
    createMailProvider(config),
  );
  const controller = createAccessController({
    roles: new RolesService(repos, transaction),
    users: new UsersService(repos, transaction, notifier, entitlements),
  });
  const { requirePermission } = guards;
  const body = (schema: Parameters<typeof validateBody>[0]) =>
    validateBody(schema, MessageKey.ACCESS_INVALID_REQUEST);

  const router = Router();
  router.get(
    "/permissions",
    requirePermission("role.view"),
    controller.listPermissions,
  );

  router.get("/roles", requirePermission("role.view"), controller.listRoles);
  router.post(
    "/roles",
    requirePermission("role.manage"),
    body(createRoleSchema),
    controller.createRole,
  );
  router.get("/roles/:id", requirePermission("role.view"), controller.getRole);
  router.patch(
    "/roles/:id",
    requirePermission("role.manage"),
    body(updateRoleSchema),
    controller.updateRole,
  );
  router.delete(
    "/roles/:id",
    requirePermission("role.manage"),
    controller.deleteRole,
  );
  router.post(
    "/roles/:id/clone",
    requirePermission("role.manage"),
    body(cloneRoleSchema),
    controller.cloneRole,
  );

  router.get("/users", requirePermission("user.view"), controller.listUsers);
  router.post(
    "/users",
    requirePermission("user.manage"),
    body(inviteUserSchema),
    controller.inviteUser,
  );
  router.get("/users/:id", requirePermission("user.view"), controller.getUser);
  router.patch(
    "/users/:id",
    requirePermission("user.manage"),
    body(updateUserSchema),
    controller.updateUser,
  );
  router.post(
    "/users/:id/status",
    requirePermission("user.manage"),
    body(userStatusSchema),
    controller.setUserStatus,
  );
  router.post(
    "/users/:id/resend-invite",
    requirePermission("user.manage"),
    controller.resendInvite,
  );
  router.put(
    "/users/:id/roles",
    requirePermission("user.manage"),
    body(replaceRolesSchema),
    controller.replaceUserRoles,
  );
  return router;
}
