import { Inject, Injectable } from '@nestjs/common';
import { PlatformErrorCodes } from '../../../common/constants/error-codes.js';
import { AuthErrorCodes } from '../../../common/constants/error-codes.js';
import { DEVICE_PROTOCOLS, type DeviceProtocol } from '../../../common/constants/platform.constants.js';
import { paginate, parseSort } from '../../../common/dto/pagination.dto.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import { RedisService } from '../../../common/redis/redis.service.js';
import type { AllocateDevicesDto } from '../dto/allocate-devices.dto.js';
import type { CreateDeviceDto } from '../dto/create-device.dto.js';
import type { ListDevicesDto } from '../dto/list-devices.dto.js';
import { PLATFORM_STORE, type PlatformDevice, type PlatformStore } from '../persistence/platform.store.js';
import { parseDeviceImportCsv } from '../utils/device-import.util.js';
import { assertDeviceTransition, assertNotInstalled, assertValidImei } from '../utils/device.util.js';

@Injectable()
export class DevicesService {
  constructor(
    @Inject(PLATFORM_STORE) private readonly store: PlatformStore,
    private readonly redis: RedisService,
  ) {}

  async list(query: ListDevicesDto) {
    const { field, direction } = parseSort(query.sort, ['createdAt', 'imei', 'status'], 'createdAt');
    const { rows, total } = await this.store.listDevices({
      status: query.status,
      protocol: query.protocol,
      organizationId: query.organizationId,
      q: query.q,
      field,
      direction,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });
    return paginate(rows.map((row) => this.toPublic(row)), total, query);
  }

  async create(dto: CreateDeviceDto) {
    assertValidImei(dto.imei);
    if (await this.store.imeiExists(dto.imei)) {
      throw AppError.conflict(PlatformErrorCodes.DEVICE_IMEI_DUPLICATE, 'This IMEI is already registered');
    }
    const device = await this.store.createInStockDevice({
      imei: dto.imei,
      simNumber: dto.simNumber ?? null,
      protocol: dto.protocol,
      model: dto.model,
    });
    await this.markKnownImei(device.imei);
    return this.toPublic(device);
  }

  async bulkImport(csv: string) {
    const result = parseDeviceImportCsv(csv);
    const persisted = [];

    for (const row of result.rows) {
      if (await this.store.imeiExists(row.imei)) {
        result.errors.push({ row: row.row, imei: row.imei, error: 'Duplicate IMEI' });
        continue;
      }
      // Blank protocol keeps the old default (GT06N); anything else must be a known protocol.
      const requested = (row.protocol ?? '').trim().toUpperCase();
      const protocol = (requested || 'GT06N') as DeviceProtocol;
      if (!DEVICE_PROTOCOLS.includes(protocol)) {
        result.errors.push({
          row: row.row,
          imei: row.imei,
          error: `Unknown protocol "${row.protocol}". Use one of: ${DEVICE_PROTOCOLS.join(', ')}`,
        });
        continue;
      }
      const device = await this.store.createInStockDevice({
        imei: row.imei,
        simNumber: row.simNumber ?? null,
        protocol,
        model: row.model ?? 'unknown',
      });
      persisted.push({ ...row, id: device.id });
      await this.markKnownImei(device.imei);
    }

    return { rows: persisted, errors: result.errors };
  }

  async allocate(dto: AllocateDevicesDto, _actor: AuthenticatedUser) {
    const org = await this.store.findOrgById(dto.organizationId);
    if (!org) throw AppError.notFound(AuthErrorCodes.ORG_NOT_FOUND, 'Organization not found');

    let allocated = 0;
    for (const imei of dto.imeis) {
      const device = await this.store.findDeviceByImei(imei);
      if (!device) {
        throw AppError.notFound(PlatformErrorCodes.DEVICE_NOT_FOUND, `Device ${imei} was not found`);
      }
      assertDeviceTransition(device.status, 'ALLOCATED');
      await this.store.allocateDevice(device.id, org.id);
      allocated += 1;
    }

    return { allocated, organizationId: org.id };
  }

  async deallocate(id: string, _actor: AuthenticatedUser) {
    const device = await this.store.findDeviceById(id);
    if (!device) throw AppError.notFound(PlatformErrorCodes.DEVICE_NOT_FOUND, 'Device not found');
    assertNotInstalled(device.status);
    assertDeviceTransition(device.status, 'IN_STOCK');
    return this.toPublic(await this.store.returnDeviceToStock(device.id));
  }

  private async markKnownImei(imei: string) {
    try {
      await this.redis.client.set(`known:imei:${imei}`, '1');
    } catch {
      /* gateway lookup is best-effort */
    }
  }

  private toPublic(device: PlatformDevice) {
    return {
      id: device.id,
      imei: device.imei,
      simNumber: device.simNumber,
      protocol: device.protocol,
      model: device.model,
      status: device.status,
      organizationId: device.organizationId,
      createdAt: device.createdAt.toISOString(),
    };
  }
}
