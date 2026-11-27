import { PartialType } from '@nestjs/mapped-types';
import { CreateVehicleDto } from './create-vehicle.dto.js';

/** Registration number is immutable after creation — normalize-and-compare at create time only. */
export class UpdateVehicleDto extends PartialType(CreateVehicleDto) {}
