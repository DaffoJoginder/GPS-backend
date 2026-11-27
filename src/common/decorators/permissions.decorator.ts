import { SetMetadata } from '@nestjs/common';
import type { PermissionCode } from '../constants/permissions.js';

export const PERMISSIONS_KEY = 'permissions';

/** @RequirePermissions('route.manage') — all listed codes must be held. */
export const RequirePermissions = (...permissions: PermissionCode[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);
