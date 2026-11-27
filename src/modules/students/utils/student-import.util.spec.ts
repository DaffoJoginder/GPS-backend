import { describe, expect, it } from 'vitest';
import { parseStudentImportCsv } from './student-import.util.js';

const HEADER =
  'admission_no,first_name,last_name,class,section,guardian_name,guardian_phone,relation,pickup_route_code,pickup_stop_name,drop_route_code,drop_stop_name';

describe('parseStudentImportCsv', () => {
  it('parses a valid row', () => {
    const csv = [
      HEADER,
      'A001,Aarav,Sharma,5,B,Rohit Sharma,+919812345678,FATHER,R1,Gate 3,R1,Gate 3',
    ].join('\n');

    const { rows, errors } = parseStudentImportCsv(csv);
    expect(errors).toHaveLength(0);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ admissionNo: 'A001', firstName: 'Aarav', guardianPhone: '+919812345678' });
  });

  it('flags missing required fields, duplicate admission numbers and bad phones', () => {
    const csv = [
      HEADER,
      ',Aarav,Sharma,5,B,Rohit Sharma,+919812345678,FATHER,R1,Gate 3,R1,Gate 3',
      'A002,Diya,Sharma,5,B,Rohit Sharma,not-a-phone,FATHER,R1,Gate 3,R1,Gate 3',
      'A002,Diya,Sharma,5,B,Rohit Sharma,+919812345679,FATHER,R1,Gate 3,R1,Gate 3',
      'A002,Diya,Sharma,5,B,Rohit Sharma,+919812345679,FATHER,R1,Gate 3,R1,Gate 3',
    ].join('\n');

    const { rows, errors } = parseStudentImportCsv(csv);
    expect(rows).toHaveLength(1); // only the first A002 with a valid phone commits
    expect(errors).toHaveLength(3);
    expect(errors[0].error).toMatch(/required/i);
    expect(errors[1].error).toMatch(/phone/i);
    expect(errors[2].error).toMatch(/duplicate/i);
  });

  it('reports missing columns without parsing garbage', () => {
    const { rows, errors } = parseStudentImportCsv('foo,bar\n1,2');
    expect(rows).toHaveLength(0);
    expect(errors[0].error).toMatch(/Missing column/);
  });
});
