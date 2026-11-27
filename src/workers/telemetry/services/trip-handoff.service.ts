import { Inject, Injectable, Logger } from '@nestjs/common';
import { applyPositionToStops, type TrackedStop } from '../../../modules/transport/utils/stop-detection.util.js';
import { TripNotificationsService } from '../../../modules/notifications/services/trip-notifications.service.js';
import { TELEMETRY_STORE, type TelemetryStore, type TelemetryTrip } from '../persistence/telemetry.store.js';

export interface TripProgressPayload {
  tripId: string;
  routeId: string;
  vehicleId: string;
  reached: number;
  total: number;
  nextStopName: string | null;
  stops: { stopId: string; sequence: number; name: string | null; status: string }[];
}

/** TEL-06 — hand off a live fix to the trip tracker (stop arrival / skip / depart). */
@Injectable()
export class TripHandoffService {
  private readonly logger = new Logger(TripHandoffService.name);

  constructor(
    @Inject(TELEMETRY_STORE) private readonly store: TelemetryStore,
    private readonly tripNotifications: TripNotificationsService,
  ) {}

  async observe(input: {
    vehicleId: string;
    lat: number;
    lng: number;
    speedKmph: number;
    at: Date;
  }): Promise<{ trip: TelemetryTrip; progress: TripProgressPayload } | null> {
    const trip = await this.store.findInProgressTripForVehicle(input.vehicleId);
    if (!trip) return null;

    const tracked: TrackedStop[] = (trip.stopEvents ?? [])
      .slice()
      .sort((a, b) => a.sequence - b.sequence)
      .map((row) => ({
        stopId: row.stopId,
        sequence: row.sequence,
        latitude: row.latitude,
        longitude: row.longitude,
        radiusMeters: row.radiusMeters,
        status: row.status as TrackedStop['status'],
        dwellStartedAt: row.dwellStartedAt,
        arrivedAt: row.arrivedAt,
        departedAt: row.departedAt,
        delaySeconds: row.delaySeconds,
        scheduledAt: row.scheduledAt,
      }));

    const next = applyPositionToStops(tracked, {
      latitude: input.lat,
      longitude: input.lng,
      speedKmph: input.speedKmph,
      at: input.at,
    });

    for (const stop of next) {
      const row = trip.stopEvents.find((e) => e.stopId === stop.stopId && e.sequence === stop.sequence);
      if (!row) continue;
      row.status = stop.status;
      row.dwellStartedAt = stop.dwellStartedAt;
      row.arrivedAt = stop.arrivedAt;
      row.departedAt = stop.departedAt;
      row.delaySeconds = stop.delaySeconds;
    }
    await this.store.saveStopEvents(trip.stopEvents);
    this.logger.debug(`trip-tracker ${trip.id} vehicle=${input.vehicleId}`);
    await this.tripNotifications
      .observeLive({
        trip: {
          id: trip.id,
          organizationId: trip.organizationId,
          vehicleId: trip.vehicleId,
          routeId: trip.routeId,
          route: { name: trip.routeName ?? undefined, direction: trip.routeDirection ?? undefined },
          stopEvents: trip.stopEvents.map((event) => ({ stopId: event.stopId, stop: { name: event.stopName } })),
        },
        lat: input.lat,
        lng: input.lng,
        speedKmph: input.speedKmph,
        previous: tracked,
        next,
      })
      .catch((err) => this.logger.warn(`trip notify: ${err.message}`));

    const reached = next.filter((s) => s.status === 'ARRIVED' || s.status === 'DEPARTED' || s.status === 'SKIPPED').length;
    const pending = next.find((s) => s.status === 'PENDING' || s.status === 'ARRIVED');
    const pendingRow = pending
      ? trip.stopEvents.find((e) => e.stopId === pending.stopId && e.sequence === pending.sequence)
      : null;

    return {
      trip,
      progress: {
        tripId: trip.id,
        routeId: trip.routeId,
        vehicleId: input.vehicleId,
        reached,
        total: next.length,
        nextStopName: pendingRow?.stopName ?? null,
        stops: next.map((s) => ({
          stopId: s.stopId,
          sequence: s.sequence,
          name: trip.stopEvents.find((e) => e.stopId === s.stopId)?.stopName ?? null,
          status: s.status,
        })),
      },
    };
  }
}
