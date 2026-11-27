export const USER_STATUSES = ['INVITED', 'ACTIVE', 'INACTIVE'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const TENANT_PERSONAS = ['OA', 'site_admin', 'TM', 'DR', 'AT', 'rider'] as const;
export type TenantPersona = (typeof TENANT_PERSONAS)[number];

/** Pre-Phase-3 codes still accepted when reading rows or JWTs. */
export const RIDER_PERSONA_VALUES = ['rider', 'PA'] as const;
export const SITE_ADMIN_PERSONA_VALUES = ['site_admin', 'SCA'] as const;

export function isRiderPersona(persona: string | null | undefined): boolean {
  return persona === 'rider' || persona === 'PA';
}

export function isSiteAdminPersona(persona: string | null | undefined): boolean {
  return persona === 'site_admin' || persona === 'SCA';
}

export function normalizePersona(persona: string): TenantPersona {
  if (persona === 'SCA') return 'site_admin';
  if (persona === 'PA') return 'rider';
  return persona as TenantPersona;
}

export const RESET_TOKEN_TTL_MINUTES = 60;
export const INVITE_TOKEN_TTL_DAYS = 7;
export const OTP_RESEND_SECONDS = 60;
