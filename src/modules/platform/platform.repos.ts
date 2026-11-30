import type { Knex } from "knex";
import { RolesRepository, UserRolesRepository } from "../access/index.js";
import { createAuthRepos, type AuthRepos } from "../auth/index.js";
import { DevicesRepository } from "./device/device.repository.js";
import { InvoicesRepository } from "./invoice/invoice.repository.js";
import { PlatformOrganizationsRepository } from "./organization/organization.repository.js";
import { PlansRepository } from "./plan/plan.repository.js";
import { PlatformStaffRepository } from "./platform-user/platform-user.repository.js";
import { SubscriptionsRepository } from "./subscription/subscription.repository.js";

/** Every repository the platform module uses, bound to one Knex (the app DB or a transaction). */
export interface PlatformRepos {
  auth: AuthRepos;
  orgs: PlatformOrganizationsRepository;
  plans: PlansRepository;
  subscriptions: SubscriptionsRepository;
  devices: DevicesRepository;
  invoices: InvoicesRepository;
  staff: PlatformStaffRepository;
  roles: RolesRepository;
  userRoles: UserRolesRepository;
}

export function createPlatformRepos(db: Knex): PlatformRepos {
  return {
    auth: createAuthRepos(db),
    orgs: new PlatformOrganizationsRepository(db),
    plans: new PlansRepository(db),
    subscriptions: new SubscriptionsRepository(db),
    devices: new DevicesRepository(db),
    invoices: new InvoicesRepository(db),
    staff: new PlatformStaffRepository(db),
    roles: new RolesRepository(db),
    userRoles: new UserRolesRepository(db),
  };
}
