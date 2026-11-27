import { PartialType } from '@nestjs/mapped-types';
import { CreateRouteDto } from './create-route.dto.js';

/** Code is immutable after creation. Editing a route affects future trips only. */
export class UpdateRouteDto extends PartialType(CreateRouteDto) {}
