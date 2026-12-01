import type { PlatformRole } from "../../../core/authorization/index.js";
import type { PlatformUser } from "../../auth/index.js";

export interface PlatformUserView {
  id: string;
  name: string;
  email: string;
  role: PlatformRole;
  status: PlatformUser["status"];
  permissions: string[];
  lastLoginAt: string | null;
  createdAt: string;
}

export function toPlatformUserView(user: PlatformUser): PlatformUserView {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
    permissions: [...user.permissions].sort(),
    lastLoginAt: user.last_login_at?.toISOString() ?? null,
    createdAt: user.created_at.toISOString(),
  };
}
