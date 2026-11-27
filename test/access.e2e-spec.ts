import { describe, it } from 'vitest';

/** Module 03 acceptance criteria. Unskip as each RBAC-xx feature lands. */
describe.skip('Access Control / RBAC (e2e)', () => {
  it('gets a Transport Manager scoped to School A a 403 on School B resources and hides School B from lists');
  it('refuses a School Admin granting role.manage when they do not hold it');
  it('applies a role permission edit on the affected users\' very next request');
  it('disconnects a deactivated user\'s active socket within 5 seconds');
  it('hides attendance permissions when the plan lacks ATTENDANCE');
});
