import { Deduper } from '../../../workers/telemetry/pipeline/dedupe.util.js';

/** VEHICLE_NEAR_STOP is sent once per stop per trip per guardian — reuses the pipeline's dedupe primitive. */
export class NearStopDeduper {
  private readonly deduper = new Deduper();

  admit(tripId: string, stopId: string, guardianId: string): boolean {
    return this.deduper.admit(`${tripId}:${stopId}`, guardianId);
  }
}
