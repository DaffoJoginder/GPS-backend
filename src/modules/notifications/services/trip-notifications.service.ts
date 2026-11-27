import { Inject, Injectable } from '@nestjs/common';
import { NEAR_STOP_DEFAULT_DISTANCE_M } from '../../../common/constants/notification.constants.js';
import { haversineDistanceMeters } from '../../transport/utils/geo.util.js';
import type { TrackedStop } from '../../transport/utils/stop-detection.util.js';
import { NearStopDeduper } from '../utils/near-stop-dedupe.util.js';
import { NOTIFICATIONS_STORE, type NotificationsStore } from '../persistence/notifications.store.js';
import { NotificationDispatcherService } from './notification-dispatcher.service.js';

export type NotifyTrip = {
  id: string;
  organizationId: string;
  vehicleId: string | null;
  routeId: string;
  vehicle?: { registrationNumber?: string } | null;
  route?: { name?: string; direction?: string } | null;
  stopEvents?: { stopId: string; stop?: { name?: string | null } | null }[];
};

@Injectable()
export class TripNotificationsService {
  private readonly nearStop = new NearStopDeduper();

  constructor(
    private readonly dispatcher: NotificationDispatcherService,
    @Inject(NOTIFICATIONS_STORE) private readonly store: NotificationsStore,
  ) {}

  async onAttendanceMarked(input: {
    trip: NotifyTrip;
    studentName: string;
    event: 'BOARDED' | 'ALIGHTED';
    studentId: string;
  }) {
    const vehicle =
      input.trip.vehicle
      ?? (input.trip.vehicleId
        ? { registrationNumber: (await this.store.findVehicleRegistration(input.trip.vehicleId)) ?? undefined }
        : null);
    const userIds = await this.store.findGuardianIdsForStudents([input.studentId]);
    if (!userIds.length) return;
    await this.dispatcher.dispatch({
      organizationId: input.trip.organizationId,
      eventCode: input.event === 'ALIGHTED' ? 'STUDENT_ALIGHTED' : 'STUDENT_BOARDED',
      userIds,
      variables: {
        vehicle: vehicle?.registrationNumber ?? 'Vehicle',
        student: input.studentName,
        stop: input.trip.route?.name ?? 'stop',
      },
    });
  }

  async onTripStarted(trip: NotifyTrip) {
    const vehicle =
      trip.vehicle
      ?? (trip.vehicleId
        ? { registrationNumber: (await this.store.findVehicleRegistration(trip.vehicleId)) ?? undefined }
        : null);
    const userIds = await this.guardiansForRoute(trip.routeId, trip.route?.direction === 'DROP' ? 'DROP' : 'PICKUP');
    await this.dispatcher.dispatch({
      organizationId: trip.organizationId,
      eventCode: 'TRIP_STARTED',
      userIds,
      variables: {
        vehicle: vehicle?.registrationNumber ?? 'Vehicle',
        stop: trip.route?.name ?? 'route',
      },
    });
  }

  async observeLive(input: {
    trip: NotifyTrip;
    lat: number;
    lng: number;
    speedKmph: number;
    previous: TrackedStop[];
    next: TrackedStop[];
  }) {
    const registration = input.trip.vehicleId
      ? (await this.store.findVehicleRegistration(input.trip.vehicleId)) ?? 'Vehicle'
      : 'Vehicle';
    const direction = input.trip.route?.direction === 'DROP' ? 'DROP' : 'PICKUP';

    for (const stop of input.next) {
      const prev = input.previous.find((s) => s.stopId === stop.stopId && s.sequence === stop.sequence);
      const distance = haversineDistanceMeters(input.lat, input.lng, stop.latitude, stop.longitude);
      if (distance <= NEAR_STOP_DEFAULT_DISTANCE_M) {
        const stopName =
          input.trip.stopEvents?.find((e) => e.stopId === stop.stopId)?.stop?.name ?? stop.stopId;
        await this.emitStopEvent(
          'VEHICLE_NEAR_STOP',
          input.trip,
          stop.stopId,
          stopName,
          direction,
          registration,
          distance,
          input.speedKmph,
        );
      }
      if (prev && prev.status !== 'ARRIVED' && stop.status === 'ARRIVED') {
        const stopName =
          input.trip.stopEvents?.find((e) => e.stopId === stop.stopId)?.stop?.name ?? stop.stopId;
        await this.dispatcher.dispatch({
          organizationId: input.trip.organizationId,
          eventCode: 'VEHICLE_AT_STOP',
          userIds: await this.guardiansForStop(input.trip.routeId, stop.stopId, direction),
          variables: { vehicle: registration, stop: stopName },
        });
      }
    }

    const last = input.next[input.next.length - 1];
    const prevLast = last
      ? input.previous.find((s) => s.stopId === last.stopId && s.sequence === last.sequence)
      : null;
    if (last && prevLast && prevLast.status !== 'ARRIVED' && last.status === 'ARRIVED' && direction === 'PICKUP') {
      await this.dispatcher.dispatch({
        organizationId: input.trip.organizationId,
        eventCode: 'REACHED_SCHOOL',
        userIds: await this.guardiansForRoute(input.trip.routeId, 'PICKUP'),
        variables: { vehicle: registration, stop: 'school' },
      });
    }
  }

  private async emitStopEvent(
    eventCode: 'VEHICLE_NEAR_STOP',
    trip: NotifyTrip,
    stopId: string,
    stopName: string,
    direction: 'PICKUP' | 'DROP',
    vehicle: string,
    distanceM: number,
    speedKmph: number,
  ) {
    const guardians = await this.store.findGuardianRowsForStop(trip.routeId, stopId, direction);
    const minutes = Math.max(1, Math.round((distanceM / Math.max(speedKmph, 12) / 1000) * 60));
    const userIds: string[] = [];
    for (const row of guardians) {
      if (!this.nearStop.admit(trip.id, stopId, row.userId)) continue;
      userIds.push(row.userId);
    }
    if (!userIds.length) return;
    await this.dispatcher.dispatch({
      organizationId: trip.organizationId,
      eventCode,
      userIds,
      variables: { vehicle, minutes, stop: stopName },
    });
  }

  private async guardiansForRoute(routeId: string, direction: 'PICKUP' | 'DROP') {
    const studentIds = await this.store.findStudentIdsOnRoute(routeId, direction);
    return this.store.findGuardianIdsForStudents(studentIds);
  }

  private async guardiansForStop(routeId: string, stopId: string, direction: 'PICKUP' | 'DROP') {
    const rows = await this.store.findGuardianRowsForStop(routeId, stopId, direction);
    return [...new Set(rows.map((r) => r.userId))];
  }
}
