import type { Knex } from "knex";
import type { PaginateResult } from "../../../core/repository/index.js";
import {
  PlatformUsersRepository,
  type PlatformUser,
} from "../../auth/index.js";

/** Platform staff management queries on top of the auth module's platform_users repository. */
export class PlatformStaffRepository extends PlatformUsersRepository {
  constructor(db: Knex) {
    super(db);
  }

  async paginateStaff(query: {
    page: number;
    pageSize: number;
    search?: string;
    statuses?: string[];
    roles?: string[];
  }): Promise<PaginateResult<PlatformUser>> {
    return this.paginate({
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      searchColumns: ["name", "email"],
      filters: { status: query.statuses, role: query.roles },
      orderBy: [
        { column: "name", direction: "asc", ignoreCase: true },
        { column: "id", direction: "asc" },
      ],
    });
  }

  /** Active super admins other than `exceptId` (the last-super-admin guard). */
  async countOtherActiveSuperAdmins(exceptId: string): Promise<number> {
    const [row] = (await this.query()
      .where({ role: "SA", status: "ACTIVE" })
      .whereNot({ id: exceptId })
      .count({ count: "*" })) as { count: string }[];
    return Number(row?.count ?? 0);
  }
}
