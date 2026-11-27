import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { isDemoSeedEnabled } from '../../common/utils/demo-seed.util.js';
import { logSeed } from '../../common/utils/dev-log.util.js';
import { RedisService } from '../../common/redis/redis.service.js';
import { TELEMETRY_STORE, type TelemetryStore } from './persistence/telemetry.store.js';

@Injectable()
export class TelemetryBootstrapService implements OnModuleInit {
  private readonly logger = new Logger(TelemetryBootstrapService.name);

  constructor(
    @Inject(TELEMETRY_STORE) private readonly store: TelemetryStore,
    private readonly redis: RedisService,
  ) {}

  async onModuleInit() {
    if (!isDemoSeedEnabled()) return;
    await this.ensureSecondDemoInstall();
    logSeed(this.logger, 'Ensured demo tracking install');
  }

  /** Simulator's second fleet IMEI is allocated but not installed by fleet bootstrap. */
  private async ensureSecondDemoInstall() {
    const device = await this.store.findDeviceByImei('490154203237518');
    const vehicle = await this.store.findVehicleByRegistration('DL1PC1234');
    if (!device || !vehicle) return;

    const existing = await this.store.findActiveInstallByDevice(device.id);
    if (existing) {
      await this.redis.client.set(`imei:vehicle:${device.imei}`, existing.vehicleId);
      await this.redis.client.set(`known:imei:${device.imei}`, '1');
      return;
    }

    await this.store.createInstall(vehicle.id, device.id);
    await this.store.markDeviceInstalled(device.id);
    await this.redis.client.set(`imei:vehicle:${device.imei}`, vehicle.id);
    await this.redis.client.set(`known:imei:${device.imei}`, '1');
  }
}
