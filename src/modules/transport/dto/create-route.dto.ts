import { ArrayNotEmpty, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';

export const ROUTE_SHIFTS = ['MORNING', 'AFTERNOON', 'EVENING', 'SPECIAL'] as const;
export const ROUTE_DIRECTIONS = ['PICKUP', 'DROP'] as const;
export type RouteShift = (typeof ROUTE_SHIFTS)[number];
export type RouteDirection = (typeof ROUTE_DIRECTIONS)[number];

export class CreateRouteDto {
  @IsString() @IsNotEmpty()
  code!: string;

  @IsString() @IsNotEmpty()
  name!: string;

  @IsUUID()
  schoolId!: string;

  @IsIn(ROUTE_SHIFTS)
  shift!: (typeof ROUTE_SHIFTS)[number];

  @IsIn(ROUTE_DIRECTIONS)
  direction!: (typeof ROUTE_DIRECTIONS)[number];

  /** 0=Sun..6=Sat */
  @ArrayNotEmpty() @IsInt({ each: true }) @Min(0, { each: true }) @Max(6, { each: true })
  daysOfWeek!: number[];

  @IsOptional() @IsUUID()
  defaultVehicleId?: string;
}
