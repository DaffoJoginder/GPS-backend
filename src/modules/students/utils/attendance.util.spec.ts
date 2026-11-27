import { describe, expect, it } from 'vitest';
import { assertValidAttendanceTransition, attendanceStateFromEvents } from './attendance.util.js';

describe('assertValidAttendanceTransition', () => {
  it('allows NONE -> BOARDED -> ALIGHTED', () => {
    expect(() => assertValidAttendanceTransition('NONE', 'BOARDED')).not.toThrow();
    expect(() => assertValidAttendanceTransition('BOARDED', 'ALIGHTED')).not.toThrow();
  });

  it('allows NONE -> ABSENT', () => {
    expect(() => assertValidAttendanceTransition('NONE', 'ABSENT')).not.toThrow();
  });

  it('rejects ABSENT after BOARDED', () => {
    expect(() => assertValidAttendanceTransition('BOARDED', 'ABSENT')).toThrow();
  });

  it('rejects a second BOARDED or ALIGHTED', () => {
    expect(() => assertValidAttendanceTransition('BOARDED', 'BOARDED')).toThrow();
    expect(() => assertValidAttendanceTransition('ALIGHTED', 'ALIGHTED')).toThrow();
  });

  it('treats ALIGHTED and ABSENT as terminal', () => {
    expect(() => assertValidAttendanceTransition('ALIGHTED', 'BOARDED')).toThrow();
    expect(() => assertValidAttendanceTransition('ABSENT', 'BOARDED')).toThrow();
  });
});

describe('attendanceStateFromEvents', () => {
  it('derives the current state from recorded events', () => {
    expect(attendanceStateFromEvents([])).toBe('NONE');
    expect(attendanceStateFromEvents(['BOARDED'])).toBe('BOARDED');
    expect(attendanceStateFromEvents(['BOARDED', 'ALIGHTED'])).toBe('ALIGHTED');
    expect(attendanceStateFromEvents(['ABSENT'])).toBe('ABSENT');
  });
});
