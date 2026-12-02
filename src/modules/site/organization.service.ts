import { getActorOrgId, type Actor } from "../../core/authorization/index.js";
import { HttpError } from "../../core/http/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import { applyDefaultsPatch, orgDefaults } from "./settings.js";
import type {
  OrganizationProfile,
  OrganizationProfileRow,
} from "./site.model.js";
import type { SiteRepos } from "./site.repos.js";
import type { UpdateOrganizationBody } from "./site.validation.js";

function toProfile(row: OrganizationProfileRow): OrganizationProfile {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    industry: row.industry,
    timezone: row.timezone,
    logoUrl: row.logo_url,
    logoFileId: row.logo_file_id ?? null,
    contactEmail: row.contact_email,
    contactPhone: row.contact_phone,
    defaultSettings: orgDefaults(row.default_settings),
  };
}

/**
 * The tenant's own organisation profile (name, branding, contacts, time
 * zone) and the operational defaults every site inherits unless it
 * overrides them. Slug, industry, status and modules stay platform-managed.
 */
export class OrganizationProfileService {
  constructor(private readonly repos: SiteRepos) {}

  private async row(orgId: string): Promise<OrganizationProfileRow> {
    const row = await this.repos.organization.get(orgId);
    // The actor resolver already refused a missing organisation; this is a guard.
    if (!row) throw new HttpError(404, MessageKey.HTTP_NOT_FOUND);
    return row;
  }

  async get(actor: Actor): Promise<OrganizationProfile> {
    return toProfile(await this.row(getActorOrgId(actor)));
  }

  async update(
    actor: Actor,
    body: UpdateOrganizationBody,
  ): Promise<OrganizationProfile> {
    const orgId = getActorOrgId(actor);
    const current = await this.row(orgId);
    if (
      body.logoFileId !== undefined &&
      body.logoFileId !== current.logo_file_id
    ) {
      await this.repos.files.assertUsable(
        actor,
        orgId,
        body.logoFileId,
        "ORG_LOGO",
        "org_settings.manage",
        "logoFileId",
      );
    }
    const updated = await this.repos.organization.update(orgId, {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.timezone !== undefined ? { timezone: body.timezone } : {}),
      ...(body.logoUrl !== undefined ? { logo_url: body.logoUrl } : {}),
      ...(body.logoFileId !== undefined
        ? { logo_file_id: body.logoFileId }
        : {}),
      ...(body.contactEmail !== undefined
        ? { contact_email: body.contactEmail }
        : {}),
      ...(body.contactPhone !== undefined
        ? { contact_phone: body.contactPhone }
        : {}),
      ...(body.defaultSettings !== undefined
        ? {
            default_settings: applyDefaultsPatch(
              orgDefaults(current.default_settings),
              body.defaultSettings,
            ),
          }
        : {}),
    });
    return toProfile(updated ?? current);
  }
}
