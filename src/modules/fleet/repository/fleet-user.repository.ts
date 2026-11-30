import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import { TenantRepository } from "../../../core/repository/index.js";

export interface FleetUserRef {
  id: string;
  organization_id: string;
  status: "INVITED" | "ACTIVE" | "INACTIVE";
}

/** Read-only lookup of tenant accounts, for linking a staff profile to the user who signs in as them. */
export class FleetUsersRepository extends TenantRepository<FleetUserRef> {
  constructor(db: Knex) {
    super(db, Tables.USERS);
  }

  async findRef(orgId: string, id: string): Promise<FleetUserRef | undefined> {
    return (await this.scoped(orgId)
      .where({ id })
      .first("id", "organization_id", "status")) as FleetUserRef | undefined;
  }
}
