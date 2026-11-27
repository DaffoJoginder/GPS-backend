import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PlatformPermissions, TenantPermissions } from '../../../common/constants/permissions.js';
import { INVITE_TOKEN_TTL_DAYS } from '../../../common/constants/user.constants.js';
import { randomToken, sha256 } from '../../../common/utils/crypto.util.js';
import { modulesForIndustry } from '../../../common/constants/industry.constants.js';
import { isDemoSeedEnabled } from '../../../common/utils/demo-seed.util.js';
import { logSeed } from '../../../common/utils/dev-log.util.js';
import { AUTH_STORE, type AuthStore } from '../persistence/auth.store.js';
import { MessagingService } from './messaging.service.js';
import { PasswordService } from './password.service.js';

const DEMO_PASSWORD = 'Sch00lBus!';

@Injectable()
export class AuthBootstrapService implements OnModuleInit {
  private readonly logger = new Logger(AuthBootstrapService.name);

  constructor(
    @Inject(AUTH_STORE) private readonly store: AuthStore,
    private readonly passwords: PasswordService,
    private readonly messaging: MessagingService,
    private readonly config: ConfigService,
  ) {}

  async onModuleInit() {
    await this.ensureDefaultPlan();
    await this.ensurePlatformSuperAdmin();
    if (!isDemoSeedEnabled()) return;
    const existing = await this.store.countOrganizations();
    if (existing > 0) return;

    const passwordHash = await this.passwords.hash(DEMO_PASSWORD);
    const org = await this.store.createOrganization({
      slug: 'dps',
      name: 'Delhi Public School',
      industry: 'SCHOOL',
      enabledModules: modulesForIndustry('SCHOOL'),
      status: 'ACTIVE',
      contactEmail: 'ops@dps.edu',
      contactPhone: null,
      statusReason: null,
      logoUrl: null,
    });

    await this.store.createTenantUser({
      organizationId: org.id,
      name: 'Priya Raman',
      email: 'priya@dps.edu',
      phone: '+919811111111',
      passwordHash,
      status: 'ACTIVE',
      persona: 'OA',
      scope: 'ORG',
      schoolIds: [],
      permissions: Object.values(TenantPermissions),
      tokenVersion: 0,
    });

    await this.store.createTenantUser({
      organizationId: org.id,
      name: 'Asha Parent',
      email: null,
      phone: '+919812345678',
      passwordHash: null,
      status: 'ACTIVE',
      persona: 'rider',
      scope: 'ORG',
      schoolIds: [],
      permissions: [TenantPermissions.TRACKING_LIVE],
      tokenVersion: 0,
    });

    const inviteToken = randomToken();
    await this.store.createTenantUser({
      organizationId: org.id,
      name: 'Kabir Singh',
      email: 'kabir@dps.edu',
      phone: null,
      passwordHash: null,
      status: 'INVITED',
      persona: 'site_admin',
      scope: 'SCHOOL',
      schoolIds: [],
      permissions: [
        TenantPermissions.STUDENT_VIEW,
        TenantPermissions.ROUTE_VIEW,
        TenantPermissions.TRACKING_LIVE,
        TenantPermissions.REPORT_VIEW,
      ],
      tokenVersion: 0,
      inviteTokenHash: sha256(inviteToken),
      inviteExpiresAt: new Date(Date.now() + INVITE_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000),
    });

    await this.store.createPlatformUser({
      name: 'Ops Admin',
      email: 'ops@yourapp.com',
      passwordHash,
      status: 'ACTIVE',
      role: 'SA',
      permissions: Object.values(PlatformPermissions),
      tokenVersion: 0,
    });

    const growth = await this.store.findPlanByName('Growth');
    if (growth) {
      await this.store.createTrialSubscription({
        organizationId: org.id,
        planId: growth.id,
        startDate: new Date().toISOString().slice(0, 10),
      });
    }

    logSeed(this.logger, 'Seeded demo auth users (password Sch00lBus! unless noted)');
    logSeed(this.logger, '  tenant   priya@dps.edu / Sch00lBus!  org=dps');
    logSeed(this.logger, '  parent   +919812345678  (OTP only)');
    logSeed(this.logger, '  platform ops@yourapp.com / Sch00lBus!');
    this.messaging.sendInvite('kabir@dps.edu', inviteToken);
  }

  private async ensureDefaultPlan() {
    if ((await this.store.countPlans()) > 0) return;
    const plan = await this.store.createPlan({
      name: 'Growth',
      limits: { schools: 5, vehicles: 50, students: 3000, users: 40, smsCredits: 5000, retentionDays: 365 },
      featureKeys: ['LIVE_TRACKING', 'ATTENDANCE', 'ALERTS'],
      isActive: true,
    });
    const org = await this.store.findOrganizationBySlug('dps');
    if (org && (await this.store.countSubscriptionsForOrg(org.id)) === 0) {
      await this.store.createTrialSubscription({
        organizationId: org.id,
        planId: plan.id,
        startDate: new Date().toISOString().slice(0, 10),
      });
    }
    logSeed(this.logger, 'Seeded default Growth plan');
  }

  private async ensurePlatformSuperAdmin() {
    const email = (this.config.get<string>('platformSuperadmin.email') ?? '').trim().toLowerCase();
    const password = this.config.get<string>('platformSuperadmin.password') ?? '';
    const name = this.config.get<string>('platformSuperadmin.name') ?? 'SuperAdmin';
    if (!email || !password) {
      this.logger.warn('PLATFORM_SUPERADMIN_EMAIL / PLATFORM_SUPERADMIN_PASSWORD not set — skipping SuperAdmin');
      return;
    }

    const passwordHash = await this.passwords.hash(password);
    const existing = await this.store.findPlatformUserByEmail(email);
    if (existing) {
      await this.store.updatePlatformSuperAdmin(existing.id, {
        name,
        passwordHash,
        permissions: Object.values(PlatformPermissions),
      });
      logSeed(this.logger, `Updated platform SuperAdmin ${email}`);
      return;
    }

    await this.store.createPlatformUser({
      name,
      email,
      passwordHash,
      status: 'ACTIVE',
      role: 'SA',
      permissions: Object.values(PlatformPermissions),
      tokenVersion: 0,
    });
    logSeed(this.logger, `Created platform SuperAdmin ${email}`);
  }
}
