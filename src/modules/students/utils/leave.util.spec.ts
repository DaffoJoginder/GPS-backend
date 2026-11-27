import { describe, expect, it } from 'vitest';
import { isOnLeave } from './leave.util.js';

describe('isOnLeave', () => {
  const leaves = [
    { studentId: 'stu1', date: '2026-09-24', direction: 'PICKUP' as const },
    { studentId: 'stu2', date: '2026-09-24', direction: 'BOTH' as const },
  ];

  it('matches an exact direction', () => {
    expect(isOnLeave(leaves, 'stu1', '2026-09-24', 'PICKUP')).toBe(true);
    expect(isOnLeave(leaves, 'stu1', '2026-09-24', 'DROP')).toBe(false);
  });

  it('BOTH covers pickup and drop', () => {
    expect(isOnLeave(leaves, 'stu2', '2026-09-24', 'PICKUP')).toBe(true);
    expect(isOnLeave(leaves, 'stu2', '2026-09-24', 'DROP')).toBe(true);
  });

  it('no match for a different date or student', () => {
    expect(isOnLeave(leaves, 'stu1', '2026-09-25', 'PICKUP')).toBe(false);
    expect(isOnLeave(leaves, 'stu3', '2026-09-24', 'PICKUP')).toBe(false);
  });
});
