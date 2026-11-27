import { PlatformPermissions } from '../../../common/constants/permissions.js';
import type { PlatformUserRole } from '../../../common/constants/platform.constants.js';

export function permissionsForPlatformRole(role: PlatformUserRole): string[] {
  switch (role) {
    case 'SA':
      return Object.values(PlatformPermissions);
    case 'PS':
      return [
        PlatformPermissions.ORG_MANAGE,
        PlatformPermissions.DASHBOARD_VIEW,
        PlatformPermissions.SUPPORT_IMPERSONATE,
        PlatformPermissions.DEVICE_MANAGE,
      ];
    case 'FINANCE':
      return [
        PlatformPermissions.BILLING_MANAGE,
        PlatformPermissions.PLAN_MANAGE,
        PlatformPermissions.DASHBOARD_VIEW,
      ];
    case 'OPS':
      return [PlatformPermissions.DEVICE_MANAGE, PlatformPermissions.DASHBOARD_VIEW];
  }
}
