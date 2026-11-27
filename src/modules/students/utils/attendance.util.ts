import { StudentErrorCodes } from '../../../common/constants/error-codes.js';
import { AppError } from '../../../common/errors/app.error.js';

export type AttendanceState = 'NONE' | 'BOARDED' | 'ALIGHTED' | 'ABSENT';
export type AttendanceEvent = 'BOARDED' | 'ALIGHTED' | 'ABSENT';

export function attendanceStateFromEvents(events: AttendanceEvent[]): AttendanceState {
  if (events.includes('ABSENT')) return 'ABSENT';
  if (events.includes('ALIGHTED')) return 'ALIGHTED';
  if (events.includes('BOARDED')) return 'BOARDED';
  return 'NONE';
}

/**
 * STU-08 (P2). One BOARDED and one ALIGHTED per student per trip; ABSENT is only
 * allowed before BOARDED (and is then terminal for the trip).
 */
export function assertValidAttendanceTransition(current: AttendanceState, next: AttendanceEvent): void {
  const allowed: Record<AttendanceState, AttendanceEvent[]> = {
    NONE: ['BOARDED', 'ABSENT'],
    BOARDED: ['ALIGHTED'],
    ALIGHTED: [],
    ABSENT: [],
  };

  if (!allowed[current].includes(next)) {
    throw AppError.conflict(
      StudentErrorCodes.ATTENDANCE_INVALID_TRANSITION,
      `Cannot record ${next} from state ${current}`,
      { current, next },
    );
  }
}
