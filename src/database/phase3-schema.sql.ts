/** Idempotent Phase 3: schools→sites, students→passengers + school_student_profiles. */

function renameTable(from: string, to: string) {
  return `
DO $$ BEGIN
  IF to_regclass('public.${from}') IS NOT NULL AND to_regclass('public.${to}') IS NULL THEN
    ALTER TABLE ${from} RENAME TO ${to};
  END IF;
END $$`;
}

function renameColumn(table: string, from: string, to: string) {
  return `
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = '${table}' AND column_name = '${from}'
  ) THEN
    ALTER TABLE ${table} RENAME COLUMN ${from} TO ${to};
  END IF;
END $$`;
}

export const PHASE3_SCHEMA_STATEMENTS = [
  `
DO $$ BEGIN
  IF to_regclass('public.schools') IS NOT NULL AND to_regclass('public.sites') IS NOT NULL THEN
    IF (SELECT count(*) FROM sites) = 0 THEN
      DROP TABLE sites CASCADE;
      ALTER TABLE schools RENAME TO sites;
    ELSE
      INSERT INTO sites (id, organization_id, name, code, status, board, address, latitude, longitude, timezone, created_at, updated_at)
      SELECT id, organization_id, name, code, status, board, address, latitude, longitude, timezone, created_at, updated_at
      FROM schools
      WHERE NOT EXISTS (SELECT 1 FROM sites t WHERE t.id = schools.id);
    END IF;
  ELSIF to_regclass('public.schools') IS NOT NULL AND to_regclass('public.sites') IS NULL THEN
    ALTER TABLE schools RENAME TO sites;
  END IF;
END $$
`,
  `
DO $$ BEGIN
  IF to_regclass('public.user_role_schools') IS NOT NULL AND to_regclass('public.user_role_sites') IS NOT NULL THEN
    IF (SELECT count(*) FROM user_role_sites) = 0 THEN
      DROP TABLE user_role_sites CASCADE;
      ALTER TABLE user_role_schools RENAME TO user_role_sites;
    END IF;
  ELSIF to_regclass('public.user_role_schools') IS NOT NULL AND to_regclass('public.user_role_sites') IS NULL THEN
    ALTER TABLE user_role_schools RENAME TO user_role_sites;
  END IF;
END $$
`,
  renameTable('school_holidays', 'site_holidays'),
  renameTable('students', 'passengers'),
  renameTable('student_guardians', 'passenger_guardians'),
  renameTable('student_transport', 'passenger_transport'),

  renameColumn('users', 'school_ids', 'site_ids'),
  renameColumn('user_role_sites', 'school_id', 'site_id'),
  renameColumn('site_holidays', 'school_id', 'site_id'),
  renameColumn('sites', 'students', 'passengers'),
  renameColumn('vehicles', 'school_id', 'site_id'),
  renameColumn('stops', 'school_id', 'site_id'),
  renameColumn('routes', 'school_id', 'site_id'),
  renameColumn('trips', 'school_id', 'site_id'),
  renameColumn('passengers', 'school_id', 'site_id'),
  renameColumn('passengers', 'admission_no', 'external_id'),
  renameColumn('import_jobs', 'school_id', 'site_id'),
  renameColumn('alert_rules', 'school_id', 'site_id'),
  renameColumn('alerts', 'school_id', 'site_id'),
  renameColumn('vehicle_live_status', 'school_id', 'site_id'),
  renameColumn('report_export_jobs', 'school_id', 'site_id'),
  renameColumn('passenger_guardians', 'student_id', 'passenger_id'),
  renameColumn('passenger_transport', 'student_id', 'passenger_id'),
  renameColumn('trip_attendance', 'student_id', 'passenger_id'),

  `
DO $$ BEGIN
  IF to_regclass('public.passengers') IS NOT NULL THEN
    ALTER TABLE passengers ADD COLUMN IF NOT EXISTS external_id text;
    ALTER TABLE passengers ADD COLUMN IF NOT EXISTS photo_url text;
  END IF;
END $$
`,
  `
DO $$ BEGIN
  IF to_regclass('public.passengers') IS NOT NULL AND to_regclass('public.sites') IS NOT NULL THEN
    CREATE TABLE IF NOT EXISTS school_student_profiles (
      passenger_id uuid PRIMARY KEY REFERENCES passengers(id) ON DELETE CASCADE,
      site_id uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
      admission_no text NOT NULL,
      class text,
      section text,
      board text
    );
    INSERT INTO school_student_profiles (passenger_id, site_id, admission_no, class, section)
    SELECT p.id, p.site_id, COALESCE(p.external_id, p.id::text), NULLIF(p.class, ''), p.section
    FROM passengers p
    WHERE p.site_id IS NOT NULL
      AND EXISTS (SELECT 1 FROM sites t WHERE t.id = p.site_id)
      AND NOT EXISTS (SELECT 1 FROM school_student_profiles s WHERE s.passenger_id = p.id);
    CREATE UNIQUE INDEX IF NOT EXISTS school_student_profiles_site_admission_uidx
      ON school_student_profiles (site_id, admission_no);
  END IF;
END $$
`,
  `
DO $$ BEGIN
  IF to_regclass('public.sites') IS NOT NULL THEN
    CREATE UNIQUE INDEX IF NOT EXISTS sites_org_code_uidx ON sites (organization_id, lower(code));
  END IF;
  IF to_regclass('public.vehicles') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS vehicles_org_site_idx ON vehicles (organization_id, site_id);
  END IF;
  IF to_regclass('public.stops') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS stops_site_idx ON stops (site_id);
  END IF;
  IF to_regclass('public.routes') IS NOT NULL THEN
    CREATE UNIQUE INDEX IF NOT EXISTS routes_site_code_uidx ON routes (site_id, code);
  END IF;
  IF to_regclass('public.trips') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS trips_site_date_status_idx ON trips (site_id, trip_date, status);
  END IF;
  IF to_regclass('public.passengers') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS passengers_site_status_idx ON passengers (site_id, status);
  END IF;
  IF to_regclass('public.site_holidays') IS NOT NULL THEN
    CREATE UNIQUE INDEX IF NOT EXISTS site_holidays_site_date_uidx ON site_holidays (site_id, date);
  END IF;
END $$
`,
  `
DO $$
DECLARE
  r record;
BEGIN
  IF to_regclass('public.schools') IS NULL OR to_regclass('public.sites') IS NULL THEN
    RETURN;
  END IF;

  IF to_regclass('public.user_role_schools') IS NOT NULL AND to_regclass('public.user_role_sites') IS NOT NULL THEN
    INSERT INTO user_role_sites (user_role_id, site_id)
    SELECT s.user_role_id, s.school_id
    FROM user_role_schools s
    WHERE EXISTS (SELECT 1 FROM sites t WHERE t.id = s.school_id)
      AND NOT EXISTS (
        SELECT 1 FROM user_role_sites d
        WHERE d.user_role_id = s.user_role_id AND d.site_id = s.school_id
      );
  END IF;

  IF to_regclass('public.school_holidays') IS NOT NULL AND to_regclass('public.site_holidays') IS NOT NULL THEN
    INSERT INTO site_holidays (id, site_id, date, name, suspends_transport, created_at)
    SELECT h.id, h.school_id, h.date, h.name, h.suspends_transport, h.created_at
    FROM school_holidays h
    WHERE EXISTS (SELECT 1 FROM sites t WHERE t.id = h.school_id)
      AND NOT EXISTS (SELECT 1 FROM site_holidays d WHERE d.id = h.id)
      AND NOT EXISTS (SELECT 1 FROM site_holidays d WHERE d.site_id = h.school_id AND d.date = h.date);
  END IF;

  FOR r IN
    SELECT c.conname, c.conrelid::regclass AS tbl, pg_get_constraintdef(c.oid) AS def
    FROM pg_constraint c
    WHERE c.contype = 'f'
      AND c.confrelid = 'public.schools'::regclass
      AND c.conrelid::regclass::text NOT IN ('school_holidays', 'user_role_schools', 'schools')
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
    EXECUTE format(
      'ALTER TABLE %s ADD CONSTRAINT %I %s',
      r.tbl,
      replace(r.conname, 'school', 'site'),
      replace(r.def, 'schools', 'sites')
    );
  END LOOP;

  DROP TABLE IF EXISTS user_role_schools;
  DROP TABLE IF EXISTS school_holidays;
  DROP TABLE IF EXISTS schools;
END $$
`,
  `
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'persona'
  ) THEN
    UPDATE users SET persona = 'site_admin' WHERE persona = 'SCA';
    UPDATE users SET persona = 'rider' WHERE persona = 'PA';
  END IF;
END $$
`,
];
