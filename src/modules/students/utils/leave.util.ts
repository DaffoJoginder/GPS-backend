export type LeaveDirection = 'PICKUP' | 'DROP' | 'BOTH';

export interface StudentLeave {
  studentId: string;
  date: string; // ISO yyyy-mm-dd
  direction: LeaveDirection;
}

/**
 * STU-07 (P2) — excludes the student from that trip's roster and suppresses
 * stop alerts for their guardians. Shared by the roster builder and the
 * notification suppression check so the rule can't drift between the two.
 */
export function isOnLeave(
  leaves: StudentLeave[],
  studentId: string,
  date: string,
  direction: 'PICKUP' | 'DROP',
): boolean {
  return leaves.some(
    (l) => l.studentId === studentId && l.date === date && (l.direction === direction || l.direction === 'BOTH'),
  );
}
