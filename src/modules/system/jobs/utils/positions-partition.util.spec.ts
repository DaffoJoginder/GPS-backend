import { describe, expect, it } from 'vitest';
import { partitionName, retentionPartitionName, upcomingPartitionWindows } from './positions-partition.util.js';

describe('upcomingPartitionWindows', () => {
  it('creates the next two months and skips the current month', () => {
    const windows = upcomingPartitionWindows(new Date('2026-09-24T00:00:00Z'));
    expect(windows.map((row) => row.name)).toEqual(['positions_2026_10', 'positions_2026_11']);
    expect(windows[0]).toMatchObject({ from: '2026-10-01', to: '2026-11-01' });
  });
});

describe('retentionPartitionName', () => {
  it('targets three months back', () => {
    expect(retentionPartitionName(new Date('2026-09-24T00:00:00Z'))).toBe('positions_2026_06');
  });
});

describe('partitionName', () => {
  it('zero-pads the month', () => {
    expect(partitionName(new Date(Date.UTC(2026, 0, 1)))).toBe('positions_2026_01');
  });
});
