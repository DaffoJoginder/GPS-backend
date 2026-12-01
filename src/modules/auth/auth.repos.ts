import type { Knex } from "knex";
import { AuditRepository, type AuditLog } from "../../core/audit/index.js";
import {
  OrganizationsRepository,
  OtpCodesRepository,
  PasswordResetsRepository,
  PlatformUsersRepository,
  UserSessionsRepository,
  UsersRepository,
} from "./repository/index.js";

/** Every auth repository, bound to one Knex (the app DB or a transaction). */
export interface AuthRepos {
  orgs: OrganizationsRepository;
  users: UsersRepository;
  platformUsers: PlatformUsersRepository;
  sessions: UserSessionsRepository;
  otps: OtpCodesRepository;
  resets: PasswordResetsRepository;
  /** The audit log, bound to the same Knex (a transaction commits the entry with the change). */
  audit: AuditLog;
}

export function createAuthRepos(db: Knex): AuthRepos {
  return {
    orgs: new OrganizationsRepository(db),
    users: new UsersRepository(db),
    platformUsers: new PlatformUsersRepository(db),
    sessions: new UserSessionsRepository(db),
    otps: new OtpCodesRepository(db),
    resets: new PasswordResetsRepository(db),
    audit: new AuditRepository(db),
  };
}
