import { Inject, Injectable } from '@nestjs/common';
import { RbacErrorCodes, SchoolErrorCodes, TransportErrorCodes } from '../../../common/constants/error-codes.js';
import { paginate, parseSort } from '../../../common/dto/pagination.dto.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import { assertSchoolAccessible } from '../../access/utils/scope.util.js';
import type { CreateStopDto } from '../dto/create-stop.dto.js';
import type { ListStopsDto } from '../dto/list-stops.dto.js';
import type { UpdateStopDto } from '../dto/update-stop.dto.js';
import {
  TRANSPORT_STORE,
  type TransportSchool,
  type TransportStop,
  type TransportStore,
} from '../persistence/transport.store.js';
import { assertValidGeofenceRadius } from '../utils/stop.util.js';

@Injectable()
export class StopsService {
  constructor(@Inject(TRANSPORT_STORE) private readonly store: TransportStore) {}

  async list(query: ListStopsDto, actor: AuthenticatedUser) {
    const orgId = this.requireOrg(actor);
    const { field, direction } = parseSort(query.sort, ['name', 'createdAt'], 'name');
    if (actor.scope === 'SCHOOL' && !actor.schoolIds.length) return paginate([], 0, query);
    if (query.schoolId) assertSchoolAccessible(actor, query.schoolId);

    const { rows, total } = await this.store.listStops({
      organizationId: orgId,
      schoolIds: actor.scope === 'SCHOOL' && !query.schoolId ? actor.schoolIds : undefined,
      schoolId: query.schoolId,
      search: query.q,
      bounds:
        query.minLat !== undefined && query.maxLat !== undefined && query.minLng !== undefined && query.maxLng !== undefined
          ? { minLat: query.minLat, maxLat: query.maxLat, minLng: query.minLng, maxLng: query.maxLng }
          : undefined,
      sortField: field === 'name' ? 'name' : 'createdAt',
      sortDirection: direction,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });
    return paginate(rows.map((row) => this.toPublic(row)), total, query);
  }

  async detail(id: string, actor: AuthenticatedUser) {
    return this.toPublic(await this.loadVisible(id, actor));
  }

  async create(dto: CreateStopDto, actor: AuthenticatedUser) {
    assertValidGeofenceRadius(dto.radiusMeters);
    const school = await this.loadSchool(dto.schoolId, actor);
    const stop = await this.store.insertStop({
      organizationId: school.organizationId,
      schoolId: school.id,
      name: dto.name.trim(),
      landmark: dto.landmark?.trim() || null,
      latitude: dto.latitude,
      longitude: dto.longitude,
      radiusMeters: dto.radiusMeters,
      kind: 'STOP',
    });
    return this.toPublic(stop);
  }

  async update(id: string, dto: UpdateStopDto, actor: AuthenticatedUser) {
    const stop = await this.loadVisible(id, actor);
    if (stop.kind === 'SCHOOL') {
      throw AppError.conflict(TransportErrorCodes.STOP_NOT_FOUND, 'The school campus pin is managed with the school location');
    }
    if (dto.radiusMeters !== undefined) assertValidGeofenceRadius(dto.radiusMeters);
    let schoolId = stop.schoolId;
    if (dto.schoolId && dto.schoolId !== stop.schoolId) {
      const school = await this.loadSchool(dto.schoolId, actor);
      schoolId = school.id;
    }
    const saved = await this.store.updateStop(stop.id, {
      ...(dto.name ? { name: dto.name.trim() } : {}),
      ...(dto.landmark !== undefined ? { landmark: dto.landmark?.trim() || null } : {}),
      ...(dto.latitude !== undefined ? { latitude: dto.latitude } : {}),
      ...(dto.longitude !== undefined ? { longitude: dto.longitude } : {}),
      ...(dto.radiusMeters !== undefined ? { radiusMeters: dto.radiusMeters } : {}),
      ...(dto.schoolId && dto.schoolId !== stop.schoolId ? { schoolId } : {}),
    });
    return this.toPublic(saved);
  }

  async remove(id: string, actor: AuthenticatedUser): Promise<void> {
    const stop = await this.loadVisible(id, actor);
    if (stop.kind === 'SCHOOL') {
      throw AppError.conflict(TransportErrorCodes.STOP_NOT_FOUND, 'The school campus pin cannot be deleted');
    }
    if (await this.store.isStopOnAnyRoute(stop.id)) {
      throw AppError.conflict(TransportErrorCodes.ROUTE_STOP_SEQUENCE_INVALID, 'Remove this stop from its routes first');
    }
    await this.store.deleteStop(stop.id);
  }

  async ensureSchoolAnchor(school: TransportSchool) {
    let anchor = await this.store.findSchoolAnchor(school.id);
    if (!anchor) {
      anchor = await this.store.insertStop({
        organizationId: school.organizationId,
        schoolId: school.id,
        name: `${school.name} campus`,
        landmark: school.address || null,
        latitude: school.latitude ?? 28.6139,
        longitude: school.longitude ?? 77.209,
        radiusMeters: 100,
        kind: 'SCHOOL',
      });
    } else if (school.latitude != null && school.longitude != null) {
      if (anchor.latitude !== school.latitude || anchor.longitude !== school.longitude) {
        anchor = await this.store.updateStop(anchor.id, {
          latitude: school.latitude,
          longitude: school.longitude,
        });
      }
    }
    return anchor;
  }

  async loadVisible(id: string, actor: AuthenticatedUser) {
    const stop = await this.store.findStopById(id);
    if (!stop || stop.organizationId !== actor.organizationId) {
      throw AppError.notFound(TransportErrorCodes.STOP_NOT_FOUND, 'Stop not found');
    }
    assertSchoolAccessible(actor, stop.schoolId);
    return stop;
  }

  async loadMany(ids: string[], schoolId: string, actor: AuthenticatedUser) {
    if (!ids.length) return [];
    const rows = await this.store.findStopsByIds(ids);
    if (rows.length !== ids.length) {
      throw AppError.notFound(TransportErrorCodes.STOP_NOT_FOUND, 'Stop not found');
    }
    for (const row of rows) {
      if (row.organizationId !== actor.organizationId || row.schoolId !== schoolId) {
        throw AppError.notFound(TransportErrorCodes.STOP_NOT_FOUND, 'Stop not found');
      }
    }
    return rows;
  }

  private async loadSchool(schoolId: string, actor: AuthenticatedUser) {
    assertSchoolAccessible(actor, schoolId);
    const school = await this.store.findSchoolInOrg(schoolId, actor.organizationId);
    if (!school) throw AppError.notFound(SchoolErrorCodes.SCHOOL_NOT_FOUND, 'School not found');
    return school;
  }

  private toPublic(stop: TransportStop) {
    return {
      id: stop.id,
      schoolId: stop.schoolId,
      name: stop.name,
      landmark: stop.landmark,
      latitude: stop.latitude,
      longitude: stop.longitude,
      radiusMeters: stop.radiusMeters,
      kind: stop.kind,
    };
  }

  private requireOrg(actor: AuthenticatedUser): string {
    if (!actor.organizationId) throw AppError.forbidden(RbacErrorCodes.TENANT_ONLY, 'Tenant access only');
    return actor.organizationId;
  }
}
