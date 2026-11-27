import { describe, expect, it } from 'vitest';
import { parseDeviceImportCsv } from './device-import.util.js';

describe('parseDeviceImportCsv', () => {
  it('parses valid rows and flags invalid + duplicate IMEIs by row number', () => {
    const csv = [
      'imei,sim_number,protocol,model',
      '356938035643809,8991000012345678901,GT06N,GT06N-v3',
      '12345,,GT06N,GT06N-v3',
      '356938035643809,8991000012345678902,GT06N,GT06N-v3',
    ].join('\n');

    const { rows, errors } = parseDeviceImportCsv(csv);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ row: 2, imei: '356938035643809' });

    expect(errors).toEqual([
      { row: 3, imei: '12345', error: 'IMEI must be exactly 15 digits' },
      { row: 4, imei: '356938035643809', error: 'Duplicate IMEI within this file' },
    ]);
  });

  it('reports missing required columns instead of parsing garbage', () => {
    const { rows, errors } = parseDeviceImportCsv('foo,bar\n1,2');
    expect(rows).toHaveLength(0);
    expect(errors[0].error).toMatch(/Missing column/);
  });

  it('returns nothing for an empty file', () => {
    expect(parseDeviceImportCsv('')).toEqual({ rows: [], errors: [] });
  });
});
