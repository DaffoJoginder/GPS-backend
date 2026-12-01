import type { Request, Response } from "express";
import { getActor, PERSONAS } from "../../../core/authorization/index.js";
import {
  HttpError,
  parseListQuery,
  sendSuccess,
} from "../../../core/http/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";
import type {
  CloneRoleBody,
  CreateRoleBody,
  InviteUserBody,
  ReplaceRolesBody,
  UpdateRoleBody,
  UpdateUserBody,
  UserStatusBody,
} from "../access.validation.js";
import type { RolesService } from "../roles.service.js";
import type { UsersService } from "../users.service.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A malformed id can't name anything: answer 404 like an unknown one. */
function idParam(req: Request, notFound: MessageKey): string {
  const id = String(req.params.id);
  if (!UUID.test(id)) throw new HttpError(404, notFound);
  return id;
}

/** A persona filter may only name known personas; anything else is a bad list query. */
function assertPersonas(values: string[] | undefined): void {
  if (values?.some((v) => !(PERSONAS as readonly string[]).includes(v))) {
    throw new HttpError(400, MessageKey.LIST_QUERY_INVALID);
  }
}

const roleId = (req: Request) => idParam(req, MessageKey.ACCESS_ROLE_NOT_FOUND);
const userId = (req: Request) => idParam(req, MessageKey.ACCESS_USER_NOT_FOUND);

export function createAccessController(deps: {
  roles: RolesService;
  users: UsersService;
}) {
  const { roles, users } = deps;
  return {
    async listPermissions(_req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await roles.permissionCatalogue());
    },

    async listRoles(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await roles.list(getActor(req)));
    },

    async getRole(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await roles.detail(getActor(req), roleId(req)));
    },

    async createRole(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        201,
        await roles.create(getActor(req), req.body as CreateRoleBody),
      );
    },

    async cloneRole(req: Request, res: Response): Promise<void> {
      const { name } = req.body as CloneRoleBody;
      sendSuccess(
        res,
        201,
        await roles.clone(getActor(req), roleId(req), name),
      );
    },

    async updateRole(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await roles.update(
          getActor(req),
          roleId(req),
          req.body as UpdateRoleBody,
        ),
      );
    },

    async deleteRole(req: Request, res: Response): Promise<void> {
      await roles.remove(getActor(req), roleId(req));
      res.status(204).send();
    },

    async listUsers(req: Request, res: Response): Promise<void> {
      const query = parseListQuery(req, {
        filterKeys: ["status", "roleId", "siteId", "persona", "excludePersona"],
      });
      assertPersonas(query.filters.persona);
      assertPersonas(query.filters.excludePersona);
      const result = await users.list(getActor(req), query);
      sendSuccess(res, 200, result.data, result.meta);
    },

    async getUser(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await users.detail(getActor(req), userId(req)));
    },

    async inviteUser(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        201,
        await users.invite(getActor(req), req.body as InviteUserBody),
      );
    },

    async updateUser(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await users.update(
          getActor(req),
          userId(req),
          req.body as UpdateUserBody,
        ),
      );
    },

    async setUserStatus(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await users.setStatus(
          getActor(req),
          userId(req),
          req.body as UserStatusBody,
        ),
      );
    },

    async resendInvite(req: Request, res: Response): Promise<void> {
      await users.resendInvite(getActor(req), userId(req));
      res.status(204).send();
    },

    async replaceUserRoles(req: Request, res: Response): Promise<void> {
      const { roleAssignments } = req.body as ReplaceRolesBody;
      sendSuccess(
        res,
        200,
        await users.replaceRoles(getActor(req), userId(req), roleAssignments),
      );
    },
  };
}
