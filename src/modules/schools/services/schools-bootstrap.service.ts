import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DEFAULT_OVERSPEED_LIMIT_KMH } from '../../../common/constants/school.constants.js';
import { isDemoSeedEnabled } from '../../../common/utils/demo-seed.util.js';
import { logSeed } from '../../../common/utils/dev-log.util.js';
import { SCHOOLS_STORE, type SchoolsStore } from '../persistence/schools.store.js';

const SCHOOL_A_ID = '7f3d2a1b-9c8e-4d6f-b012-345678901234';

@Injectable()
export class SchoolsBootstrapService implements OnModuleInit {
  private readonly logger = new Logger(SchoolsBootstrapService.name);

  constructor(@Inject(SCHOOLS_STORE) private readonly store: SchoolsStore) {}

  async onModuleInit() {
    if (!isDemoSeedEnabled()) return;
    const org = await this.store.findOrganizationBySlug('dps');
    if (org && !org.defaultSettings) {
      await this.store.updateOrganization(org.id, {
        defaultSettings: {
          overspeedLimitKmh: DEFAULT_OVERSPEED_LIMIT_KMH,
          notificationDefaults: { emailEnabled: true, smsEnabled: true, pushEnabled: true },
        },
      });
    }

    const schoolA = await this.store.findSchoolById(SCHOOL_A_ID);
    if (schoolA && schoolA.routes === 0) {
      await this.store.updateSchool(schoolA.id, {
        vehicles: 3,
        routes: 2,
        students: 120,
        contacts: { name: 'Campus Office', email: 'north@dps.edu', phone: '+911123456789' },
        settings: { overspeedLimitKmh: 50 },
      });
    }

    logSeed(this.logger, 'Seeded demo School A resource counts');
  }
}
