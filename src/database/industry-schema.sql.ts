/** Industry flag + enabled module list. Applied with IF NOT EXISTS so DPS stays intact. */
export const INDUSTRY_SCHEMA_SQL = `
ALTER TABLE organizations
  ADD COLUMN IF NOT EXISTS industry text NOT NULL DEFAULT 'SCHOOL';

ALTER TABLE organizations
  ADD COLUMN IF NOT EXISTS enabled_modules text[] NOT NULL DEFAULT ARRAY['sites','fleet','transport','tracking','alerts','passengers','school'];

ALTER TABLE plans
  ADD COLUMN IF NOT EXISTS industry text;

UPDATE organizations
SET industry = 'SCHOOL',
    enabled_modules = ARRAY['sites','fleet','transport','tracking','alerts','passengers','school']
WHERE slug = 'dps' AND (industry IS NULL OR industry = 'SCHOOL');

UPDATE plans
SET industry = 'SCHOOL'
WHERE industry IS NULL AND name IN ('Starter', 'Growth', 'Enterprise');
`;
