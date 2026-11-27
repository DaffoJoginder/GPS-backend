import { Inject, Injectable } from '@nestjs/common';
import { PLATFORM_STORE, type PlatformStore } from '../persistence/platform.store.js';

@Injectable()
export class PlatformDashboardService {
  constructor(@Inject(PLATFORM_STORE) private readonly store: PlatformStore) {}

  async kpis() {
    const [tenants, devices] = await Promise.all([
      this.store.tenantStatusCounts(),
      this.store.deviceStatusCounts(),
    ]);

    return {
      tenantsByStatus: tenants,
      devices: {
        online: devices.INSTALLED,
        offline: devices.ALLOCATED + devices.IN_STOCK + devices.FAULTY + devices.RETIRED,
        byStatus: devices,
      },
      packetsPerMinute: 0,
    };
  }
}
