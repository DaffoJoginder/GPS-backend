import { Inject, Injectable, Logger } from '@nestjs/common';
import { FleetErrorCodes, RbacErrorCodes, SchoolErrorCodes } from '../../../common/constants/error-codes.js';
import { paginate, parseSort } from '../../../common/dto/pagination.dto.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import { RedisService } from '../../../common/redis/redis.service.js';
import { assertSchoolAccessible } from '../../access/utils/scope.util.js';
import type { CreateVehicleDto } from '../dto/create-vehicle.dto.js';
import type { ListVehiclesDto } from '../dto/list-vehicles.dto.js';
import type { UpdateVehicleDto } from '../dto/update-vehicle.dto.js';
import {
  FLEET_STORE,
  type FleetVehicle,
  type FleetStore,
} from '../persistence/fleet.store.js';
import { normalizeRegistrationNumber } from '../utils/registration.util.js';

const ONLINE_WINDOW_MS = 120_000;

@Injectable()
export class VehiclesService {
  private readonly logger = new Logger(VehiclesService.name);

  constructor(
    @Inject(FLEET_STORE) private readonly store: FleetStore,
    private readonly redis: RedisService,
  ) {}

  async list(query: ListVehiclesDto, actor: AuthenticatedUser) {
    const orgId = this.requireOrg(actor);
    const { field, direction } = parseSort(query.sort, ['registrationNumber', 'createdAt', 'status'], 'createdAt');
    if (actor.scope === 'SCHOOL' && !actor.schoolIds.length) return paginate([], 0, query);
    if (query.schoolId) assertSchoolAccessible(actor, query.schoolId);

    const { rows, total } = await this.store.listVehicles({
      organizationId: orgId,
      status: query.status,
      registrationContains: query.q ? normalizeRegistrationNumber(query.q) : undefined,
      schoolIds: actor.scope === 'SCHOOL' && !query.schoolId ? actor.schoolIds : undefined,
      schoolId: query.schoolId,
      sortField: field,
      sortDirection: direction,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });

    const extras = await this.loadExtras(rows.map((r) => r.id));
    return paginate(
      rows.map((row) => this.toListItem(row, extras.get(row.id))),
      total,
      query,
    );
  }

  async detail(id: string, actor: AuthenticatedUser) {
    const vehicle = await this.loadVisible(id, actor);
    const extras = await this.loadExtras([vehicle.id]);
    const extra = extras.get(vehicle.id);
    return {
      ...this.toListItem(vehicle, extra),
      make: vehicle.make,
      model: vehicle.model,
      year: vehicle.year,
      colour: vehicle.colour,
      fuel: vehicle.fuel,
      overspeedLimitKmh: vehicle.overspeedLimitKmh,
      seatingCapacity: vehicle.seatingCapacity,
      schoolId: vehicle.schoolId,
      live: extra?.device
        ? { online: extra.device.online, lastSeenAt: extra.device.lastSeenAt }
        : { online: false, lastSeenAt: null },
      currentRoute: null,
      todayTrips: [],
      staff: extra?.staff ?? [],
      createdAt: vehicle.createdAt,
    };
  }

  async create(dto: CreateVehicleDto, actor: AuthenticatedUser) {
    const orgId = this.requireOrg(actor);
    const registrationNumber = normalizeRegistrationNumber(dto.registrationNumber);
    const schoolId = await this.resolveSchoolId(dto.schoolId, actor);

    await this.assertWithinPlan(orgId);
    if (await this.store.hasRegistration(orgId, registrationNumber)) {
      throw AppError.conflict(FleetErrorCodes.REGISTRATION_NUMBER_TAKEN, 'A vehicle with this registration number already exists');
    }

    const vehicle = await this.store.insertVehicle({
      organizationId: orgId,
      schoolId,
      registrationNumber,
      type: dto.type.trim().toUpperCase(),
      make: dto.make?.trim() || null,
      model: dto.model?.trim() || null,
      year: dto.year ?? null,
      seatingCapacity: dto.seatingCapacity,
      colour: dto.colour?.trim() || null,
      fuel: dto.fuel?.trim() || null,
      overspeedLimitKmh: dto.overspeedLimitKmh ?? null,
      status: dto.status ?? 'ACTIVE',
    });
    if (schoolId) await this.store.syncSchoolVehicleCount(schoolId);
    this.logger.log(`event vehicle.created.v1 ${JSON.stringify({ vehicleId: vehicle.id })}`);
    return this.detail(vehicle.id, actor);
  }

  async update(id: string, dto: UpdateVehicleDto, actor: AuthenticatedUser) {
    const vehicle = await this.loadVisible(id, actor);
    let nextSchoolId = vehicle.schoolId;
    if (dto.schoolId !== undefined) {
      nextSchoolId = await this.resolveSchoolId(dto.schoolId, actor);
    }
    await this.store.updateVehicle(vehicle.id, {
      ...(dto.type ? { type: dto.type.trim().toUpperCase() } : {}),
      ...(dto.make !== undefined ? { make: dto.make?.trim() || null } : {}),
      ...(dto.model !== undefined ? { model: dto.model?.trim() || null } : {}),
      ...(dto.year !== undefined ? { year: dto.year ?? null } : {}),
      ...(dto.seatingCapacity !== undefined ? { seatingCapacity: dto.seatingCapacity } : {}),
      ...(dto.colour !== undefined ? { colour: dto.colour?.trim() || null } : {}),
      ...(dto.fuel !== undefined ? { fuel: dto.fuel?.trim() || null } : {}),
      ...(dto.overspeedLimitKmh !== undefined ? { overspeedLimitKmh: dto.overspeedLimitKmh ?? null } : {}),
      ...(dto.status ? { status: dto.status } : {}),
      ...(dto.schoolId !== undefined ? { schoolId: nextSchoolId } : {}),
    });
    if (dto.schoolId !== undefined && vehicle.schoolId !== nextSchoolId) {
      if (vehicle.schoolId) await this.store.syncSchoolVehicleCount(vehicle.schoolId);
      if (nextSchoolId) await this.store.syncSchoolVehicleCount(nextSchoolId);
    }
    this.logger.log(`event vehicle.updated.v1 ${JSON.stringify({ vehicleId: vehicle.id })}`);
    return this.detail(vehicle.id, actor);
  }

  async remove(id: string, actor: AuthenticatedUser): Promise<void> {
    const vehicle = await this.loadVisible(id, actor);
    const installed = await this.store.findOpenInstallOnVehicle(vehicle.id);
    if (installed) {
      throw AppError.conflict(FleetErrorCodes.VEHICLE_HAS_DEVICE, 'Uninstall the GPS device before deleting this vehicle');
    }
    if ((vehicle.routes ?? 0) > 0) {
      throw AppError.conflict(FleetErrorCodes.VEHICLE_HAS_ACTIVE_ROUTES, 'This vehicle is assigned to active routes');
    }
    const schoolId = vehicle.schoolId;
    await this.store.deleteVehicle(vehicle.id);
    if (schoolId) await this.store.syncSchoolVehicleCount(schoolId);
  }

  async loadVisible(id: string, actor: AuthenticatedUser) {
    const vehicle = await this.store.findVehicleById(id);
    if (!vehicle || vehicle.organizationId !== actor.organizationId) {
      throw AppError.notFound(FleetErrorCodes.VEHICLE_NOT_FOUND, 'Vehicle not found');
    }
    if (vehicle.schoolId) assertSchoolAccessible(actor, vehicle.schoolId);
    else if (actor.scope === 'SCHOOL') {
      throw AppError.forbidden(RbacErrorCodes.SCOPE_OUT_OF_BOUNDS, 'You cannot access this vehicle');
    }
    return vehicle;
  }

  private async resolveSchoolId(schoolId: string | undefined, actor: AuthenticatedUser): Promise<string | null> {
    if (actor.scope === 'SCHOOL') {
      const id = schoolId ?? actor.schoolIds[0];
      if (!id) throw AppError.badRequest(SchoolErrorCodes.SCHOOL_NOT_FOUND, 'School is required');
      assertSchoolAccessible(actor, id);
      return id;
    }
    if (!schoolId) return null;
    const school = await this.store.findSchoolInOrg(schoolId, actor.organizationId!);
    if (!school) throw AppError.notFound(SchoolErrorCodes.SCHOOL_NOT_FOUND, 'School not found');
    return school.id;
  }

  private async assertWithinPlan(organizationId: string) {
    const current = await this.store.countVehiclesInOrg(organizationId);
    const limit = (await this.store.findVehiclePlanLimit(organizationId)) ?? Number.MAX_SAFE_INTEGER;
    if (current >= limit) {
      throw AppError.forbidden(
        FleetErrorCodes.VEHICLE_LIMIT_REACHED,
        `This organization's plan allows up to ${limit} vehicles. Upgrade your plan to add more.`,
        { limit, current },
      );
    }
  }

  private async loadExtras(vehicleIds: string[]) {
    const map = new Map<
      string,
      {
        device: { id: string; imei: string; online: boolean; lastSeenAt: string | null } | null;
        driver: { id: string; name: string } | null;
        staff: { userId: string; name: string; assignmentRole: string; validFrom: string; validTo: string | null }[];
      }
    >();
    if (!vehicleIds.length) return map;

    const [installs, assignments] = await Promise.all([
      this.store.listActiveInstallsForVehicles(vehicleIds),
      this.store.listStaffOnVehicles(vehicleIds),
    ]);

    for (const id of vehicleIds) {
      map.set(id, { device: null, driver: null, staff: [] });
    }

    for (const row of installs) {
      const extra = map.get(row.vehicleId);
      if (!extra) continue;
      const lastSeenAt = await this.lastSeen(row.imei);
      extra.device = {
        id: row.deviceId,
        imei: row.imei,
        online: lastSeenAt ? Date.now() - Date.parse(lastSeenAt) < ONLINE_WINDOW_MS : false,
        lastSeenAt,
      };
    }

    for (const row of assignments) {
      const extra = map.get(row.vehicleId);
      if (!extra) continue;
      extra.staff.push({
        userId: row.userId,
        name: row.name,
        assignmentRole: row.assignmentRole,
        validFrom: row.validFrom,
        validTo: row.validTo,
      });
      if (row.assignmentRole === 'PRIMARY' && !extra.driver) {
        extra.driver = { id: row.userId, name: row.name };
      }
    }
    return map;
  }

  private async lastSeen(imei?: string): Promise<string | null> {
    if (!imei) return null;
    try {
      const raw = await this.redis.client.get(`device:last_seen:${imei}`);
      if (!raw) return null;
      const asNumber = Number(raw);
      return Number.isFinite(asNumber) ? new Date(asNumber).toISOString() : raw;
    } catch {
      return null;
    }
  }

  private toListItem(
    vehicle: FleetVehicle,
    extra?: {
      device: { id: string; imei: string; online: boolean; lastSeenAt: string | null } | null;
      driver: { id: string; name: string } | null;
      staff: unknown[];
    },
  ) {
    return {
      id: vehicle.id,
      registrationNumber: vehicle.registrationNumber,
      type: vehicle.type,
      status: vehicle.status,
      schoolId: vehicle.schoolId,
      seatingCapacity: vehicle.seatingCapacity,
      routes: vehicle.routes ?? 0,
      device: extra?.device ?? null,
      driver: extra?.driver ?? null,
    };
  }

  private requireOrg(actor: AuthenticatedUser): string {
    if (!actor.organizationId) {
      throw AppError.forbidden(RbacErrorCodes.TENANT_ONLY, 'Tenant access only');
    }
    return actor.organizationId;
  }
}
