/**
 * Driver licence expiry in the past → cannot be assigned. MVP only warns;
 * `block` flips to true once P2 lands, so callers don't need to change.
 */
export function isLicenceExpired(expiresOn: string, asOf: Date = new Date()): boolean {
  return new Date(expiresOn).getTime() < asOf.getTime();
}

export const LICENCE_EXPIRY_BLOCKS_ASSIGNMENT = false; // MVP: warning only. P2: true.
