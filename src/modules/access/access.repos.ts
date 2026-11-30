import type { Knex } from "knex";
import { createAuthRepos, type AuthRepos } from "../auth/index.js";
import {
  DirectoryRepository,
  PermissionsRepository,
  RolesRepository,
  SitesRepository,
  UserRolesRepository,
} from "./repository/index.js";

export interface AccessRepos {
  auth: AuthRepos;
  directory: DirectoryRepository;
  roles: RolesRepository;
  permissions: PermissionsRepository;
  sites: SitesRepository;
  userRoles: UserRolesRepository;
}

export function createAccessRepos(db: Knex): AccessRepos {
  return {
    auth: createAuthRepos(db),
    directory: new DirectoryRepository(db),
    roles: new RolesRepository(db),
    permissions: new PermissionsRepository(db),
    sites: new SitesRepository(db),
    userRoles: new UserRolesRepository(db),
  };
}
