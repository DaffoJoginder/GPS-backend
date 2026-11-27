import { Injectable, NotImplementedException } from '@nestjs/common';
import type { CreateLeaveDto } from '../dto/create-leave.dto.js';

/** STU-07 (P2). */
@Injectable()
export class LeavesService {
  list(_studentId: string): Promise<unknown> {
    throw new NotImplementedException('STU-07');
  }

  create(_studentId: string, _dto: CreateLeaveDto): Promise<unknown> {
    throw new NotImplementedException('STU-07');
  }
}
