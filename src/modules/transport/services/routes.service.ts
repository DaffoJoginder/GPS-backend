import { Inject, Injectable } from '@nestjs/common';
import { CommonErrorCodes, RbacErrorCodes, SchoolErrorCodes, TransportErrorCodes } from '../../../common/constants/error-codes.js';
import { paginate, parseSort } from '../../../common/dto/pagination.dto.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import { isOverCapacity } from '../../fleet/utils/seating-capacity.util.js';
import { assertSchoolAccessible } from '../../access/utils/scope.util.js';
import type { CreateRouteDto } from '../dto/create-route.dto.js';
import type { ListRoutesDto } from '../dto/list-routes.dto.js';
import type { ReplaceRouteStopsDto } from '../dto/replace-route-stops.dto.js';
import type { UpdateRouteDto } from '../dto/update-route.dto.js';
import {
  TRANSPORT_STORE,
  type TransportRoute,
  type TransportRouteStop,
  type TransportStore,
} from '../persistence/transport.store.js';
import { addMinutesToHhmm } from '../utils/clock.util.js';
import { estimateRouteMetrics } from '../utils/route-estimate.util.js';
import { assertValidRouteStopOrder } from '../utils/route-stops.util.js';
import { assertNoVehicleWindowOverlap, type TimeWindow } from '../utils/vehicle-window.util.js';
import { StopsService } from './stops.service.js';

@Injectable()
export class RoutesService {
  constructor(
    @Inject(TRANSPORT_STORE) private readonly store: TransportStore,
    private readonly stops: StopsService,
  ) {}

  async list(query: ListRoutesDto, actor: AuthenticatedUser) {
    const orgId = this.requireOrg(actor);
    const { field, direction } = parseSort(query.sort, ['name', 'code', 'createdAt'], 'name');
    if (actor.scope === 'SCHOOL' && !actor.schoolIds.length) return paginate([], 0, query);
    if (query.schoolId) assertSchoolAccessible(actor, query.schoolId);

    const { rows, total } = await this.store.listRoutes({
      organizationId: orgId,
      schoolIds: actor.scope === 'SCHOOL' && !query.schoolId ? actor.schoolIds : undefined,
      schoolId: query.schoolId,
      shift: query.shift,
      direction: query.direction,
      sortField: field,
      sortDirection: direction,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });
    const counts = await this.store.countStopsByRouteIds(rows.map((r) => r.id));
    return paginate(
      rows.map((row) => this.toListItem(row, counts.get(row.id) ?? 0)),
      total,
      query,
    );
  }

  async detail(id: string, actor: AuthenticatedUser) {
    const route = await this.loadVisible(id, actor);
    const stops = await this.store.listRouteStops(route.id);
    return this.toDetail(route, stops);
  }

  async create(dto: CreateRouteDto, actor: AuthenticatedUser) {
    const school = await this.loadSchool(dto.schoolId, actor);
    const code = dto.code.trim().toUpperCase();
    if (await this.store.hasRouteCode(school.id, code)) {
      throw AppError.conflict(TransportErrorCodes.ROUTE_CODE_TAKEN, 'A route with this code already exists at this school');
    }
    if (dto.defaultVehicleId) {
      await this.loadVehicle(dto.defaultVehicleId, actor);
    }

    const route = await this.store.insertRoute({
      organizationId: school.organizationId,
      schoolId: school.id,
      code,
      name: dto.name.trim(),
      shift: dto.shift,
      direction: dto.direction,
      daysOfWeek: [...new Set(dto.daysOfWeek)].sort(),
      defaultVehicleId: dto.defaultVehicleId ?? null,
      active: true,
    });
    await this.syncCounts(school.id, dto.defaultVehicleId ?? null, null);
    return this.detail(route.id, actor);
  }

  async update(id: string, dto: UpdateRouteDto, actor: AuthenticatedUser) {
    const route = await this.loadVisible(id, actor);
    if (dto.defaultVehicleId !== undefined) {
      const previousVehicle = route.defaultVehicleId;
      if (dto.defaultVehicleId) await this.loadVehicle(dto.defaultVehicleId, actor);
      const nextVehicleId = dto.defaultVehicleId ?? null;
      const pending = {
        ...route,
        ...(dto.name ? { name: dto.name.trim() } : {}),
        ...(dto.shift ? { shift: dto.shift } : {}),
        ...(dto.direction ? { direction: dto.direction } : {}),
        ...(dto.daysOfWeek ? { daysOfWeek: [...new Set(dto.daysOfWeek)].sort() } : {}),
        defaultVehicleId: nextVehicleId,
      };
      await this.assertVehicleWindow(pending, actor);
      const saved = await this.store.updateRoute(route.id, {
        ...(dto.name ? { name: dto.name.trim() } : {}),
        ...(dto.shift ? { shift: dto.shift } : {}),
        ...(dto.direction ? { direction: dto.direction } : {}),
        ...(dto.daysOfWeek ? { daysOfWeek: [...new Set(dto.daysOfWeek)].sort() } : {}),
        defaultVehicleId: nextVehicleId,
      });
      await this.syncCounts(saved.schoolId, saved.defaultVehicleId, previousVehicle);
      return this.detail(saved.id, actor);
    }
    await this.store.updateRoute(route.id, {
      ...(dto.name ? { name: dto.name.trim() } : {}),
      ...(dto.shift ? { shift: dto.shift } : {}),
      ...(dto.direction ? { direction: dto.direction } : {}),
      ...(dto.daysOfWeek ? { daysOfWeek: [...new Set(dto.daysOfWeek)].sort() } : {}),
    });
    return this.detail(route.id, actor);
  }

  async remove(id: string, actor: AuthenticatedUser): Promise<void> {
    const route = await this.loadVisible(id, actor);
    if (await this.store.hasInProgressTripOnRoute(route.id)) {
      throw AppError.conflict(TransportErrorCodes.TRIP_ALREADY_STARTED, 'This route has a trip in progress');
    }
    const schoolId = route.schoolId;
    const vehicleId = route.defaultVehicleId;
    await this.store.deleteRoute(route.id);
    await this.syncCounts(schoolId, null, vehicleId);
  }

  async replaceStops(id: string, dto: ReplaceRouteStopsDto, actor: AuthenticatedUser) {
    assertValidRouteStopOrder(dto.stops);
    const route = await this.loadVisible(id, actor);
    const school = await this.loadSchool(route.schoolId, actor);
    const clientStops = await this.stops.loadMany(
      dto.stops.map((s) => s.stopId),
      route.schoolId,
      actor,
    );
    const byId = new Map(clientStops.map((s) => [s.id, s]));
    const filtered = dto.stops.filter((item) => byId.get(item.stopId)?.kind !== 'SCHOOL');
    assertValidRouteStopOrder(filtered);

    const anchor = await this.stops.ensureSchoolAnchor(school);
    const schoolTime =
      route.direction === 'PICKUP'
        ? addMinutesToHhmm(filtered[filtered.length - 1].scheduledTime, 10)
        : addMinutesToHhmm(filtered[0].scheduledTime, -10);
    const ordered =
      route.direction === 'PICKUP'
        ? [...filtered, { stopId: anchor.id, scheduledTime: schoolTime }]
        : [{ stopId: anchor.id, scheduledTime: schoolTime }, ...filtered];

    await this.store.replaceRouteStops(
      route.id,
      ordered.map((item, index) => ({
        stopId: item.stopId,
        sequence: index + 1,
        scheduledTime: item.scheduledTime,
      })),
    );

    const points = ordered.map((item) => {
      const stop = item.stopId === anchor.id ? anchor : byId.get(item.stopId)!;
      return { latitude: stop.latitude, longitude: stop.longitude };
    });
    const estimate = estimateRouteMetrics(points);
    await this.assertVehicleWindow(route, actor);
    const saved = await this.store.updateRoute(route.id, {
      distanceKm: estimate.distanceKm,
      durationMinutes: estimate.durationMinutes,
      polyline: estimate.polyline,
    });
    return this.detail(saved.id, actor);
  }

  async studentsOnRoute(id: string, actor: AuthenticatedUser) {
    const route = await this.loadVisible(id, actor);
    const direction = route.direction;
    const stops = await this.store.listRouteStops(route.id);
    const assignments = await this.store.listActiveAssignmentsOnRoute(route.id, direction);
    const studentIds = [...new Set(assignments.map((row) => row.studentId))];
    const roster = studentIds.length
      ? await this.store.listActiveStudentsByIds(studentIds, actor.organizationId!)
      : [];
    const byId = new Map(roster.map((row) => [row.id, row]));
    const groups = stops.map((stop) => {
      const assigned = assignments.filter((row) => {
        const stopId = direction === 'DROP' ? row.dropStopId : row.pickupStopId;
        return stopId === stop.stopId && byId.has(row.studentId);
      });
      return {
        stopId: stop.stopId,
        sequence: stop.sequence,
        name: stop.stop?.name,
        students: assigned.map((row) => {
          const student = byId.get(row.studentId)!;
          return {
            id: student.id,
            admissionNo: student.admissionNo,
            name: [student.firstName, student.lastName].filter(Boolean).join(' '),
            class: student.className,
            section: student.section,
          };
        }),
      };
    });
    const assignedCount = groups.reduce((sum, group) => sum + group.students.length, 0);
    const seatingCapacity = route.defaultVehicle?.seatingCapacity ?? null;
    return {
      routeId: route.id,
      assigned: assignedCount,
      seatingCapacity,
      overCapacity: seatingCapacity != null ? isOverCapacity(seatingCapacity, assignedCount) : false,
      warning:
        seatingCapacity != null && isOverCapacity(seatingCapacity, assignedCount)
          ? `Assigned students (${assignedCount}) exceed seating capacity (${seatingCapacity})`
          : null,
      stops: groups,
    };
  }

  async loadVisible(id: string, actor: AuthenticatedUser) {
    const route = await this.store.findRouteById(id);
    if (!route || route.organizationId !== actor.organizationId) {
      throw AppError.notFound(TransportErrorCodes.ROUTE_NOT_FOUND, 'Route not found');
    }
    assertSchoolAccessible(actor, route.schoolId);
    return route;
  }

  private async assertVehicleWindow(route: TransportRoute, actor: AuthenticatedUser) {
    if (!route.defaultVehicleId) return;
    const stops = await this.store.listRouteStops(route.id);
    if (stops.length < 2) return;
    const candidate: TimeWindow = {
      daysOfWeek: route.daysOfWeek,
      startTime: stops[0].scheduledTime,
      endTime: stops[stops.length - 1].scheduledTime,
    };
    const others = await this.store.listOtherActiveRoutesOnVehicle(
      route.defaultVehicleId,
      route.id,
      actor.organizationId!,
    );
    const existing: TimeWindow[] = [];
    for (const other of others) {
      const otherStops = await this.store.listRouteStops(other.id);
      if (otherStops.length < 2) continue;
      existing.push({
        daysOfWeek: other.daysOfWeek,
        startTime: otherStops[0].scheduledTime,
        endTime: otherStops[otherStops.length - 1].scheduledTime,
      });
    }
    assertNoVehicleWindowOverlap(candidate, existing);
  }

  private async loadVehicle(id: string, actor: AuthenticatedUser) {
    const vehicle = await this.store.findVehicleById(id);
    if (!vehicle || vehicle.organizationId !== actor.organizationId) {
      throw AppError.notFound(CommonErrorCodes.NOT_FOUND, 'Vehicle not found');
    }
    if (vehicle.schoolId) assertSchoolAccessible(actor, vehicle.schoolId);
    return vehicle;
  }

  private async loadSchool(schoolId: string, actor: AuthenticatedUser) {
    assertSchoolAccessible(actor, schoolId);
    const school = await this.store.findSchoolInOrg(schoolId, actor.organizationId);
    if (!school) throw AppError.notFound(SchoolErrorCodes.SCHOOL_NOT_FOUND, 'School not found');
    return school;
  }

  private async syncCounts(schoolId: string, nextVehicleId: string | null, previousVehicleId: string | null) {
    await this.store.syncSchoolRouteCount(schoolId);
    for (const vehicleId of new Set([nextVehicleId, previousVehicleId].filter(Boolean) as string[])) {
      await this.store.syncVehicleRouteCount(vehicleId);
    }
  }

  private toListItem(route: TransportRoute, stopCount: number) {
    return {
      id: route.id,
      schoolId: route.schoolId,
      code: route.code,
      name: route.name,
      shift: route.shift,
      direction: route.direction,
      daysOfWeek: route.daysOfWeek,
      active: route.active,
      defaultVehicleId: route.defaultVehicleId,
      defaultVehicle: route.defaultVehicle
        ? { id: route.defaultVehicle.id, registrationNumber: route.defaultVehicle.registrationNumber }
        : null,
      stopCount,
      distanceKm: route.distanceKm,
      durationMinutes: route.durationMinutes,
    };
  }

  private toDetail(route: TransportRoute, stops: TransportRouteStop[]) {
    return {
      ...this.toListItem(route, stops.length),
      polyline: route.polyline,
      stops: stops.map((row) => ({
        stopId: row.stopId,
        sequence: row.sequence,
        scheduledTime: row.scheduledTime,
        kind: row.stop?.kind ?? 'STOP',
        name: row.stop?.name,
        landmark: row.stop?.landmark,
        latitude: row.stop?.latitude,
        longitude: row.stop?.longitude,
        radiusMeters: row.stop?.radiusMeters,
      })),
    };
  }

  private requireOrg(actor: AuthenticatedUser): string {
    if (!actor.organizationId) throw AppError.forbidden(RbacErrorCodes.TENANT_ONLY, 'Tenant access only');
    return actor.organizationId;
  }
}
