import { Inject, Injectable, Logger } from '@nestjs/common';
import { CommonErrorCodes, FleetErrorCodes, RbacErrorCodes } from '../../../common/constants/error-codes.js';
import { TenantPermissions } from '../../../common/constants/permissions.js';
import { paginate, parseSort } from '../../../common/dto/pagination.dto.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import type { TenantPersona } from '../../../common/constants/user.constants.js';
import { AbilityService } from '../../access/services/ability.service.js';
import type { AssignVehicleStaffDto } from '../dto/assign-staff.dto.js';
import type { CreateStaffDto } from '../dto/create-staff.dto.js';
import type { ListStaffDto } from '../dto/list-staff.dto.js';
import type { UpdateStaffDto } from '../dto/update-staff.dto.js';
import {
  FLEET_STORE,
  type FleetStaffProfile,
  type FleetStore,
} from '../persistence/fleet.store.js';
import { isLicenceExpired, LICENCE_EXPIRY_BLOCKS_ASSIGNMENT } from '../utils/staff-licence.util.js';
import { isOverCapacity } from '../utils/seating-capacity.util.js';
import { VehiclesService } from './vehicles.service.js';

@Injectable()
export class StaffService {
  private readonly logger = new Logger(StaffService.name);

  constructor(
    @Inject(FLEET_STORE) private readonly store: FleetStore,
    private readonly vehicles: VehiclesService,
    private readonly abilities: AbilityService,
  ) {}

  async list(query: ListStaffDto, actor: AuthenticatedUser) {
    const orgId = this.requireOrg(actor);
    const { field, direction } = parseSort(query.sort, ['name', 'createdAt'], 'name');
    if (this.canManageStaff(actor) && actor.scope === 'SCHOOL' && !actor.schoolIds.length) {
      return paginate([], 0, query);
    }

    const { rows, total } = await this.store.listStaff({
      organizationId: orgId,
      selfUserId: this.canManageStaff(actor) ? undefined : actor.userId,
      schoolIds: this.canManageStaff(actor) && actor.scope === 'SCHOOL' ? actor.schoolIds : undefined,
      role: query.role,
      search: query.q,
      sortField: field === 'name' ? 'name' : 'createdAt',
      sortDirection: direction,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });

    return paginate(rows.map((row) => this.toPublic(row)), total, query);
  }

  async detail(userId: string, actor: AuthenticatedUser) {
    this.assertCanViewStaff(userId, actor);
    const profile = await this.loadProfile(userId, actor);
    const assignments = await this.store.listAssignmentsForStaff(userId);
    return {
      ...this.toPublic(profile),
      vehicles: assignments.map((row) => ({
        vehicleId: row.vehicleId,
        registrationNumber: row.registrationNumber,
        assignmentRole: row.assignmentRole,
        validFrom: row.validFrom,
        validTo: row.validTo,
      })),
    };
  }

  async create(dto: CreateStaffDto, actor: AuthenticatedUser) {
    const orgId = this.requireOrg(actor);
    const existing = await this.store.findUserByPhone(orgId, dto.phone);
    if (existing) {
      throw AppError.conflict(CommonErrorCodes.CONFLICT, 'A user with this phone already exists');
    }

    const persona: TenantPersona = dto.role === 'DRIVER' ? 'DR' : 'AT';
    const warnings: string[] = [];
    if (dto.licenceExpiry && isLicenceExpired(dto.licenceExpiry)) {
      warnings.push('Licence expiry is in the past');
    }

    const user = await this.store.insertStaffUser({
      organizationId: orgId,
      name: dto.name.trim(),
      email: dto.email?.trim() || null,
      phone: dto.phone,
      passwordHash: null,
      status: 'ACTIVE',
      persona,
      scope: actor.scope,
      schoolIds: actor.scope === 'SCHOOL' ? actor.schoolIds : [],
    });

    await this.store.insertStaffProfile({
      userId: user.id,
      role: dto.role,
      licenceNumber: dto.licenceNumber ?? null,
      licenceExpiry: dto.licenceExpiry ? dto.licenceExpiry.slice(0, 10) : null,
      joiningDate: dto.joiningDate.slice(0, 10),
      emergencyContactName: dto.emergencyContactName ?? null,
      emergencyContactPhone: dto.emergencyContactPhone ?? null,
    });
    await this.assignSystemRole(user.id, dto.role, actor);
    await this.abilities.syncDenormalized(user.id);
    const profile = await this.store.findStaffProfile(user.id);
    return { ...this.toPublic(profile!), warnings };
  }

  async update(userId: string, dto: UpdateStaffDto, actor: AuthenticatedUser) {
    const profile = await this.loadProfile(userId, actor);
    const user = profile.user;
    if (dto.phone && dto.phone !== user.phone) {
      const clash = await this.store.findUserByPhone(user.organizationId, dto.phone);
      if (clash && clash.id !== user.id) {
        throw AppError.conflict(CommonErrorCodes.CONFLICT, 'A user with this phone already exists');
      }
    }
    const savedUser = await this.store.updateStaffUser(user.id, {
      ...(dto.name ? { name: dto.name.trim() } : {}),
      ...(dto.email !== undefined ? { email: dto.email?.trim() || null } : {}),
      ...(dto.phone && dto.phone !== user.phone ? { phone: dto.phone } : {}),
    });

    await this.store.updateStaffProfile(userId, {
      ...(dto.licenceNumber !== undefined ? { licenceNumber: dto.licenceNumber ?? null } : {}),
      ...(dto.licenceExpiry !== undefined
        ? { licenceExpiry: dto.licenceExpiry ? dto.licenceExpiry.slice(0, 10) : null }
        : {}),
      ...(dto.joiningDate ? { joiningDate: dto.joiningDate.slice(0, 10) } : {}),
      ...(dto.emergencyContactName !== undefined
        ? { emergencyContactName: dto.emergencyContactName ?? null }
        : {}),
      ...(dto.emergencyContactPhone !== undefined
        ? { emergencyContactPhone: dto.emergencyContactPhone ?? null }
        : {}),
    });
    const updated = await this.store.findStaffProfile(userId);
    return this.toPublic({ ...updated!, user: savedUser });
  }

  async getVehicleAssignments(vehicleId: string, actor: AuthenticatedUser) {
    await this.vehicles.loadVisible(vehicleId, actor);
    const rows = await this.store.listAssignmentsOnVehicle(vehicleId);
    return { assignments: rows };
  }

  async replaceVehicleAssignments(vehicleId: string, dto: AssignVehicleStaffDto, actor: AuthenticatedUser) {
    const vehicle = await this.vehicles.loadVisible(vehicleId, actor);
    const warnings: { staffUserId: string; code: string; message: string }[] = [];

    const profiles = await this.store.findStaffProfilesByUserIds(dto.assignments.map((a) => a.staffUserId));
    const byId = new Map(profiles.map((p) => [p.userId, p]));

    for (const assignment of dto.assignments) {
      const profile = byId.get(assignment.staffUserId);
      if (!profile || profile.user.organizationId !== actor.organizationId) {
        throw AppError.notFound(FleetErrorCodes.STAFF_NOT_FOUND, 'Staff member not found');
      }
      if (profile.licenceExpiry && isLicenceExpired(profile.licenceExpiry)) {
        if (LICENCE_EXPIRY_BLOCKS_ASSIGNMENT) {
          throw AppError.conflict(FleetErrorCodes.STAFF_LICENCE_EXPIRED, 'This driver\'s licence has expired');
        }
        warnings.push({
          staffUserId: assignment.staffUserId,
          code: 'LICENCE_EXPIRED',
          message: 'Licence expiry is in the past — assignment saved with a warning',
        });
      }
    }

    if (isOverCapacity(vehicle.seatingCapacity, 0)) {
      warnings.push({
        staffUserId: dto.assignments[0].staffUserId,
        code: 'OVER_CAPACITY',
        message: 'Assigned students exceed this vehicle\'s seating capacity',
      });
    }

    await this.store.replaceVehicleStaff(
      vehicleId,
      dto.assignments.map((assignment) => ({
        userId: assignment.staffUserId,
        assignmentRole: assignment.role,
        validFrom: assignment.validFrom.slice(0, 10),
        validTo: assignment.validTo ? assignment.validTo.slice(0, 10) : null,
      })),
    );
    this.logger.log(`event vehicle_staff.changed.v1 ${JSON.stringify({ vehicleId })}`);
    const current = await this.getVehicleAssignments(vehicleId, actor);
    return { ...current, warnings };
  }

  private async assignSystemRole(userId: string, role: 'DRIVER' | 'ATTENDANT', actor: AuthenticatedUser) {
    const name = role === 'DRIVER' ? 'Driver' : 'Attendant';
    await this.store.assignSystemStaffRole(
      userId,
      name,
      actor.scope,
      actor.scope === 'SCHOOL' ? actor.schoolIds : [],
    );
  }

  private async loadProfile(userId: string, actor: AuthenticatedUser) {
    const profile = await this.store.findStaffProfile(userId);
    if (!profile || profile.user.organizationId !== actor.organizationId) {
      throw AppError.notFound(FleetErrorCodes.STAFF_NOT_FOUND, 'Staff member not found');
    }
    return profile;
  }

  private toPublic(profile: FleetStaffProfile) {
    return {
      userId: profile.userId,
      name: profile.user?.name,
      email: profile.user?.email ?? null,
      phone: profile.user?.phone ?? null,
      status: profile.user?.status,
      role: profile.role,
      licenceNumber: profile.licenceNumber,
      licenceExpiry: profile.licenceExpiry,
      joiningDate: profile.joiningDate,
      emergencyContactName: profile.emergencyContactName,
      emergencyContactPhone: profile.emergencyContactPhone,
    };
  }

  private canManageStaff(actor: AuthenticatedUser) {
    return actor.permissions.includes(TenantPermissions.STAFF_MANAGE);
  }

  private assertCanViewStaff(userId: string, actor: AuthenticatedUser) {
    if (this.canManageStaff(actor) || actor.userId === userId) return;
    throw AppError.forbidden(CommonErrorCodes.PERMISSION_DENIED, 'You can only view your own profile');
  }

  private requireOrg(actor: AuthenticatedUser): string {
    if (!actor.organizationId) {
      throw AppError.forbidden(RbacErrorCodes.TENANT_ONLY, 'Tenant access only');
    }
    return actor.organizationId;
  }
}
