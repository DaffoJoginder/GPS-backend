import { auditActor } from "../../core/audit/index.js";
import {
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
  withDirectoryChanges,
  type DeviceDirectory,
} from "../platform/index.js";
import { assertReach, assertTargetSite } from "./fleet-scope.js";
import {
  toInstallView,
  type InstallView,
  type OrgDeviceView,
  type SiteRef,
  type Vehicle,
  type VehicleDetail,
  type VehicleListItem,
} from "./fleet.model.js";
import type { FleetRepos } from "./fleet.repos.js";
import type {
  CreateVehicleBody,
  UpdateVehicleBody,
} from "./fleet.validation.js";

/**
 * Vehicles, and installing the organisation's trackers on them. Scope: a
 * vehicle at a site needs the route's permission there; a vehicle without a
 * site needs it org-wide (fleet-scope.ts).
 */
export class VehiclesService {
  constructor(
    private readonly repos: FleetRepos,
    private readonly transaction: TransactionRunner<FleetRepos>,
    private readonly entitlements: EntitlementsProvider,
    private readonly directory: DeviceDirectory,
  ) {}

  private async load(
    actor: Actor,
    id: string,
    permission: TenantPermission,
  ): Promise<{ orgId: string; vehicle: Vehicle }> {
    const orgId = getActorOrgId(actor);
    const vehicle = await this.repos.vehicles.findById(orgId, id);
    if (!vehicle) throw new HttpError(404, MessageKey.FLEET_VEHICLE_NOT_FOUND);
    assertReach(actor, permission, vehicle.site_id);
    return { orgId, vehicle };
  }

  /** The site must exist (and not be deleted) in the actor's organisation. */
  private async assertSiteExists(orgId: string, siteId: string | null) {
    if (siteId && !(await this.repos.sites.findById(orgId, siteId))) {
      throw new HttpError(404, MessageKey.SITE_NOT_FOUND);
    }
  }

  private async listItems(
    orgId: string,
    vehicles: Vehicle[],
  ): Promise<VehicleListItem[]> {
    const ids = vehicles.map((v) => v.id);
    const siteIds = [
      ...new Set(vehicles.flatMap((v) => (v.site_id ? [v.site_id] : []))),
    ];
    const [sites, installs, crew] = await Promise.all([
      this.repos.sites.findByIds(orgId, siteIds),
      this.repos.installs.activeForVehicles(orgId, ids),
      this.repos.crew.crewFor(orgId, ids),
    ]);
    const siteOf = new Map<string, SiteRef>(
      sites.map((s) => [s.id, { id: s.id, name: s.name }]),
    );
    const installOf = new Map(installs.map((i) => [i.vehicle_id, i]));
    return vehicles.map((v) => {
      const install = installOf.get(v.id);
      const vehicleCrew = crew.filter((c) => c.vehicle_id === v.id);
      const driver = vehicleCrew.find(
        (c) => c.role === "PRIMARY" && c.kind === "DRIVER",
      );
      return {
        id: v.id,
        registrationNumber: v.registration_number,
        type: v.type,
        make: v.make,
        model: v.model,
        status: v.status,
        seatingCapacity: v.seating_capacity,
        site: v.site_id ? (siteOf.get(v.site_id) ?? null) : null,
        device: install
          ? {
              id: install.device_id,
              imei: install.imei,
              installedAt: install.installed_at.toISOString(),
            }
          : null,
        driver: driver ? { id: driver.staff_id, name: driver.name } : null,
        staffCount: vehicleCrew.length,
        createdAt: v.created_at.toISOString(),
      };
    });
  }

  private async toDetail(
    orgId: string,
    vehicle: Vehicle,
  ): Promise<VehicleDetail> {
    const [item] = await this.listItems(orgId, [vehicle]);
    return {
      ...item,
      year: vehicle.year,
      colour: vehicle.colour,
      fuel: vehicle.fuel,
      overspeedLimitKmh: vehicle.overspeed_limit_kmh,
      updatedAt: vehicle.updated_at.toISOString(),
    };
  }

  async list(
    actor: Actor,
    query: ListQuery,
  ): Promise<ListResult<VehicleListItem>> {
    const orgId = getActorOrgId(actor);
    const { data, total } = await this.repos.vehicles.paginateVehicles(orgId, {
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      statuses: query.filters.status,
      siteIds: query.filters.siteId,
      visibleSiteIds: siteFilter(actor, "vehicle.view"),
    });
    return toListResult(
      await this.listItems(orgId, data),
      total,
      query.page,
      query.pageSize,
    );
  }

  async detail(actor: Actor, id: string): Promise<VehicleDetail> {
    const { orgId, vehicle } = await this.load(actor, id, "vehicle.view");
    return this.toDetail(orgId, vehicle);
  }

  async create(actor: Actor, body: CreateVehicleBody): Promise<VehicleDetail> {
    const orgId = getActorOrgId(actor);
    const siteId = body.siteId ?? null;
    assertTargetSite(actor, "vehicle.manage", siteId);
    await this.assertSiteExists(orgId, siteId);

    const vehicle = await this.transaction(async (repos) => {
      // One creator at a time per organisation, so two requests can't both
      // take the last vehicle the plan allows.
      await repos.vehicles.lockOrganization(orgId);
      const { limits } = await this.entitlements.forOrg(orgId);
      if (limits.vehicles !== null) {
        const used = await repos.vehicles.countLive(orgId);
        if (used >= limits.vehicles) {
          throw new HttpError(409, MessageKey.FLEET_PLAN_VEHICLE_LIMIT, {
            limit: limits.vehicles,
          });
        }
      }
      if (
        await repos.vehicles.findByRegistration(orgId, body.registrationNumber)
      ) {
        throw new HttpError(409, MessageKey.FLEET_REGISTRATION_TAKEN);
      }
      try {
        return await repos.vehicles.insert(orgId, {
          site_id: siteId,
          registration_number: body.registrationNumber,
          type: body.type,
          make: body.make ?? null,
          model: body.model ?? null,
          year: body.year ?? null,
          seating_capacity: body.seatingCapacity,
          colour: body.colour ?? null,
          fuel: body.fuel ?? null,
          overspeed_limit_kmh: body.overspeedLimitKmh ?? null,
          status: body.status ?? "ACTIVE",
          deleted_at: null,
          created_at: new Date(),
          updated_at: new Date(),
        });
      } catch (error) {
        if (isUniqueViolation(error, "vehicles_org_registration_uidx")) {
          throw new HttpError(409, MessageKey.FLEET_REGISTRATION_TAKEN);
        }
        throw error;
      }
    });
    return this.toDetail(orgId, vehicle);
  }

  async update(
    actor: Actor,
    id: string,
    body: UpdateVehicleBody,
  ): Promise<VehicleDetail> {
    const { orgId, vehicle } = await this.load(actor, id, "vehicle.manage");
    if (body.siteId !== undefined && body.siteId !== vehicle.site_id) {
      // Moving a vehicle needs reach over the site it goes to as well.
      assertTargetSite(actor, "vehicle.manage", body.siteId);
      await this.assertSiteExists(orgId, body.siteId);
    }
    const updated = await this.repos.vehicles.update(orgId, vehicle.id, {
      ...(body.siteId !== undefined ? { site_id: body.siteId } : {}),
      ...(body.type !== undefined ? { type: body.type } : {}),
      ...(body.make !== undefined ? { make: body.make } : {}),
      ...(body.model !== undefined ? { model: body.model } : {}),
      ...(body.year !== undefined ? { year: body.year } : {}),
      ...(body.seatingCapacity !== undefined
        ? { seating_capacity: body.seatingCapacity }
        : {}),
      ...(body.colour !== undefined ? { colour: body.colour } : {}),
      ...(body.fuel !== undefined ? { fuel: body.fuel } : {}),
      ...(body.overspeedLimitKmh !== undefined
        ? { overspeed_limit_kmh: body.overspeedLimitKmh }
        : {}),
      ...(body.status !== undefined ? { status: body.status } : {}),
      updated_at: new Date(),
    });
    if (!updated) throw new HttpError(404, MessageKey.FLEET_VEHICLE_NOT_FOUND);
    return this.toDetail(orgId, updated);
  }

  /** Soft delete; the tracker must be uninstalled first. Its crew links go with it. */
  async remove(actor: Actor, id: string): Promise<void> {
    const { orgId, vehicle } = await this.load(actor, id, "vehicle.manage");
    await this.transaction(async (repos) => {
      if (!(await repos.vehicles.lockById(orgId, vehicle.id))) {
        throw new HttpError(404, MessageKey.FLEET_VEHICLE_NOT_FOUND);
      }
      const [active] = await repos.installs.activeForVehicles(orgId, [
        vehicle.id,
      ]);
      if (active) throw new HttpError(409, MessageKey.FLEET_VEHICLE_HAS_DEVICE);
      await repos.crew.replaceForVehicle(orgId, vehicle.id, []);
      await repos.vehicles.softDelete(orgId, vehicle.id);
    });
  }

  /**
   * Installs one of the organisation's free (ALLOCATED) trackers. The
   * vehicle row is locked for the transaction and the device flips with a
   * conditional UPDATE, so concurrent installs can't put two devices on one
   * vehicle or one device on two vehicles; the partial unique indexes on
   * vehicle_devices back that up. The gateway mapping is written as the
   * transaction's last step and workers hear about it after commit
   * (withDirectoryChanges).
   */
  async installDevice(
    actor: Actor,
    vehicleId: string,
    deviceId: string,
  ): Promise<VehicleDetail> {
    const { orgId } = await this.load(actor, vehicleId, "device.assign");
    const vehicle = await withDirectoryChanges(this.directory, (stage) =>
      this.transaction(async (repos) => {
        const locked = await repos.vehicles.lockById(orgId, vehicleId);
        if (!locked)
          throw new HttpError(404, MessageKey.FLEET_VEHICLE_NOT_FOUND);
        const [active] = await repos.installs.activeForVehicles(orgId, [
          locked.id,
        ]);
        if (active)
          throw new HttpError(409, MessageKey.FLEET_VEHICLE_HAS_DEVICE);

        const device = await repos.devices.markInstalled(orgId, deviceId);
        if (!device) {
          const current = await repos.devices.findById(orgId, deviceId);
          if (!current) {
            throw new HttpError(404, MessageKey.FLEET_DEVICE_NOT_FOUND);
          }
          throw new HttpError(
            409,
            current.status === "INSTALLED"
              ? MessageKey.FLEET_DEVICE_INSTALLED
              : MessageKey.FLEET_DEVICE_NOT_AVAILABLE,
          );
        }
        try {
          await repos.installs.insert(orgId, {
            vehicle_id: locked.id,
            device_id: device.id,
            installed_at: new Date(),
            removed_at: null,
            installed_by: actor.userId,
            removed_by: null,
          });
        } catch (error) {
          if (isUniqueViolation(error, "vehicle_devices_active_device_uidx")) {
            throw new HttpError(409, MessageKey.FLEET_DEVICE_INSTALLED);
          }
          if (isUniqueViolation(error, "vehicle_devices_active_vehicle_uidx")) {
            throw new HttpError(409, MessageKey.FLEET_VEHICLE_HAS_DEVICE);
          }
          throw error;
        }
        await repos.audit.record({
          orgId,
          actor: auditActor(actor),
          action: "DEVICE_INSTALLED",
          entityType: "vehicle",
          entityId: locked.id,
          data: { deviceId: device.id, imei: device.imei },
        });
        await stage(
          [device.imei],
          () => this.directory.mapVehicle(device.imei, locked.id),
          () => this.directory.unmapVehicle(device.imei),
        );
        return locked;
      }),
    );
    return this.toDetail(orgId, vehicle);
  }

  /** Ends the current install; the tracker goes back to the organisation's free devices (still known to the gateway). */
  async uninstallDevice(
    actor: Actor,
    vehicleId: string,
  ): Promise<VehicleDetail> {
    const { orgId } = await this.load(actor, vehicleId, "device.assign");
    const vehicle = await withDirectoryChanges(this.directory, (stage) =>
      this.transaction(async (repos) => {
        const locked = await repos.vehicles.lockById(orgId, vehicleId);
        if (!locked)
          throw new HttpError(404, MessageKey.FLEET_VEHICLE_NOT_FOUND);
        const [active] = await repos.installs.activeForVehicles(orgId, [
          locked.id,
        ]);
        if (!active)
          throw new HttpError(409, MessageKey.FLEET_VEHICLE_NO_DEVICE);
        if (!(await repos.installs.close(orgId, active.id, actor.userId))) {
          throw new HttpError(409, MessageKey.FLEET_VEHICLE_NO_DEVICE);
        }
        await repos.devices.markUninstalled(orgId, active.device_id);
        await repos.audit.record({
          orgId,
          actor: auditActor(actor),
          action: "DEVICE_REMOVED",
          entityType: "vehicle",
          entityId: locked.id,
          data: { deviceId: active.device_id, imei: active.imei },
        });
        await stage(
          [active.imei],
          () => this.directory.unmapVehicle(active.imei),
          () => this.directory.mapVehicle(active.imei, locked.id),
        );
        return locked;
      }),
    );
    return this.toDetail(orgId, vehicle);
  }

  async installHistory(
    actor: Actor,
    vehicleId: string,
  ): Promise<InstallView[]> {
    const { orgId, vehicle } = await this.load(actor, vehicleId, "device.view");
    return (await this.repos.installs.historyForVehicle(orgId, vehicle.id)).map(
      toInstallView,
    );
  }

  /**
   * The organisation's trackers with the vehicle each is on. A SITE-scoped
   * actor sees free devices plus those installed at their sites.
   */
  async devices(
    actor: Actor,
    query: ListQuery,
  ): Promise<ListResult<OrgDeviceView>> {
    const orgId = getActorOrgId(actor);
    const { data, total } = await this.repos.devices.paginateDevices(orgId, {
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      statuses: query.filters.status,
      visibleSiteIds: siteFilter(actor, "device.view"),
    });
    const installs = await this.repos.installs.activeForDevices(
      orgId,
      data.map((d) => d.id),
    );
    const vehicles = await this.repos.vehicles.findByIds(
      orgId,
      installs.map((i) => i.vehicle_id),
    );
    const registration = new Map(
      vehicles.map((v) => [v.id, v.registration_number]),
    );
    const vehicleOf = new Map(installs.map((i) => [i.device_id, i.vehicle_id]));
    return toListResult(
      data.map((d) => {
        const vehicleId = vehicleOf.get(d.id);
        return {
          id: d.id,
          imei: d.imei,
          protocol: d.protocol,
          model: d.model,
          simNumber: d.sim_number,
          status: d.status,
          vehicle: vehicleId
            ? {
                id: vehicleId,
                registrationNumber: registration.get(vehicleId) ?? "",
              }
            : null,
        };
      }),
      total,
      query.page,
      query.pageSize,
    );
  }
}
