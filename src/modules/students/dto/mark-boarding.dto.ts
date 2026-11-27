import { IsIn, IsOptional, IsUUID } from 'class-validator';

/** POST /trips/:tripId/boarding — STU-08 (P2). */
export class MarkBoardingDto {
  @IsUUID()
  studentId!: string;

  @IsIn(['BOARDED', 'ALIGHTED', 'ABSENT'])
  event!: 'BOARDED' | 'ALIGHTED' | 'ABSENT';

  @IsOptional() @IsUUID()
  stopId?: string;
}
