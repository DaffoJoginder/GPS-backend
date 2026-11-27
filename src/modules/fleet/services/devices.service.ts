import { Inject, Injectable, Logger } from '@nestjs/common';
import { FleetErrorCodes, RbacErrorCodes } from '../../../common/constants/error-codes.js';
import { paginate, parseSort } from '../../../common/dto/pagination.dto.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import { RedisService } from '../../../common/redis/redis.service.js';
import { assertDeviceInstallable, assertDeviceInstalledOnVehicle } from '../utils/device-install.util.js';
import type { InstallDeviceDto } from '../dto/install-device.dto.js';
import type { ListTenantDevicesDto } from '../dto/list-devices.dto.js';
import { FLEET_STORE, type FleetStore } from '../persistence/fleet.store.js';
import { VehiclesService } from './vehicles.service.js';

const ONLINE_WINDOW_MS = 120_000;
const imeiVehicleKey = (imei: string) => `imei:vehicle:${imei}`;

@Injectable()
export class TenantDevicesService {
  private readonly logger = new Logger(TenantDevicesService.name);

  constructor(
    @Inject(FLEET_STORE) private readonly store: FleetStore,
    private readonly vehicles: VehiclesService,
    private readonly redis: RedisService,
  ) {}

  async list(query: ListTenantDevicesDto, actor: AuthenticatedUser) {
    const orgId = actor.organizationId;
    if (!orgId) throw AppError.forbidden(RbacErrorCodes.TENANT_ONLY, 'Tenant access only');

    const { field, direction } = parseSort(query.sort, ['imei', 'status', 'createdAt'], 'createdAt');
    const { rows, total } = await this.store.listDevices({
      organizationId: orgId,
      imeiContains: query.q,
      sortField: field,
      sortDirection: direction,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });

    const data = [];
    for (const device of rows) {
      const install = await this.store.findActiveInstallWithVehicle(device.id);
      const lastSeenAt = await this.lastSeen(device.imei);
      data.push({
        id: device.id,
        imei: device.imei,
        model: device.model,
        protocol: device.protocol,
        status: device.status,
        online: lastSeenAt ? Date.now() - Date.parse(lastSeenAt) < ONLINE_WINDOW_MS : false,
        lastSeenAt,
        vehicle: install
          ? { id: install.vehicleId, registrationNumber: install.registrationNumber }
          : null,
      });
    }
    return paginate(data, total, query);
  }

  async install(vehicleId: string, dto: InstallDeviceDto, actor: AuthenticatedUser) {
    const vehicle = await this.vehicles.loadVisible(vehicleId, actor);
    const device = await this.store.findDeviceById(dto.deviceId);
    if (!device || device.organizationId !== actor.organizationId) {
      throw AppError.conflict(FleetErrorCodes.DEVICE_NOT_ALLOCATED_TO_ORG, 'This device is not allocated to your organization');
    }
    assertDeviceInstallable(device.status);

    const result = await this.store.installDeviceOnVehicle(vehicle.id, device.id);
    if (result.evictedDeviceId) {
      this.logger.log(`event device.removed.v1 ${JSON.stringify({ vehicleId: vehicle.id, deviceId: result.evictedDeviceId })}`);
    }
    if (result.evictedImei) await this.clearImeiCache(result.evictedImei);
    await this.setImeiCache(result.imei, vehicle.id);
    this.logger.log(`event device.installed.v1 ${JSON.stringify({ vehicleId: vehicle.id, deviceId: result.deviceId })}`);
    return { vehicleId: vehicle.id, deviceId: result.deviceId, installedAt: result.installedAt.toISOString() };
  }

  async remove(vehicleId: string, actor: AuthenticatedUser): Promise<void> {
    const vehicle = await this.vehicles.loadVisible(vehicleId, actor);
    const current = await this.store.findOpenInstallOnVehicle(vehicle.id);
    assertDeviceInstalledOnVehicle(current?.vehicleId ?? null, vehicle.id);
    if (!current?.imei) {
      throw AppError.conflict(FleetErrorCodes.DEVICE_NOT_INSTALLED_ON_VEHICLE, 'This device is not installed on this vehicle');
    }

    const imei = current.imei;
    const deviceId = current.deviceId;
    await this.store.uninstallDeviceFromVehicle(current.id, deviceId);
    await this.clearImeiCache(imei);
    this.logger.log(`event device.removed.v1 ${JSON.stringify({ vehicleId: vehicle.id, deviceId })}`);
  }

  async history(vehicleId: string, actor: AuthenticatedUser) {
    await this.vehicles.loadVisible(vehicleId, actor);
    const rows = await this.store.listInstallHistory(vehicleId);
    return {
      data: rows.map((row) => ({
        deviceId: row.deviceId,
        imei: row.imei,
        installedAt: row.installedAt.toISOString(),
        removedAt: row.removedAt ? row.removedAt.toISOString() : null,
      })),
    };
  }

  private async setImeiCache(imei: string, vehicleId: string) {
    try {
      await this.redis.client.set(imeiVehicleKey(imei), vehicleId);
      await this.redis.client.set(`known:imei:${imei}`, '1');
    } catch (error) {
      this.logger.warn(`imei cache write failed: ${(error as Error).message}`);
    }
  }

  private async clearImeiCache(imei: string) {
    try {
      await this.redis.client.del(imeiVehicleKey(imei));
    } catch (error) {
      this.logger.warn(`imei cache delete failed: ${(error as Error).message}`);
    }
  }

  private async lastSeen(imei: string): Promise<string | null> {
    try {
      const raw = await this.redis.client.get(`device:last_seen:${imei}`);
      if (!raw) return null;
      const asNumber = Number(raw);
      return Number.isFinite(asNumber) ? new Date(asNumber).toISOString() : raw;
    } catch {
      return null;
    }
  }
}
