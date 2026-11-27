/** Demo orgs/users/vehicles are only created when SEED_DEMO=true. */
export function isDemoSeedEnabled(): boolean {
  return process.env.SEED_DEMO === 'true';
}
