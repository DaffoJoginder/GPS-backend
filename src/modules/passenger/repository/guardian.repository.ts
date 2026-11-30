import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import { TenantRepository } from "../../../core/repository/index.js";
import type { GuardianRow, PassengerGuardian } from "../passenger.model.js";

export class GuardiansRepository extends TenantRepository<PassengerGuardian> {
  constructor(db: Knex) {
    super(db, Tables.PASSENGER_GUARDIANS);
  }

  /** Links with the guardian's name and contact, primary first. */
  async forPassengers(
    orgId: string,
    passengerIds: string[],
  ): Promise<GuardianRow[]> {
    if (passengerIds.length === 0) return [];
    const t = this.table;
    const u = Tables.USERS;
    return (await this.scoped(orgId)
      .join(u, `${u}.id`, `${t}.user_id`)
      .whereIn(`${t}.passenger_id`, passengerIds)
      .orderBy([
        { column: `${t}.is_primary`, order: "desc" },
        { column: `${t}.created_at`, order: "asc" },
      ])
      .select(
        `${t}.*`,
        `${u}.name`,
        `${u}.phone`,
        `${u}.email`,
      )) as GuardianRow[];
  }

  async findLink(
    orgId: string,
    passengerId: string,
    userId: string,
  ): Promise<PassengerGuardian | undefined> {
    return this.findOne(orgId, { passenger_id: passengerId, user_id: userId });
  }

  async clearPrimary(orgId: string, passengerId: string): Promise<void> {
    await this.scoped(orgId)
      .where({ passenger_id: passengerId, is_primary: true })
      .update({ is_primary: false });
  }
}
