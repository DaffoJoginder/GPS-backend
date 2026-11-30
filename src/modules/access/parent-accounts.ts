import { HttpError } from "../../core/http/index.js";
import { isUniqueViolation } from "../../core/repository/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import type { User } from "../auth/index.js";
import type { AccessRepos } from "./access.repos.js";

export interface GuardianAccountInput {
  name: string;
  /** E.164; parents sign in by OTP to this number. */
  phone: string;
  email?: string | null;
}

/**
 * Guardian (parent) accounts, for the passenger module. A guardian is a
 * tenant user found by phone within the organisation — siblings share one
 * account — or created ACTIVE with persona `rider` and no password (they
 * sign in by OTP). Every guardian holds the Parent system role at ORG scope,
 * whose permissions are only `.own` codes (trip.view.own,
 * tracking.live.own), so a parent never reads other riders (review C4) and
 * can use the parent trip views (the old guardian-created parents lacked
 * trip.view.own). Parents don't take a staff seat of the plan.
 */
export class ParentAccounts {
  constructor(private readonly repos: AccessRepos) {}

  async ensureParent(
    orgId: string,
    input: GuardianAccountInput,
  ): Promise<{ user: User; created: boolean }> {
    let user = await this.repos.directory.findByIdentifier(orgId, {
      kind: "phone",
      value: input.phone,
    });
    let created = false;
    if (!user) {
      if (input.email) {
        const holder = await this.repos.directory.findByIdentifier(orgId, {
          kind: "email",
          value: input.email,
        });
        if (holder) {
          throw new HttpError(409, MessageKey.ACCESS_IDENTITY_TAKEN, {
            field: "email",
          });
        }
      }
      try {
        user = await this.repos.directory.insert(orgId, {
          name: input.name,
          email: input.email ?? null,
          phone: input.phone,
          password_hash: null,
          status: "ACTIVE",
          persona: "rider",
          token_version: 0,
          preferred_language: "en",
          invite_token_hash: null,
          invite_expires_at: null,
          last_login_at: null,
          created_at: new Date(),
          updated_at: new Date(),
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new HttpError(409, MessageKey.ACCESS_IDENTITY_TAKEN, {
            field: "phone",
          });
        }
        throw error;
      }
      created = true;
    }
    await this.ensureParentRole(orgId, user.id);
    return { user, created };
  }

  /** Adds the Parent role (ORG scope) unless the user already holds it. */
  private async ensureParentRole(orgId: string, userId: string) {
    const parent = await this.repos.roles.findSystemByKey("parent");
    if (!parent) throw new Error("the Parent system role is missing");
    const assignments = await this.repos.userRoles.assignmentsFor(orgId, [
      userId,
    ]);
    if (assignments.some((a) => a.role_id === parent.id)) return;
    await this.repos.userRoles.insert(orgId, {
      user_id: userId,
      role_id: parent.id,
      scope: "ORG",
      valid_from: null,
      valid_until: null,
      created_at: new Date(),
    });
  }

  async findUsers(orgId: string, ids: string[]): Promise<User[]> {
    return this.repos.directory.findByIds(orgId, ids);
  }
}
