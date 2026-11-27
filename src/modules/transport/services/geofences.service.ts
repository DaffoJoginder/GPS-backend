import { Injectable, NotImplementedException } from '@nestjs/common';
import type { CreateGeofenceDto } from '../dto/create-geofence.dto.js';

/** TRN-10 (P2). */
@Injectable()
export class GeofencesService {
  list(): Promise<unknown> {
    throw new NotImplementedException('TRN-10');
  }

  create(_dto: CreateGeofenceDto): Promise<unknown> {
    throw new NotImplementedException('TRN-10');
  }
}
