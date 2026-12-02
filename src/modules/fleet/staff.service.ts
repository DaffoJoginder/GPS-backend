import {
  getActorOrgId,
  siteFilter,
  type Actor,
} from "../../core/authorization/index.js";
import {
  HttpError,
  toListResult,
  type ListQuery,
  type ListResult,
} from "../../core/http/index.js";
import {
  isUniqueViolation,
  type TransactionRunner,
} from "../../core/repository/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import { assertReach, assertTargetSite } from "./fleet-scope.js";
import {
  isLicenceExpired,
  toCrewView,
  toStaffView,
  type CrewView,
  type SiteRef,
  type StaffDetail,
  type StaffProfile,
  type StaffView,
} from "./fleet.model.js";
import type { FleetRepos } from "./fleet.repos.js";
import type {
  CreateStaffBody,
  ReplaceCrewBody,
  UpdateStaffBody,
} from "./fleet.validation.js";

export interface CrewResult {
  assignments: CrewView[];
  /** Saved anyway; shown to the user (e.g. an expired licence). */
  warnings: { staffId: string; messageKey: MessageKey }[];
}

/**
 * Drivers and attendants, and which of them crew which vehicle.
 *
 * Holding `staff.view` without `staff.manage` (drivers, attendants) shows
 * only the caller's own profile: the old API let any driver list every
 * colleague's phone number. Managers reach staff at their sites; staff
 * without a site need the permission org-wide.
 */
export class StaffService {
  constructor(
    private readonly repos: FleetRepos,
    private readonly transaction: TransactionRunner<FleetRepos>,
  ) {}

  private canManage(actor: Actor): boolean {
    return actor.permissions.has("staff.manage");
  }

  private async sitesOf(
    orgId: string,
    rows: StaffProfile[],
  ): Promise<Map<string, SiteRef>> {
    const ids = [
      ...new Set(rows.flatMap((r) => (r.site_id ? [r.site_id] : []))),
    ];
    const sites = await this.repos.sites.findByIds(orgId, ids);
    return new Map(sites.map((s) => [s.id, { id: s.id, name: s.name }]));
  }

  private async toDetail(
    orgId: string,
    row: StaffProfile,
  ): Promise<StaffDetail> {
    const [sites, vehicles] = await Promise.all([
      this.sitesOf(orgId, [row]),
      this.repos.crew.vehiclesFor(orgId, row.id),
    ]);
    return {
      ...toStaffView(
        row,
        row.site_id ? (sites.get(row.site_id) ?? null) : null,
      ),
      vehicles: vehicles.map((v) => ({
        vehicleId: v.vehicle_id,
        registrationNumber: v.registration_number,
        role: v.role,
        validFrom: v.valid_from,
        validTo: v.valid_to,
      })),
    };
  }

  /** A profile the actor may see (`view`) or change (`manage`); others are 404. */
  private async load(
    actor: Actor,
    id: string,
    reach: "view" | "manage",
  ): Promise<{ orgId: string; staff: StaffProfile }> {
    const orgId = getActorOrgId(actor);
    const staff = await this.repos.staff.findById(orgId, id);
    if (!staff) throw new HttpError(404, MessageKey.FLEET_STAFF_NOT_FOUND);
    if (reach === "view" && !this.canManage(actor)) {
      if (staff.user_id !== actor.userId) {
        throw new HttpError(404, MessageKey.FLEET_STAFF_NOT_FOUND);
      }
      return { orgId, staff };
    }
    assertReach(
      actor,
      reach === "view" ? "staff.view" : "staff.manage",
      staff.site_id,
    );
    return { orgId, staff };
  }

  private async assertSiteExists(orgId: string, siteId: string | null) {
    if (siteId && !(await this.repos.sites.findById(orgId, siteId))) {
      throw new HttpError(404, MessageKey.SITE_NOT_FOUND);
    }
  }

  /** The account to link must be an invited or active user of the organisation, not linked to another profile. */
  private async assertLinkable(
    orgId: string,
    userId: string | null,
    exceptStaffId?: string,
  ): Promise<void> {
    if (!userId) return;
    const user = await this.repos.users.findRef(orgId, userId);
    if (!user || user.status === "INACTIVE") {
      throw new HttpError(404, MessageKey.FLEET_STAFF_USER_NOT_FOUND);
    }
    const linked = await this.repos.staff.findOne(orgId, { user_id: userId });
    if (linked && linked.id !== exceptStaffId) {
      throw new HttpError(409, MessageKey.FLEET_STAFF_USER_LINKED);
    }
  }

  private async assertPhoneFree(
    orgId: string,
    phone: string,
    exceptStaffId?: string,
  ): Promise<void> {
    const holder = await this.repos.staff.findOne(orgId, { phone });
    if (holder && holder.id !== exceptStaffId) {
      throw new HttpError(409, MessageKey.FLEET_STAFF_PHONE_TAKEN);
    }
  }

  /** Lost races against the unique indexes become the same 409s as the pre-checks. */
  private uniqueToHttp(error: unknown): never {
    if (
      isUniqueViolation(error, "staff_profiles_organization_id_phone_unique")
    ) {
      throw new HttpError(409, MessageKey.FLEET_STAFF_PHONE_TAKEN);
    }
    if (isUniqueViolation(error, "staff_profiles_user_id_unique")) {
      throw new HttpError(409, MessageKey.FLEET_STAFF_USER_LINKED);
    }
    throw error;
  }

  async list(actor: Actor, query: ListQuery): Promise<ListResult<StaffView>> {
    const orgId = getActorOrgId(actor);
    const manager = this.canManage(actor);
    const { data, total } = await this.repos.staff.paginateStaff(orgId, {
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      kinds: query.filters.kind,
      statuses: query.filters.status,
      siteIds: query.filters.siteId,
      visibleSiteIds: manager ? siteFilter(actor, "staff.view") : null,
      onlyUserId: manager ? undefined : actor.userId,
    });
    const sites = await this.sitesOf(orgId, data);
    return toListResult(
      data.map((row) =>
        toStaffView(row, row.site_id ? (sites.get(row.site_id) ?? null) : null),
      ),
      total,
      query.page,
      query.pageSize,
    );
  }

  async detail(actor: Actor, id: string): Promise<StaffDetail> {
    const { orgId, staff } = await this.load(actor, id, "view");
    return this.toDetail(orgId, staff);
  }

  async create(actor: Actor, body: CreateStaffBody): Promise<StaffDetail> {
    const orgId = getActorOrgId(actor);
    const siteId = body.siteId ?? null;
    assertTargetSite(actor, "staff.manage", siteId);
    await this.assertSiteExists(orgId, siteId);
    await this.assertPhoneFree(orgId, body.phone);
    await this.assertLinkable(orgId, body.userId ?? null);
    let created: StaffProfile;
    try {
      created = await this.repos.staff.insert(orgId, {
        site_id: siteId,
        user_id: body.userId ?? null,
        kind: body.kind,
        name: body.name,
        phone: body.phone,
        email: body.email ?? null,
        status: "ACTIVE",
        licence_number: body.licenceNumber ?? null,
        licence_expiry: body.licenceExpiry ?? null,
        joining_date: body.joiningDate ?? null,
        emergency_contact_name: body.emergencyContactName ?? null,
        emergency_contact_phone: body.emergencyContactPhone ?? null,
        photo_file_id: null,
        created_at: new Date(),
        updated_at: new Date(),
      });
    } catch (error) {
      this.uniqueToHttp(error);
    }
    return this.toDetail(orgId, created);
  }

  async update(
    actor: Actor,
    id: string,
    body: UpdateStaffBody,
  ): Promise<StaffDetail> {
    const { orgId, staff } = await this.load(actor, id, "manage");
    if (body.siteId !== undefined && body.siteId !== staff.site_id) {
      assertTargetSite(actor, "staff.manage", body.siteId);
      await this.assertSiteExists(orgId, body.siteId);
    }
    if (body.phone !== undefined) {
      await this.assertPhoneFree(orgId, body.phone, staff.id);
    }
    // Only a new link is checked: re-sending the current user (even one since
    // deactivated) is a no-op, and null unlinks without any lookup.
    if (body.userId != null && body.userId !== staff.user_id) {
      await this.assertLinkable(orgId, body.userId, staff.id);
    }
    if (
      body.photoFileId !== undefined &&
      body.photoFileId !== staff.photo_file_id
    ) {
      await this.repos.files.assertUsable(
        actor,
        orgId,
        body.photoFileId,
        "STAFF_PHOTO",
        "staff.manage",
        "photoFileId",
      );
    }
    const patch: Partial<StaffProfile> = { updated_at: new Date() };
    if (body.kind !== undefined) patch.kind = body.kind;
    if (body.name !== undefined) patch.name = body.name;
    if (body.phone !== undefined) patch.phone = body.phone;
    if (body.email !== undefined) patch.email = body.email;
    if (body.status !== undefined) patch.status = body.status;
    if (body.siteId !== undefined) patch.site_id = body.siteId;
    if (body.userId !== undefined && body.userId !== staff.user_id) {
      patch.user_id = body.userId;
    }
    if (body.licenceNumber !== undefined) {
      patch.licence_number = body.licenceNumber;
    }
    if (body.licenceExpiry !== undefined) {
      patch.licence_expiry = body.licenceExpiry;
    }
    if (body.joiningDate !== undefined) patch.joining_date = body.joiningDate;
    if (body.photoFileId !== undefined) patch.photo_file_id = body.photoFileId;
    if (body.emergencyContactName !== undefined) {
      patch.emergency_contact_name = body.emergencyContactName;
    }
    if (body.emergencyContactPhone !== undefined) {
      patch.emergency_contact_phone = body.emergencyContactPhone;
    }
    let updated: StaffProfile | undefined;
    try {
      updated = await this.repos.staff.update(orgId, staff.id, patch);
    } catch (error) {
      this.uniqueToHttp(error);
    }
    if (!updated) throw new HttpError(404, MessageKey.FLEET_STAFF_NOT_FOUND);
    return this.toDetail(orgId, updated);
  }

  /** A vehicle's crew; needs vehicle.view where the vehicle is. */
  async crew(actor: Actor, vehicleId: string): Promise<CrewView[]> {
    const orgId = getActorOrgId(actor);
    const vehicle = await this.repos.vehicles.findById(orgId, vehicleId);
    if (!vehicle) throw new HttpError(404, MessageKey.FLEET_VEHICLE_NOT_FOUND);
    assertReach(actor, "vehicle.view", vehicle.site_id);
    return (await this.repos.crew.crewFor(orgId, [vehicle.id])).map(toCrewView);
  }

  /**
   * Replaces a vehicle's crew. Every named profile must be active and within
   * the actor's staff.manage reach, as must the vehicle (the old API checked
   * neither, so a site admin could crew another site's bus). An expired
   * licence doesn't block the save; it comes back as a warning.
   */
  async replaceCrew(
    actor: Actor,
    vehicleId: string,
    body: ReplaceCrewBody,
  ): Promise<CrewResult> {
    const orgId = getActorOrgId(actor);
    const vehicle = await this.repos.vehicles.findById(orgId, vehicleId);
    if (!vehicle) throw new HttpError(404, MessageKey.FLEET_VEHICLE_NOT_FOUND);
    assertReach(actor, "staff.manage", vehicle.site_id);

    const ids = body.assignments.map((a) => a.staffId);
    if (new Set(ids).size !== ids.length) {
      throw new HttpError(400, MessageKey.FLEET_ASSIGNMENT_DUPLICATE);
    }
    const staff = await this.repos.staff.findByIds(orgId, ids);
    if (staff.length !== ids.length) {
      throw new HttpError(404, MessageKey.FLEET_STAFF_NOT_FOUND);
    }
    const warnings: CrewResult["warnings"] = [];
    for (const member of staff) {
      assertReach(actor, "staff.manage", member.site_id);
      if (member.status !== "ACTIVE") {
        throw new HttpError(409, MessageKey.FLEET_STAFF_INACTIVE, {
          staffId: member.id,
        });
      }
      if (isLicenceExpired(member.licence_expiry)) {
        warnings.push({
          staffId: member.id,
          messageKey: MessageKey.FLEET_LICENCE_EXPIRED,
        });
      }
    }

    await this.transaction(async (repos) => {
      if (!(await repos.vehicles.lockById(orgId, vehicle.id))) {
        throw new HttpError(404, MessageKey.FLEET_VEHICLE_NOT_FOUND);
      }
      await repos.crew.replaceForVehicle(
        orgId,
        vehicle.id,
        body.assignments.map((a) => ({
          staff_id: a.staffId,
          role: a.role,
          valid_from: a.validFrom,
          valid_to: a.validTo ?? null,
        })),
      );
    });
    return {
      assignments: (await this.repos.crew.crewFor(orgId, [vehicle.id])).map(
        toCrewView,
      ),
      warnings,
    };
  }
}
