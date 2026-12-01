import { getConfig } from "../../config.js";
import {
  PERSONA_FOR_SYSTEM_ROLE,
  SYSTEM_ROLE_KEYS,
  canGrant,
  getActorOrgId,
  grantFor,
  siteFilter,
  type Actor,
  type EntitlementsProvider,
  type Persona,
  type SystemRoleKey,
} from "../../core/authorization/index.js";
import { auditActor } from "../../core/audit/index.js";
import { randomToken, sha256 } from "../../core/crypto/index.js";
import {
  HttpError,
  toListResult,
  type ListQuery,
  type ListResult,
} from "../../core/http/index.js";
import type { TransactionRunner } from "../../core/repository/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import type { AuthNotifier, Identifier, User } from "../auth/index.js";
import {
  toAssignmentView,
  type AssignmentRow,
  type AssignmentView,
  type NewAssignment,
} from "./access.model.js";
import type { AccessRepos } from "./access.repos.js";
import type {
  InviteUserBody,
  RoleAssignmentBody,
  UpdateUserBody,
  UserStatusBody,
} from "./access.validation.js";

export interface UserView {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  status: User["status"];
  persona: string;
  preferredLanguage: string;
  lastLoginAt: string | null;
  createdAt: string;
  roleAssignments: AssignmentView[];
}

/** Who may see a user: `view` needs one shared site, `modify` needs all of the user's sites. */
type Reach = "view" | "modify";

/**
 * Tenant user management: list, invite, edit, (de)activate, role assignment.
 * Every lookup is scoped to the actor's organisation, and a SITE-scoped
 * actor only reaches users whose every assignment is SITE-scoped — an
 * ORG-scoped account (e.g. the Org Admin) is invisible to them (review C2).
 */
export class UsersService {
  constructor(
    private readonly repos: AccessRepos,
    private readonly transaction: TransactionRunner<AccessRepos>,
    private readonly notifier: AuthNotifier,
    private readonly entitlements: EntitlementsProvider,
  ) {}

  /**
   * 409 when one more staff seat would exceed the plan's user limit. Seats
   * are invited and active non-parent users: parents (persona rider) come
   * with passengers and are capped by the passenger limit, not this one.
   * Call it inside the transaction after `directory.lockOrganization`, so two
   * concurrent invites/reactivations can't both take the last seat.
   */
  private async assertSeatAvailable(
    repos: AccessRepos,
    orgId: string,
  ): Promise<void> {
    const { limits } = await this.entitlements.forOrg(orgId);
    if (limits.users === null) return;
    const used = await repos.directory.countSeats(orgId);
    if (used >= limits.users) {
      throw new HttpError(409, MessageKey.ACCESS_PLAN_USER_LIMIT, {
        limit: limits.users,
      });
    }
  }

  private toView(user: User, assignments: AssignmentRow[]): UserView {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      status: user.status,
      persona: user.persona,
      preferredLanguage: user.preferred_language,
      lastLoginAt: user.last_login_at?.toISOString() ?? null,
      createdAt: user.created_at.toISOString(),
      roleAssignments: assignments.map(toAssignmentView),
    };
  }

  private async view(orgId: string, user: User): Promise<UserView> {
    return this.toView(
      user,
      await this.repos.userRoles.assignmentsFor(orgId, [user.id]),
    );
  }

  /**
   * Loads a user the actor may reach. A SITE-scoped actor reaches a user only
   * when none of the user's assignments is ORG-scoped and their sites overlap
   * (view) or lie entirely inside (modify) the actor's sites. Anything
   * outside reach is reported as not found, so it can't be probed.
   */
  private async loadReachable(
    actor: Actor,
    id: string,
    reach: Reach,
  ): Promise<{ orgId: string; user: User; assignments: AssignmentRow[] }> {
    const orgId = getActorOrgId(actor);
    const user = await this.repos.directory.findById(orgId, id);
    if (!user) throw new HttpError(404, MessageKey.ACCESS_USER_NOT_FOUND);
    const assignments = await this.repos.userRoles.assignmentsFor(orgId, [
      user.id,
    ]);

    const grant = grantFor(
      actor,
      reach === "view" ? "user.view" : "user.manage",
    );
    if (grant.scope === "ORG") return { orgId, user, assignments };

    const notFound = new HttpError(404, MessageKey.ACCESS_USER_NOT_FOUND);
    if (
      assignments.length === 0 ||
      assignments.some((a) => a.scope === "ORG")
    ) {
      throw notFound;
    }
    const userSites = new Set(assignments.flatMap((a) => a.site_ids));
    const own = new Set(grant.siteIds);
    if (![...userSites].some((s) => own.has(s))) throw notFound;
    if (reach === "modify" && ![...userSites].every((s) => own.has(s))) {
      throw new HttpError(403, MessageKey.ACCESS_SCOPE_OUT_OF_BOUNDS);
    }
    return { orgId, user, assignments };
  }

  /**
   * Checks each requested assignment: the role is visible, the sites exist in
   * this organisation, the actor manages users at that scope, and the actor
   * holds every permission of the role at that scope (no escalation).
   */
  private async validateAssignments(
    actor: Actor,
    orgId: string,
    requested: RoleAssignmentBody[],
  ): Promise<{ assignments: NewAssignment[]; persona: Persona }> {
    const assignments: NewAssignment[] = [];
    const systemKeys = new Set<string>();
    for (const a of requested) {
      const siteIds = a.scope === "SITE" ? [...new Set(a.siteIds ?? [])] : [];
      if (a.scope === "SITE" && siteIds.length === 0) {
        throw new HttpError(400, MessageKey.ACCESS_SITE_SCOPE_REQUIRES_SITES);
      }
      const validUntil = a.validUntil ? new Date(a.validUntil) : null;
      if (validUntil && validUntil.getTime() <= Date.now()) {
        throw new HttpError(400, MessageKey.ACCESS_INVALID_REQUEST);
      }
      const role = await this.repos.roles.findVisible(orgId, a.roleId);
      if (!role) throw new HttpError(404, MessageKey.ACCESS_ROLE_NOT_FOUND);
      if (siteIds.length > 0) {
        const found = await this.repos.sites.findByIds(orgId, siteIds);
        if (found.length !== siteIds.length) {
          throw new HttpError(404, MessageKey.ACCESS_SITE_NOT_FOUND);
        }
      }

      const target = { scope: a.scope, siteIds };
      if (!canGrant(actor, "user.manage", target)) {
        throw new HttpError(403, MessageKey.ACCESS_SCOPE_OUT_OF_BOUNDS);
      }
      const codes =
        (await this.repos.roles.permissionsFor([role.id])).get(role.id) ?? [];
      const missing = codes.filter((code) => !actor.permissions.has(code));
      if (missing.length > 0) {
        throw new HttpError(403, MessageKey.ACCESS_PRIVILEGE_ESCALATION, {
          escalating: missing,
        });
      }
      if (!codes.every((code) => canGrant(actor, code, target))) {
        throw new HttpError(403, MessageKey.ACCESS_SCOPE_OUT_OF_BOUNDS);
      }

      if (role.system_key) systemKeys.add(role.system_key);
      assignments.push({
        roleId: role.id,
        scope: a.scope,
        siteIds,
        validFrom: a.validFrom ? new Date(a.validFrom) : null,
        validUntil,
      });
    }
    const key = SYSTEM_ROLE_KEYS.find((k) => systemKeys.has(k));
    return {
      assignments,
      persona: key ? PERSONA_FOR_SYSTEM_ROLE[key as SystemRoleKey] : "staff",
    };
  }

  /**
   * 409 when the change would leave the organisation without an active Org
   * Admin. Call it inside the transaction after `directory.lockOrganization`,
   * so two admins demoting/deactivating each other concurrently serialize and
   * the second one sees the first one's change.
   */
  private async assertKeepsAnOrgAdmin(
    repos: AccessRepos,
    orgId: string,
    userId: string,
  ): Promise<void> {
    const orgAdmin = await repos.roles.findSystemByKey("org_admin");
    if (!orgAdmin) return;
    const holders = await repos.userRoles.activeHolders(orgId, orgAdmin.id);
    if (holders.includes(userId) && holders.length === 1) {
      throw new HttpError(409, MessageKey.ACCESS_LAST_ORG_ADMIN);
    }
  }

  private async assertIdentityFree(
    orgId: string,
    identity: { email?: string | null; phone?: string | null },
    exceptId?: string,
  ): Promise<void> {
    for (const identifier of [
      identity.email ? { kind: "email" as const, value: identity.email } : null,
      identity.phone ? { kind: "phone" as const, value: identity.phone } : null,
    ]) {
      if (!identifier) continue;
      const existing = await this.repos.directory.findByIdentifier(
        orgId,
        identifier,
      );
      if (existing && existing.id !== exceptId) {
        throw new HttpError(409, MessageKey.ACCESS_IDENTITY_TAKEN, {
          field: identifier.kind,
        });
      }
    }
  }

  private async sendInvite(
    orgId: string,
    user: User,
    token: string,
  ): Promise<void> {
    const to: Identifier | null = user.email
      ? { kind: "email", value: user.email }
      : user.phone
        ? { kind: "phone", value: user.phone }
        : null;
    // Invite and update both refuse a user with neither, so this is a broken invariant.
    if (!to) throw new Error(`user ${user.id} has no email or phone`);
    const org = await this.repos.auth.orgs.findById(orgId);
    await this.notifier.sendInvite(to, token, org?.name ?? "");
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

  /**
   * Sites the actor can assign roles at (the invite/role pickers): every site
   * for org-wide user managers, otherwise their own. Phase 3's sites module
   * owns the full site API.
   */
  async list(actor: Actor, query: ListQuery): Promise<ListResult<UserView>> {
    const orgId = getActorOrgId(actor);
    const { data, total } = await this.repos.directory.paginateDirectory(
      orgId,
      {
        page: query.page,
        pageSize: query.pageSize,
        search: query.search,
        statuses: query.filters.status,
        roleIds: query.filters.roleId,
        siteIds: query.filters.siteId,
        personas: query.filters.persona,
        excludePersonas: query.filters.excludePersona,
        visibleSites: siteFilter(actor, "user.view"),
      },
    );
    const assignments = await this.repos.userRoles.assignmentsFor(
      orgId,
      data.map((u) => u.id),
    );
    const views = data.map((user) =>
      this.toView(
        user,
        assignments.filter((a) => a.user_id === user.id),
      ),
    );
    return toListResult(views, total, query.page, query.pageSize);
  }

  async detail(actor: Actor, id: string): Promise<UserView> {
    const { user, assignments } = await this.loadReachable(actor, id, "view");
    return this.toView(user, assignments);
  }

  async invite(actor: Actor, body: InviteUserBody): Promise<UserView> {
    const orgId = getActorOrgId(actor);
    const { assignments, persona } = await this.validateAssignments(
      actor,
      orgId,
      body.roleAssignments,
    );
    await this.assertIdentityFree(orgId, body);
    const invite = this.newInvite();
    const user = await this.transaction(async (repos) => {
      if (persona !== "rider") {
        await repos.directory.lockOrganization(orgId);
        await this.assertSeatAvailable(repos, orgId);
      }
      const created = await repos.directory.insert(orgId, {
        name: body.name,
        email: body.email ?? null,
        phone: body.phone ?? null,
        password_hash: null,
        status: "INVITED",
        persona,
        token_version: 0,
        preferred_language: "en",
        invite_token_hash: invite.hash,
        invite_expires_at: invite.expiresAt,
        last_login_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      });
      await repos.userRoles.replaceForUser(orgId, created.id, assignments);
      await repos.auth.audit.record({
        orgId,
        actor: auditActor(actor),
        action: "USER_INVITED",
        entityType: "user",
        entityId: created.id,
        data: { assignments: assignmentData(assignments) },
      });
      return created;
    });
    await this.sendInvite(orgId, user, invite.token);
    return this.view(orgId, user);
  }

  async update(
    actor: Actor,
    id: string,
    body: UpdateUserBody,
  ): Promise<UserView> {
    const { orgId, user } = await this.loadReachable(actor, id, "modify");
    const email = body.email === undefined ? user.email : body.email;
    const phone = body.phone === undefined ? user.phone : body.phone;
    if (!email && !phone) {
      throw new HttpError(400, MessageKey.ACCESS_INVALID_REQUEST);
    }
    await this.assertIdentityFree(orgId, { email, phone }, user.id);
    const patch = {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.preferredLanguage !== undefined
        ? { preferred_language: body.preferredLanguage }
        : {}),
      email,
      phone,
    };
    // Field names only: the values are contact details (PII).
    const changed = (Object.keys(patch) as (keyof typeof patch)[]).filter(
      (field) => patch[field] !== user[field],
    );
    const updated = await this.transaction(async (repos) => {
      const row = await repos.directory.update(orgId, user.id, {
        ...patch,
        updated_at: new Date(),
      });
      if (!row) throw new HttpError(404, MessageKey.ACCESS_USER_NOT_FOUND);
      await repos.auth.audit.record({
        orgId,
        actor: auditActor(actor),
        action: "USER_UPDATED",
        entityType: "user",
        entityId: user.id,
        data: { fields: changed },
      });
      return row;
    });
    return this.view(orgId, updated);
  }

  /** Reloads a user after a change; 404 if it was deleted concurrently. */
  private async reload(orgId: string, id: string): Promise<UserView> {
    const user = await this.repos.directory.findById(orgId, id);
    if (!user) throw new HttpError(404, MessageKey.ACCESS_USER_NOT_FOUND);
    return this.view(orgId, user);
  }

  /** Deactivation also bumps token_version and ends every session, so it bites at once. */
  async setStatus(
    actor: Actor,
    id: string,
    body: UserStatusBody,
  ): Promise<UserView> {
    const { orgId, user } = await this.loadReachable(actor, id, "modify");
    if (user.id === actor.userId) {
      throw new HttpError(409, MessageKey.ACCESS_CANNOT_CHANGE_SELF);
    }
    if (body.action === "DEACTIVATE") {
      if (user.status === "INACTIVE") {
        throw new HttpError(409, MessageKey.ACCESS_USER_ALREADY_INACTIVE);
      }
      await this.transaction(async (repos) => {
        await repos.directory.lockOrganization(orgId);
        await this.assertKeepsAnOrgAdmin(repos, orgId, user.id);
        await repos.directory.update(orgId, user.id, {
          status: "INACTIVE",
          invite_token_hash: null,
          invite_expires_at: null,
          updated_at: new Date(),
        });
        await repos.directory.bumpTokenVersion(orgId, user.id);
        await repos.auth.sessions.revokeAllForUser(
          user.id,
          "tenant",
          "deactivated",
        );
        await repos.auth.audit.record({
          orgId,
          actor: auditActor(actor),
          action: "USER_DEACTIVATED",
          entityType: "user",
          entityId: user.id,
          data: { from: user.status, to: "INACTIVE" },
        });
      });
    } else {
      if (user.status === "ACTIVE") {
        throw new HttpError(409, MessageKey.ACCESS_USER_ALREADY_ACTIVE);
      }
      if (user.status === "INVITED" || !user.password_hash) {
        throw new HttpError(409, MessageKey.ACCESS_USER_INVITE_PENDING);
      }
      await this.transaction(async (repos) => {
        if (user.persona !== "rider") {
          await repos.directory.lockOrganization(orgId);
          await this.assertSeatAvailable(repos, orgId);
        }
        await repos.directory.update(orgId, user.id, {
          status: "ACTIVE",
          updated_at: new Date(),
        });
        await repos.auth.audit.record({
          orgId,
          actor: auditActor(actor),
          action: "USER_ACTIVATED",
          entityType: "user",
          entityId: user.id,
          data: { from: user.status, to: "ACTIVE" },
        });
      });
    }
    return this.reload(orgId, user.id);
  }

  async resendInvite(actor: Actor, id: string): Promise<void> {
    const { orgId, user } = await this.loadReachable(actor, id, "modify");
    if (user.status !== "INVITED") {
      throw new HttpError(409, MessageKey.ACCESS_USER_NOT_INVITED);
    }
    const invite = this.newInvite();
    await this.transaction(async (repos) => {
      const row = await repos.directory.update(orgId, user.id, {
        invite_token_hash: invite.hash,
        invite_expires_at: invite.expiresAt,
        updated_at: new Date(),
      });
      if (!row) throw new HttpError(404, MessageKey.ACCESS_USER_NOT_FOUND);
      await repos.auth.audit.record({
        orgId,
        actor: auditActor(actor),
        action: "USER_INVITE_RESENT",
        entityType: "user",
        entityId: user.id,
      });
    });
    await this.sendInvite(orgId, user, invite.token);
  }

  /** Replaces the user's whole assignment set (several roles, each at its own scope). */
  async replaceRoles(
    actor: Actor,
    id: string,
    requested: RoleAssignmentBody[],
  ): Promise<UserView> {
    const { orgId, user } = await this.loadReachable(actor, id, "modify");
    if (user.id === actor.userId) {
      throw new HttpError(409, MessageKey.ACCESS_CANNOT_CHANGE_SELF);
    }
    const { assignments, persona } = await this.validateAssignments(
      actor,
      orgId,
      requested,
    );
    const orgAdmin = await this.repos.roles.findSystemByKey("org_admin");
    const keepsOrgAdmin = assignments.some(
      (a) =>
        a.roleId === orgAdmin?.id &&
        a.scope === "ORG" &&
        !a.validUntil &&
        !a.validFrom,
    );
    await this.transaction(async (repos) => {
      if (!keepsOrgAdmin) {
        await repos.directory.lockOrganization(orgId);
        await this.assertKeepsAnOrgAdmin(repos, orgId, user.id);
      }
      await repos.userRoles.replaceForUser(orgId, user.id, assignments);
      await repos.directory.update(orgId, user.id, {
        persona,
        updated_at: new Date(),
      });
      await repos.auth.audit.record({
        orgId,
        actor: auditActor(actor),
        action: "USER_ROLES_CHANGED",
        entityType: "user",
        entityId: user.id,
        data: { assignments: assignmentData(assignments), persona },
      });
    });
    return this.reload(orgId, user.id);
  }
}

/** What an audit entry keeps of a role assignment set. */
function assignmentData(
  assignments: {
    roleId: string;
    scope: string;
    siteIds: string[];
    validFrom: Date | null;
    validUntil: Date | null;
  }[],
) {
  return assignments.map((a) => ({
    roleId: a.roleId,
    scope: a.scope,
    siteIds: a.siteIds,
    validFrom: a.validFrom,
    validUntil: a.validUntil,
  }));
}
