import {
  effectiveModules,
  type Actor,
} from "../../core/authorization/index.js";
import { HttpError } from "../../core/http/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import type { AuthRepos } from "./auth.repos.js";

export interface MeView {
  id: string;
  audience: Actor["audience"];
  name: string;
  email: string | null;
  phone: string | null;
  persona: string | null;
  /** Platform staff role (SA, PS, FINANCE, OPS); null for tenant users. */
  platformRole: string | null;
  preferredLanguage: string;
  organization: {
    id: string;
    slug: string;
    name: string;
    industry: string;
    enabledModules: string[];
    timezone: string;
    /** Uploaded logo (GET /api/files/:id/content; any signed-in user of the org may read it). */
    logoFileId: string | null;
  } | null;
  scope: Actor["scope"];
  siteIds: string[];
  permissions: string[];
}

/** GET /api/auth/me: the profile plus the permissions and scope the guard resolved for this request. */
export class ProfileService {
  constructor(private readonly repos: AuthRepos) {}

  async me(actor: Actor): Promise<MeView> {
    const access = {
      audience: actor.audience,
      scope: actor.scope,
      siteIds: actor.siteIds,
      permissions: [...actor.permissions].sort(),
    };
    if (actor.audience === "platform") {
      const user = await this.repos.platformUsers.findById(actor.userId);
      if (!user) throw new HttpError(401, MessageKey.AUTH_UNAUTHORIZED);
      return {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: null,
        persona: null,
        platformRole: user.role,
        preferredLanguage: "en",
        organization: null,
        ...access,
      };
    }
    const orgId = actor.orgId;
    if (!orgId) throw new HttpError(401, MessageKey.AUTH_UNAUTHORIZED);
    const user = await this.repos.users.findById(orgId, actor.userId);
    const org = await this.repos.orgs.findById(orgId);
    if (!user || !org) throw new HttpError(401, MessageKey.AUTH_UNAUTHORIZED);
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      persona: user.persona,
      platformRole: null,
      preferredLanguage: user.preferred_language,
      organization: {
        id: org.id,
        slug: org.slug,
        name: org.name,
        industry: org.industry,
        // The modules the org runs (its industry's set when none are listed),
        // so the frontend can hide what's switched off.
        enabledModules: effectiveModules(org.industry, org.enabled_modules),
        timezone: org.timezone,
        logoFileId: org.logo_file_id ?? null,
      },
      ...access,
    };
  }
}
