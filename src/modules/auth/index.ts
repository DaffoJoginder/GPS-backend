// Public API of the auth module: other modules import only from here.
export { createAuthRouter } from "./route/index.js";
export { TokenService } from "./token.service.js";
export { AuthNotifier } from "./auth-notifier.js";
export { createAuthRepos } from "./auth.repos.js";
export type { AuthRepos } from "./auth.repos.js";
export {
  OrganizationsRepository,
  UsersRepository,
  PlatformUsersRepository,
  UserSessionsRepository,
} from "./repository/index.js";
export {
  normalizeEmail,
  normalizePhone,
  parseIdentifier,
  PHONE_E164,
} from "./identifier.js";
export type { Identifier } from "./identifier.js";
export { isStrongPassword, REFRESH_COOKIE } from "./auth.constants.js";
export { orgAllowsLogin } from "./auth.model.js";
export type {
  Organization,
  User,
  PlatformUser,
  UserStatus,
} from "./auth.model.js";
