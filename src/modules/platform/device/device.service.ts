import {
  HttpError,
  toListResult,
  type ListQuery,
  type ListResult,
} from "../../../core/http/index.js";
import type { TransactionRunner } from "../../../core/repository/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";
import { orgAllowsLogin } from "../../auth/index.js";
import type { PlatformRepos } from "../platform.repos.js";
import {
  withDirectoryChanges,
  type DeviceDirectory,
} from "./device-directory.js";
import {
  DEFAULT_MODEL,
  DEVICE_PROTOCOLS,
  IMEI_PATTERN,
  toDeviceView,
  type Device,
  type DeviceProtocol,
  type DeviceView,
  type NewDevice,
} from "./device.model.js";
import type {
  AllocateDevicesBody,
  BulkDevicesBody,
  CreateDeviceBody,
} from "./device.validation.js";

export interface BulkRowError {
  /** Index into the request's `devices`. */
  index: number;
  imei: string;
  messageKey: MessageKey;
}

export interface BulkResult {
  created: DeviceView[];
  errors: BulkRowError[];
}

function isProtocol(value: string): value is DeviceProtocol {
  return (DEVICE_PROTOCOLS as readonly string[]).includes(value);
}

/**
 * Platform tracker inventory: add (one or many), list, allocate to an
 * organisation, return to stock. Allocation changes are mirrored to the
 * gateway's allow-list through the DeviceDirectory port.
 */
export class DevicesService {
  constructor(
    private readonly repos: PlatformRepos,
    private readonly transaction: TransactionRunner<PlatformRepos>,
    private readonly directory: DeviceDirectory,
  ) {}

  private async views(devices: Device[]): Promise<DeviceView[]> {
    const orgIds = [
      ...new Set(devices.flatMap((d) => d.organization_id ?? [])),
    ];
    const orgs = await this.repos.orgs.findByIds(orgIds);
    const names = new Map(orgs.map((o) => [o.id, o.name]));
    return devices.map((d) =>
      toDeviceView(
        d,
        d.organization_id ? (names.get(d.organization_id) ?? null) : null,
      ),
    );
  }

  async list(query: ListQuery): Promise<ListResult<DeviceView>> {
    const { data, total } = await this.repos.devices.paginateDevices({
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      statuses: query.filters.status,
      protocols: query.filters.protocol,
      organizationIds: query.filters.organizationId,
    });
    return toListResult(
      await this.views(data),
      total,
      query.page,
      query.pageSize,
    );
  }

  async create(body: CreateDeviceBody): Promise<DeviceView> {
    const [created] = await this.repos.devices.insertNew([
      {
        imei: body.imei,
        protocol: body.protocol,
        model: body.model ?? DEFAULT_MODEL[body.protocol],
        sim_number: body.simNumber ?? null,
      },
    ]);
    if (!created) {
      throw new HttpError(409, MessageKey.PLATFORM_DEVICE_IMEI_TAKEN);
    }
    return toDeviceView(created);
  }

  /** Adds every valid row; each rejected row is reported with its index and a message key. */
  async bulkCreate(body: BulkDevicesBody): Promise<BulkResult> {
    const errors: BulkRowError[] = [];
    const accepted: { index: number; row: NewDevice }[] = [];
    const seen = new Set<string>();
    body.devices.forEach((input, index) => {
      const reject = (messageKey: MessageKey) =>
        errors.push({ index, imei: input.imei, messageKey });
      if (!IMEI_PATTERN.test(input.imei)) {
        return reject(MessageKey.PLATFORM_DEVICE_IMEI_INVALID);
      }
      if (!isProtocol(input.protocol)) {
        return reject(MessageKey.PLATFORM_INVALID_REQUEST);
      }
      if (seen.has(input.imei)) {
        return reject(MessageKey.PLATFORM_DEVICE_DUPLICATE_IN_BATCH);
      }
      seen.add(input.imei);
      accepted.push({
        index,
        row: {
          imei: input.imei,
          protocol: input.protocol,
          model: input.model ?? DEFAULT_MODEL[input.protocol],
          sim_number: input.simNumber ?? null,
        },
      });
    });

    const created = await this.repos.devices.insertNew(
      accepted.map((a) => a.row),
    );
    const createdImeis = new Set(created.map((d) => d.imei));
    for (const { index, row } of accepted) {
      if (!createdImeis.has(row.imei)) {
        errors.push({
          index,
          imei: row.imei,
          messageKey: MessageKey.PLATFORM_DEVICE_IMEI_TAKEN,
        });
      }
    }
    errors.sort((a, b) => a.index - b.index);
    return { created: created.map((d) => toDeviceView(d)), errors };
  }

  /**
   * All or nothing: every named device must be in stock. The conditional
   * UPDATE moves only IN_STOCK rows, so a device already allocated (also by
   * a concurrent request) makes the whole call fail with 409 and nothing
   * changes.
   */
  async allocate(
    actorId: string,
    body: AllocateDevicesBody,
  ): Promise<DeviceView[]> {
    const org = await this.repos.orgs.findById(body.organizationId);
    if (!org) throw new HttpError(404, MessageKey.PLATFORM_ORG_NOT_FOUND);
    if (!orgAllowsLogin(org)) {
      throw new HttpError(409, MessageKey.PLATFORM_ORG_NOT_ACTIVE);
    }
    const found = await this.repos.devices.findByIds(body.deviceIds);
    if (found.length !== body.deviceIds.length) {
      throw new HttpError(404, MessageKey.PLATFORM_DEVICE_NOT_FOUND);
    }
    const moved = await withDirectoryChanges(this.directory, (stage) =>
      this.transaction(async (repos) => {
        const rows = await repos.devices.allocate(body.deviceIds, org.id);
        if (rows.length !== body.deviceIds.length) {
          const ok = new Set(rows.map((r) => r.id));
          throw new HttpError(409, MessageKey.PLATFORM_DEVICE_NOT_IN_STOCK, {
            deviceIds: body.deviceIds.filter((id) => !ok.has(id)),
          });
        }
        for (const row of rows) {
          await repos.auth.audit.record({
            orgId: org.id,
            actor: { type: "PLATFORM_USER", id: actorId },
            action: "DEVICE_ALLOCATED",
            entityType: "device",
            entityId: row.id,
            data: { imei: row.imei },
          });
        }
        const imeis = rows.map((r) => r.imei);
        await stage(
          imeis,
          () => this.directory.markKnown(imeis),
          () => this.directory.forget(imeis),
        );
        return rows;
      }),
    );
    return this.views(moved);
  }

  /** Back to stock: only an allocated device that isn't installed on a vehicle. */
  async deallocate(actorId: string, id: string): Promise<DeviceView> {
    const device = await this.repos.devices.findById(id);
    if (!device) throw new HttpError(404, MessageKey.PLATFORM_DEVICE_NOT_FOUND);
    if (device.status === "INSTALLED") {
      throw new HttpError(409, MessageKey.PLATFORM_DEVICE_INSTALLED);
    }
    const returned = await withDirectoryChanges(this.directory, (stage) =>
      this.transaction(async (repos) => {
        const row = await repos.devices.returnToStock(device.id);
        if (!row) {
          throw new HttpError(409, MessageKey.PLATFORM_DEVICE_NOT_ALLOCATED);
        }
        await repos.auth.audit.record({
          orgId: device.organization_id,
          actor: { type: "PLATFORM_USER", id: actorId },
          action: "DEVICE_RETURNED",
          entityType: "device",
          entityId: row.id,
          data: { imei: row.imei },
        });
        await stage(
          [row.imei],
          () => this.directory.forget([row.imei]),
          () => this.directory.markKnown([row.imei]),
        );
        return row;
      }),
    );
    return toDeviceView(returned);
  }
}
