import { IsISO8601 } from 'class-validator';

export class DistanceQueryDto {
  @IsISO8601()
  date!: string;
}
