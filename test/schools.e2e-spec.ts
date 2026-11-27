import { describe, it } from 'vitest';

/** Module 04 acceptance criteria. Unskip as each SCH-xx feature lands. */
describe.skip('School Management (e2e)', () => {
  it('refuses a 4th school on a 3-school plan with a clear upgrade message');
  it('shows school-scoped users only their schools in the switcher');
  it('refuses to delete a school while it has active routes');
  it('saves the map pin at the coordinates matching the geocoded address');
});
