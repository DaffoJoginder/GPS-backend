import { Inject, Injectable, Logger } from '@nestjs/common';
import { DEFAULT_OVERSPEED_LIMIT_KMH } from '../../../common/constants/school.constants.js';
import { RbacErrorCodes } from '../../../common/constants/error-codes.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import type { UpdateOrganizationProfileDto } from '../dto/update-organization-profile.dto.js';
import {
  SCHOOLS_STORE,
  type SchoolsOrganization,
  type SchoolsStore,
} from '../persistence/schools.store.js';
import type { SchoolSettings } from '../utils/settings.util.js';

const FALLBACK_DEFAULTS: Required<SchoolSettings> = {
  overspeedLimitKmh: DEFAULT_OVERSPEED_LIMIT_KMH,
  notificationDefaults: { emailEnabled: true, smsEnabled: true, pushEnabled: true },
  showDriverPhone: false,
};

/** SCH-06 — organization profile, branding, and the defaults schools can override. */
@Injectable()
export class OrganizationProfileService {
  private readonly logger = new Logger(OrganizationProfileService.name);

  constructor(@Inject(SCHOOLS_STORE) private readonly store: SchoolsStore) {}

  async get(actor: AuthenticatedUser) {
    const org = await this.load(actor);
    return this.toPublic(org);
  }

  async update(dto: UpdateOrganizationProfileDto, actor: AuthenticatedUser) {
    const org = await this.load(actor);
    const saved = await this.store.updateOrganization(org.id, {
      ...(dto.name ? { name: dto.name.trim() } : {}),
      ...(dto.logoUrl !== undefined ? { logoUrl: dto.logoUrl || null } : {}),
      ...(dto.contactEmail !== undefined ? { contactEmail: dto.contactEmail || null } : {}),
      ...(dto.contactPhone !== undefined ? { contactPhone: dto.contactPhone || null } : {}),
      ...(dto.defaultSettings
        ? {
            defaultSettings: {
              ...org.defaultSettings,
              ...dto.defaultSettings,
              notificationDefaults: {
                ...FALLBACK_DEFAULTS.notificationDefaults,
                ...org.defaultSettings?.notificationDefaults,
                ...dto.defaultSettings.notificationDefaults,
              },
            },
          }
        : {}),
    });
    this.logger.log(`event organization.updated.v1 ${JSON.stringify({ organizationId: saved.id })}`);
    return this.toPublic(saved);
  }

  private async load(actor: AuthenticatedUser) {
    if (!actor.organizationId) {
      throw AppError.forbidden(RbacErrorCodes.TENANT_ONLY, 'Tenant access only');
    }
    return this.store.findOrganizationByIdOrFail(actor.organizationId);
  }

  private toPublic(org: SchoolsOrganization) {
    return {
      id: org.id,
      name: org.name,
      slug: org.slug,
      logoUrl: org.logoUrl,
      contactEmail: org.contactEmail,
      contactPhone: org.contactPhone,
      smsCreditsRemaining: org.smsCreditsRemaining ?? 0,
      defaultSettings: {
        overspeedLimitKmh: org.defaultSettings?.overspeedLimitKmh ?? FALLBACK_DEFAULTS.overspeedLimitKmh,
        notificationDefaults: {
          ...FALLBACK_DEFAULTS.notificationDefaults,
          ...org.defaultSettings?.notificationDefaults,
        },
        showDriverPhone: org.defaultSettings?.showDriverPhone === true,
      },
    };
  }
}
