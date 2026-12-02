import {
  assertSiteAccess,
  getActorOrgId,
  siteFilter,
  type Actor,
  type EntitlementsProvider,
  type TenantPermission,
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
import {
  fullName,
  toGuardianView,
  toProfileView,
  toTransportView,
  type GuardianRow,
  type GuardianView,
  type NamedRef,
  type Passenger,
  type PassengerDetail,
  type PassengerListItem,
  type PassengerProfile,
  type PassengerStatus,
  type TransportRow,
  type TransportView,
} from "./passenger.model.js";
import { todayInZone } from "../transport/index.js";
import type { PassengerRepos } from "./passenger.repos.js";
import type {
  AddGuardianBody,
  AssignTransportBody,
  CreatePassengerBody,
  UpdateGuardianBody,
  UpdatePassengerBody,
} from "./passenger.validation.js";

/** Applies a profile patch: a value sets the key, null removes it. */
export function patchProfile(
  current: PassengerProfile,
  patch: { grade?: string | null; section?: string | null } | undefined,
): PassengerProfile {
  const next: PassengerProfile = { ...current };
  for (const key of ["grade", "section"] as const) {
    const value = patch?.[key];
    if (value === null) delete next[key];
    else if (value !== undefined) next[key] = value;
  }
  return next;
}

export interface LegInput {
  routeId: string;
  stopId: string;
}

/**
 * Riders, their guardians and their transport assignment. Every passenger
 * belongs to a site; scope is checked on it for every read and write (the
 * old transport assignment skipped the SITE scope). Only holders of
 * `passenger.view` list or read riders — a parent reads their own children
 * through `GET /api/guardian/passengers` (review C4).
 */
export class PassengersService {
  constructor(
    private readonly repos: PassengerRepos,
    private readonly transaction: TransactionRunner<PassengerRepos>,
    private readonly entitlements: EntitlementsProvider,
  ) {}

  /**
   * Today in the organisation's time zone (as trip.service does): the day
   * that picks the current assignment and ends or starts one.
   */
  async orgToday(orgId: string, repos: PassengerRepos = this.repos) {
    const org = await repos.orgs.findById(orgId);
    return todayInZone(org?.timezone);
  }

  async load(
    actor: Actor,
    id: string,
    permission: TenantPermission,
  ): Promise<{ orgId: string; passenger: Passenger }> {
    const orgId = getActorOrgId(actor);
    const passenger = await this.repos.passengers.findById(orgId, id);
    if (!passenger) throw new HttpError(404, MessageKey.PASSENGER_NOT_FOUND);
    assertSiteAccess(actor, permission, passenger.site_id);
    return { orgId, passenger };
  }

  private async items(
    orgId: string,
    passengers: Passenger[],
  ): Promise<{ items: PassengerListItem[]; guardians: GuardianRow[] }> {
    const ids = passengers.map((p) => p.id);
    const today = await this.orgToday(orgId);
    const [sites, guardians, transport] = await Promise.all([
      this.repos.sites.findByIds(orgId, [
        ...new Set(passengers.map((p) => p.site_id)),
      ]),
      this.repos.guardians.forPassengers(orgId, ids),
      this.repos.assignments.currentFor(orgId, ids, today),
    ]);
    const siteOf = new Map<string, NamedRef>(
      sites.map((s) => [s.id, { id: s.id, name: s.name }]),
    );
    const items = passengers.map((p): PassengerListItem => {
      const primary = guardians.find((g) => g.passenger_id === p.id);
      const current = transport.get(p.id);
      const view = current ? toTransportView(current) : null;
      return {
        id: p.id,
        site: siteOf.get(p.site_id) ?? { id: p.site_id, name: "" },
        externalId: p.external_id,
        firstName: p.first_name,
        lastName: p.last_name,
        name: fullName(p),
        profile: toProfileView(p.profile),
        photoUrl: p.photo_url,
        photoFileId: p.photo_file_id ?? null,
        status: p.status,
        primaryGuardian: primary
          ? {
              userId: primary.user_id,
              name: primary.name,
              phone: primary.phone,
            }
          : null,
        transport: view ? { pickup: view.pickup, drop: view.drop } : null,
        createdAt: p.created_at.toISOString(),
      };
    });
    return { items, guardians };
  }

  async toDetail(
    orgId: string,
    passenger: Passenger,
  ): Promise<PassengerDetail> {
    const {
      items: [item],
      guardians,
    } = await this.items(orgId, [passenger]);
    return {
      ...item,
      guardians: guardians.map(toGuardianView),
      updatedAt: passenger.updated_at.toISOString(),
    };
  }

  /** 409 passenger.planLimit when one more counted passenger would exceed the plan (call with the org locked). */
  async assertWithinPlan(
    repos: PassengerRepos,
    orgId: string,
    adding = 1,
  ): Promise<void> {
    const { limits } = await this.entitlements.forOrg(orgId);
    if (limits.passengers === null) return;
    const used = await repos.passengers.countCounted(orgId);
    if (used + adding > limits.passengers) {
      throw new HttpError(409, MessageKey.PASSENGER_PLAN_LIMIT, {
        limit: limits.passengers,
      });
    }
  }

  async list(
    actor: Actor,
    query: ListQuery,
  ): Promise<ListResult<PassengerListItem>> {
    const orgId = getActorOrgId(actor);
    const { data, total } = await this.repos.passengers.paginatePassengers(
      orgId,
      {
        page: query.page,
        pageSize: query.pageSize,
        search: query.search,
        siteIds: query.filters.siteId,
        statuses: query.filters.status,
        grades: query.filters.grade,
        routeIds: query.filters.routeId,
        today: await this.orgToday(orgId),
        visibleSiteIds: siteFilter(actor, "passenger.view"),
      },
    );
    return toListResult(
      (await this.items(orgId, data)).items,
      total,
      query.page,
      query.pageSize,
    );
  }

  async detail(actor: Actor, id: string): Promise<PassengerDetail> {
    const { orgId, passenger } = await this.load(actor, id, "passenger.view");
    return this.toDetail(orgId, passenger);
  }

  async create(
    actor: Actor,
    body: CreatePassengerBody,
  ): Promise<PassengerDetail> {
    const orgId = getActorOrgId(actor);
    assertSiteAccess(actor, "passenger.manage", body.siteId);
    if (!(await this.repos.sites.findById(orgId, body.siteId))) {
      throw new HttpError(404, MessageKey.SITE_NOT_FOUND);
    }
    const status = body.status ?? "ACTIVE";
    const passenger = await this.transaction(async (repos) => {
      await repos.passengers.lockOrganization(orgId);
      if (status !== "LEFT") await this.assertWithinPlan(repos, orgId);
      if (
        await repos.passengers.findByExternalId(
          orgId,
          body.siteId,
          body.externalId,
        )
      ) {
        throw new HttpError(409, MessageKey.PASSENGER_EXTERNAL_ID_TAKEN);
      }
      try {
        return await repos.passengers.insert(orgId, {
          site_id: body.siteId,
          external_id: body.externalId,
          first_name: body.firstName,
          last_name: body.lastName ?? null,
          photo_url: body.photoUrl ?? null,
          photo_file_id: null,
          profile: patchProfile({}, body.profile),
          status,
          created_at: new Date(),
          updated_at: new Date(),
        });
      } catch (error) {
        if (isUniqueViolation(error, "passengers_site_external_uidx")) {
          throw new HttpError(409, MessageKey.PASSENGER_EXTERNAL_ID_TAKEN);
        }
        throw error;
      }
    });
    return this.toDetail(orgId, passenger);
  }

  async update(
    actor: Actor,
    id: string,
    body: UpdatePassengerBody,
  ): Promise<PassengerDetail> {
    const { orgId, passenger } = await this.load(actor, id, "passenger.manage");
    if (
      body.photoFileId !== undefined &&
      body.photoFileId !== passenger.photo_file_id
    ) {
      await this.repos.files.assertUsable(
        actor,
        orgId,
        body.photoFileId,
        "PASSENGER_PHOTO",
        "passenger.manage",
        "photoFileId",
      );
    }
    const updated = await this.transaction(async (repos) => {
      // Coming back from LEFT counts against the plan again.
      if (
        passenger.status === "LEFT" &&
        body.status &&
        body.status !== "LEFT"
      ) {
        await repos.passengers.lockOrganization(orgId);
        await this.assertWithinPlan(repos, orgId);
      }
      if (body.status === "LEFT" && passenger.status !== "LEFT") {
        await repos.assignments.endFrom(
          orgId,
          passenger.id,
          await this.orgToday(orgId, repos),
        );
      }
      return repos.passengers.update(orgId, passenger.id, {
        ...(body.firstName !== undefined ? { first_name: body.firstName } : {}),
        ...(body.lastName !== undefined ? { last_name: body.lastName } : {}),
        ...(body.photoUrl !== undefined ? { photo_url: body.photoUrl } : {}),
        ...(body.photoFileId !== undefined
          ? { photo_file_id: body.photoFileId }
          : {}),
        ...(body.profile !== undefined
          ? { profile: patchProfile(passenger.profile, body.profile) }
          : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        updated_at: new Date(),
      });
    });
    if (!updated) throw new HttpError(404, MessageKey.PASSENGER_NOT_FOUND);
    return this.toDetail(orgId, updated);
  }

  /** "Delete" keeps the record (attendance refers to it): status LEFT, transport ended. */
  async remove(actor: Actor, id: string): Promise<void> {
    await this.update(actor, id, { status: "LEFT" as PassengerStatus });
  }

  // --- Guardians ------------------------------------------------------------

  async guardians(actor: Actor, id: string): Promise<GuardianView[]> {
    const { orgId, passenger } = await this.load(actor, id, "passenger.view");
    return (
      await this.repos.guardians.forPassengers(orgId, [passenger.id])
    ).map(toGuardianView);
  }

  private async guardianView(
    repos: PassengerRepos,
    orgId: string,
    passengerId: string,
    userId: string,
  ): Promise<GuardianView> {
    const row = (
      await repos.guardians.forPassengers(orgId, [passengerId])
    ).find((g) => g.user_id === userId);
    if (!row) throw new HttpError(404, MessageKey.PASSENGER_GUARDIAN_NOT_FOUND);
    return toGuardianView(row);
  }

  /**
   * A rider using transport keeps at least one guardian who receives alerts
   * (the old STU rule). `links` is the guardian set after the change.
   */
  private async assertAlertRecipient(
    repos: PassengerRepos,
    orgId: string,
    passengerId: string,
    links: { receives_alerts: boolean }[],
  ): Promise<void> {
    if (links.some((l) => l.receives_alerts)) return;
    if (
      await repos.assignments.hasCurrentOrFuture(
        orgId,
        passengerId,
        await this.orgToday(orgId, repos),
      )
    ) {
      throw new HttpError(409, MessageKey.PASSENGER_GUARDIAN_ALERTS_REQUIRED);
    }
  }

  /**
   * Links a guardian by phone: the organisation's existing account with that
   * phone (a sibling's parent) or a new parent account (access module). A
   * second link of the same person updates the link. The first guardian
   * becomes primary.
   */
  async addGuardian(
    actor: Actor,
    id: string,
    body: AddGuardianBody,
  ): Promise<GuardianView> {
    const { orgId, passenger } = await this.load(actor, id, "passenger.manage");
    return this.transaction(async (repos) => {
      await repos.passengers.lockById(orgId, passenger.id);
      const { user } = await repos.parents.ensureParent(orgId, {
        name: body.name,
        phone: body.phone,
        email: body.email ?? null,
      });
      await this.link(repos, orgId, passenger.id, user.id, body);
      return this.guardianView(repos, orgId, passenger.id, user.id);
    });
  }

  /** Creates or updates one guardian link (inside a transaction, passenger locked). */
  async link(
    repos: PassengerRepos,
    orgId: string,
    passengerId: string,
    userId: string,
    body: Pick<AddGuardianBody, "relation" | "isPrimary" | "receivesAlerts">,
  ): Promise<void> {
    const links = await repos.guardians.forPassengers(orgId, [passengerId]);
    const existing = links.find((l) => l.user_id === userId);
    const others = links.filter((l) => l.user_id !== userId);
    const isPrimary =
      body.isPrimary ??
      existing?.is_primary ??
      !others.some((l) => l.is_primary);
    if (isPrimary) await repos.guardians.clearPrimary(orgId, passengerId);
    if (existing) {
      await repos.guardians.update(orgId, existing.id, {
        relation: body.relation,
        is_primary: isPrimary,
        receives_alerts: body.receivesAlerts ?? existing.receives_alerts,
      });
    } else {
      await repos.guardians.insert(orgId, {
        passenger_id: passengerId,
        user_id: userId,
        relation: body.relation,
        is_primary: isPrimary,
        receives_alerts: body.receivesAlerts ?? true,
        created_at: new Date(),
      });
    }
  }

  async updateGuardian(
    actor: Actor,
    id: string,
    userId: string,
    body: UpdateGuardianBody,
  ): Promise<GuardianView> {
    const { orgId, passenger } = await this.load(actor, id, "passenger.manage");
    return this.transaction(async (repos) => {
      await repos.passengers.lockById(orgId, passenger.id);
      const links = await repos.guardians.forPassengers(orgId, [passenger.id]);
      const link = links.find((l) => l.user_id === userId);
      if (!link) {
        throw new HttpError(404, MessageKey.PASSENGER_GUARDIAN_NOT_FOUND);
      }
      if (body.receivesAlerts === false) {
        await this.assertAlertRecipient(
          repos,
          orgId,
          passenger.id,
          links.map((l) => (l.id === link.id ? { receives_alerts: false } : l)),
        );
      }
      if (body.isPrimary === true) {
        await repos.guardians.clearPrimary(orgId, passenger.id);
      }
      await repos.guardians.update(orgId, link.id, {
        ...(body.relation !== undefined ? { relation: body.relation } : {}),
        ...(body.isPrimary !== undefined ? { is_primary: body.isPrimary } : {}),
        ...(body.receivesAlerts !== undefined
          ? { receives_alerts: body.receivesAlerts }
          : {}),
      });
      return this.guardianView(repos, orgId, passenger.id, userId);
    });
  }

  /** Unlinks a guardian (their account stays); the oldest remaining becomes primary. */
  async removeGuardian(
    actor: Actor,
    id: string,
    userId: string,
  ): Promise<void> {
    const { orgId, passenger } = await this.load(actor, id, "passenger.manage");
    await this.transaction(async (repos) => {
      await repos.passengers.lockById(orgId, passenger.id);
      const links = await repos.guardians.forPassengers(orgId, [passenger.id]);
      const link = links.find((l) => l.user_id === userId);
      if (!link) {
        throw new HttpError(404, MessageKey.PASSENGER_GUARDIAN_NOT_FOUND);
      }
      const rest = links.filter((l) => l.id !== link.id);
      await this.assertAlertRecipient(repos, orgId, passenger.id, rest);
      await repos.guardians.delete(orgId, link.id);
      if (link.is_primary && rest.length > 0) {
        const next = [...rest].sort(
          (a, b) => a.created_at.getTime() - b.created_at.getTime(),
        )[0];
        await repos.guardians.update(orgId, next.id, { is_primary: true });
      }
    });
  }

  // --- Transport assignment -------------------------------------------------

  async transport(
    actor: Actor,
    id: string,
  ): Promise<{ current: TransportView | null; history: TransportView[] }> {
    const { orgId, passenger } = await this.load(actor, id, "passenger.view");
    const today = await this.orgToday(orgId);
    const [current, history] = await Promise.all([
      this.repos.assignments.currentFor(orgId, [passenger.id], today),
      this.repos.assignments.history(orgId, passenger.id),
    ]);
    const row = current.get(passenger.id);
    return {
      current: row ? toTransportView(row) : null,
      history: history.map(toTransportView),
    };
  }

  /**
   * Checks a leg: the route is the organisation's, at the passenger's own
   * site (so a SITE-scoped admin can't put a rider on another site's bus),
   * and the stop is on it.
   */
  async assertLeg(
    repos: PassengerRepos,
    orgId: string,
    passenger: Passenger,
    leg: LegInput,
    field: "pickup" | "drop",
  ): Promise<void> {
    const route = await repos.routes.findById(orgId, leg.routeId);
    if (!route) {
      throw new HttpError(404, MessageKey.TRANSPORT_ROUTE_NOT_FOUND, { field });
    }
    if (route.site_id !== passenger.site_id) {
      throw new HttpError(400, MessageKey.PASSENGER_ROUTE_WRONG_SITE, {
        field,
      });
    }
    const stops = await repos.routeStops.forRoutes(orgId, [route.id]);
    if (!stops.some((s) => s.stop_id === leg.stopId)) {
      throw new HttpError(400, MessageKey.PASSENGER_STOP_NOT_ON_ROUTE, {
        field,
      });
    }
  }

  /**
   * Replaces the passenger's assignment from `validFrom` on (the previous one
   * ends the day before; later ones are superseded). Inside a transaction
   * with the passenger locked.
   */
  async writeAssignment(
    repos: PassengerRepos,
    orgId: string,
    actor: Actor,
    passenger: Passenger,
    legs: { pickup: LegInput | null; drop: LegInput | null },
    validFrom: string,
    validTo: string | null,
  ): Promise<TransportRow> {
    if (passenger.status === "LEFT") {
      throw new HttpError(409, MessageKey.PASSENGER_LEFT);
    }
    const links = await repos.guardians.forPassengers(orgId, [passenger.id]);
    if (!links.some((l) => l.receives_alerts)) {
      throw new HttpError(409, MessageKey.PASSENGER_GUARDIAN_ALERTS_REQUIRED);
    }
    if (legs.pickup) {
      await this.assertLeg(repos, orgId, passenger, legs.pickup, "pickup");
    }
    if (legs.drop) {
      await this.assertLeg(repos, orgId, passenger, legs.drop, "drop");
    }
    await repos.assignments.endFrom(orgId, passenger.id, validFrom);
    const row = await repos.assignments.insert(orgId, {
      passenger_id: passenger.id,
      pickup_route_id: legs.pickup?.routeId ?? null,
      pickup_stop_id: legs.pickup?.stopId ?? null,
      drop_route_id: legs.drop?.routeId ?? null,
      drop_stop_id: legs.drop?.stopId ?? null,
      valid_from: validFrom,
      valid_to: validTo,
      created_by: actor.userId,
      created_at: new Date(),
    });
    const [named] = (
      await repos.assignments.history(orgId, passenger.id)
    ).filter((r) => r.id === row.id);
    return named;
  }

  async assignTransport(
    actor: Actor,
    id: string,
    body: AssignTransportBody,
  ): Promise<TransportView> {
    const { orgId, passenger } = await this.load(actor, id, "passenger.manage");
    const row = await this.transaction(async (repos) => {
      const locked = await repos.passengers.lockById(orgId, passenger.id);
      if (!locked) throw new HttpError(404, MessageKey.PASSENGER_NOT_FOUND);
      return this.writeAssignment(
        repos,
        orgId,
        actor,
        locked,
        {
          pickup:
            body.pickupRouteId && body.pickupStopId
              ? { routeId: body.pickupRouteId, stopId: body.pickupStopId }
              : null,
          drop:
            body.dropRouteId && body.dropStopId
              ? { routeId: body.dropRouteId, stopId: body.dropStopId }
              : null,
        },
        body.validFrom,
        body.validTo ?? null,
      );
    });
    return toTransportView(row);
  }

  /** Ends the assignment from today on (it stays in the history). */
  async endTransport(actor: Actor, id: string): Promise<void> {
    const { orgId, passenger } = await this.load(actor, id, "passenger.manage");
    const touched = await this.transaction(async (repos) => {
      await repos.passengers.lockById(orgId, passenger.id);
      return repos.assignments.endFrom(
        orgId,
        passenger.id,
        await this.orgToday(orgId, repos),
      );
    });
    if (touched === 0) {
      throw new HttpError(404, MessageKey.PASSENGER_TRANSPORT_NOT_FOUND);
    }
  }

  // --- Parent read path -----------------------------------------------------

  /** The caller's own children (any tenant user; empty unless they are a guardian). */
  async ofGuardian(actor: Actor) {
    const orgId = getActorOrgId(actor);
    const rows = await this.repos.passengers.ofGuardian(orgId, actor.userId);
    const sites = await this.repos.sites.findByIds(orgId, [
      ...new Set(rows.map((r) => r.site_id)),
    ]);
    const siteOf = new Map(
      sites.map((s) => [s.id, { id: s.id, name: s.name }]),
    );
    return rows.map((r) => ({
      id: r.id,
      name: fullName(r),
      site: siteOf.get(r.site_id) ?? { id: r.site_id, name: "" },
      profile: toProfileView(r.profile),
      status: r.status,
      relation: r.relation,
    }));
  }
}
