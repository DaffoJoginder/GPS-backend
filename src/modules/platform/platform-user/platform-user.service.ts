import { getConfig } from "../../../config.js";
import {
  PLATFORM_ROLE_PERMISSIONS,
  type Actor,
} from "../../../core/authorization/index.js";
import { randomToken, sha256 } from "../../../core/crypto/index.js";
import {
  HttpError,
  toListResult,
  type ListQuery,
  type ListResult,
} from "../../../core/http/index.js";
import type { TransactionRunner } from "../../../core/repository/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";
import type { AuthNotifier, PlatformUser } from "../../auth/index.js";
import type { PlatformRepos } from "../platform.repos.js";
import {
  toPlatformUserView,
  type PlatformUserView,
} from "./platform-user.model.js";
import type {
  InvitePlatformUserBody,
  PlatformUserStatusBody,
  UpdatePlatformUserBody,
} from "./platform-user.validation.js";

/** Shown as the "organisation" in a platform invite. */
const PLATFORM_TEAM = "the BusTrack platform team";

/**
 * BusTrack staff accounts. New staff are invited (a one-time link to set a
 * password, the same /accept-invite flow as tenant users) — the old code
 * emailed a temporary password. A role sets the account's permissions;
 * permissions are read from the DB on every request, so a change bites at
 * once. Nobody changes their own role or status, and the last active super
 * admin can't be demoted or deactivated.
 */
export class PlatformUsersService {
  constructor(
    private readonly repos: PlatformRepos,
    private readonly transaction: TransactionRunner<PlatformRepos>,
    private readonly notifier: AuthNotifier,
  ) {}

  private async load(id: string): Promise<PlatformUser> {
    const user = await this.repos.staff.findById(id);
    if (!user) throw new HttpError(404, MessageKey.PLATFORM_USER_NOT_FOUND);
    return user;
  }

  private assertNotSelf(actor: Actor, user: PlatformUser) {
    if (actor.userId === user.id) {
      throw new HttpError(409, MessageKey.PLATFORM_CANNOT_CHANGE_SELF);
    }
  }

  private async assertKeepsASuperAdmin(user: PlatformUser) {
    if (user.role !== "SA" || user.status !== "ACTIVE") return;
    if ((await this.repos.staff.countOtherActiveSuperAdmins(user.id)) === 0) {
      throw new HttpError(409, MessageKey.PLATFORM_LAST_SUPER_ADMIN);
    }
  }

  private newInvite() {
    const token = randomToken();
    return {
      token,
      hash: sha256(token),
      expiresAt: new Date(
        Date.now() + getConfig().auth.inviteTtlSeconds * 1000,
      ),
    };
  }

  async list(query: ListQuery): Promise<ListResult<PlatformUserView>> {
    const { data, total } = await this.repos.staff.paginateStaff({
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      statuses: query.filters.status,
      roles: query.filters.role,
    });
    return toListResult(
      data.map(toPlatformUserView),
      total,
      query.page,
      query.pageSize,
    );
  }

  async detail(id: string): Promise<PlatformUserView> {
    return toPlatformUserView(await this.load(id));
  }

  async invite(body: InvitePlatformUserBody): Promise<PlatformUserView> {
    if (await this.repos.staff.findByEmail(body.email)) {
      throw new HttpError(409, MessageKey.PLATFORM_USER_EMAIL_TAKEN);
    }
    const invite = this.newInvite();
    const user = await this.repos.staff.insert({
      name: body.name,
      email: body.email,
      password_hash: null,
      status: "INVITED",
      role: body.role,
      permissions: [...PLATFORM_ROLE_PERMISSIONS[body.role]],
      token_version: 0,
      invite_token_hash: invite.hash,
      invite_expires_at: invite.expiresAt,
      last_login_at: null,
      created_at: new Date(),
      updated_at: new Date(),
    });
    await this.notifier.sendInvite(
      { kind: "email", value: user.email },
      invite.token,
      PLATFORM_TEAM,
    );
    return toPlatformUserView(user);
  }

  async update(
    actor: Actor,
    id: string,
    body: UpdatePlatformUserBody,
  ): Promise<PlatformUserView> {
    const user = await this.load(id);
    const roleChanges = body.role !== undefined && body.role !== user.role;
    if (roleChanges) {
      this.assertNotSelf(actor, user);
      await this.assertKeepsASuperAdmin(user);
    }
    const updated = await this.repos.staff.update(user.id, {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(roleChanges && body.role
        ? {
            role: body.role,
            permissions: [...PLATFORM_ROLE_PERMISSIONS[body.role]],
          }
        : {}),
      updated_at: new Date(),
    });
    if (!updated) throw new HttpError(404, MessageKey.PLATFORM_USER_NOT_FOUND);
    return toPlatformUserView(updated);
  }

  /** Deactivation bumps token_version and ends every platform session of the user. */
  async setStatus(
    actor: Actor,
    id: string,
    body: PlatformUserStatusBody,
  ): Promise<PlatformUserView> {
    const user = await this.load(id);
    this.assertNotSelf(actor, user);
    if (body.action === "DEACTIVATE") {
      if (user.status === "INACTIVE") {
        throw new HttpError(409, MessageKey.PLATFORM_USER_ALREADY_INACTIVE);
      }
      await this.assertKeepsASuperAdmin(user);
      await this.transaction(async (repos) => {
        await repos.staff.update(user.id, {
          status: "INACTIVE",
          invite_token_hash: null,
          invite_expires_at: null,
          updated_at: new Date(),
        });
        await repos.staff.bumpTokenVersion(user.id);
        await repos.auth.sessions.revokeAllForUser(
          user.id,
          "platform",
          "deactivated",
        );
      });
    } else {
      if (user.status === "ACTIVE") {
        throw new HttpError(409, MessageKey.PLATFORM_USER_ALREADY_ACTIVE);
      }
      if (user.status === "INVITED" || !user.password_hash) {
        throw new HttpError(409, MessageKey.PLATFORM_USER_INVITE_PENDING);
      }
      await this.repos.staff.update(user.id, {
        status: "ACTIVE",
        updated_at: new Date(),
      });
    }
    return this.detail(user.id);
  }

  async resendInvite(id: string): Promise<void> {
    const user = await this.load(id);
    if (user.status !== "INVITED") {
      throw new HttpError(409, MessageKey.PLATFORM_USER_NOT_INVITED);
    }
    const invite = this.newInvite();
    await this.repos.staff.update(user.id, {
      invite_token_hash: invite.hash,
      invite_expires_at: invite.expiresAt,
      updated_at: new Date(),
    });
    await this.notifier.sendInvite(
      { kind: "email", value: user.email },
      invite.token,
      PLATFORM_TEAM,
    );
  }
}
