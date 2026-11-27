import { Injectable, NotImplementedException } from '@nestjs/common';
import type { CreateVehicleDocumentDto } from '../dto/create-vehicle-document.dto.js';

/** FLT-08 (P2) — RC, insurance, fitness, PUC, permit, with expiry (FLT-09 reminders). */
@Injectable()
export class VehicleDocumentsService {
  list(_vehicleId: string): Promise<unknown> {
    throw new NotImplementedException('FLT-08');
  }

  create(_vehicleId: string, _dto: CreateVehicleDocumentDto): Promise<unknown> {
    throw new NotImplementedException('FLT-08');
  }
}
