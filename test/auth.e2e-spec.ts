import { describe, it } from 'vitest';

/**
 * Module 01 acceptance criteria. Requires Postgres + Valkey from docker-compose;
 * unskip as each AUTH-xx feature lands in S1.
 */
describe.skip('Auth (e2e)', () => {
  it('sets cookies and routes to the correct portal on valid credentials');
  it('refreshes an expired access token without user action');
  it('revokes the session family when a rotated refresh token is reused');
  it('returns ACCOUNT_LOCKED on the 6th failed login within 15 minutes');
  it('rejects login for users of a SUSPENDED organization');
  it('rejects platform tokens on tenant endpoints and vice versa');
  it('lets a parent log in with OTP and no password');
});
