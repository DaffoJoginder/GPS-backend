import type { Request, Response } from "express";
import { getActor } from "../../../core/authorization/index.js";
import {
  parseListQuery,
  sendSuccess,
  uuidParam,
} from "../../../core/http/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";
import type {
  CreateStaffBody,
  CreateVehicleBody,
  InstallDeviceBody,
  ReplaceCrewBody,
  UpdateStaffBody,
  UpdateVehicleBody,
} from "../fleet.validation.js";
import type { StaffService } from "../staff.service.js";
import type { VehiclesService } from "../vehicle.service.js";

const vehicleId = (req: Request) =>
  uuidParam(req, "id", MessageKey.FLEET_VEHICLE_NOT_FOUND);
const staffId = (req: Request) =>
  uuidParam(req, "id", MessageKey.FLEET_STAFF_NOT_FOUND);

export function createFleetController(deps: {
  vehicles: VehiclesService;
  staff: StaffService;
}) {
  const { vehicles, staff } = deps;
  return {
    async listVehicles(req: Request, res: Response): Promise<void> {
      const query = parseListQuery(req, { filterKeys: ["status", "siteId"] });
      const result = await vehicles.list(getActor(req), query);
      sendSuccess(res, 200, result.data, result.meta);
    },

    async getVehicle(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await vehicles.detail(getActor(req), vehicleId(req)),
      );
    },

    async createVehicle(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        201,
        await vehicles.create(getActor(req), req.body as CreateVehicleBody),
      );
    },

    async updateVehicle(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await vehicles.update(
          getActor(req),
          vehicleId(req),
          req.body as UpdateVehicleBody,
        ),
      );
    },

    async deleteVehicle(req: Request, res: Response): Promise<void> {
      await vehicles.remove(getActor(req), vehicleId(req));
      res.status(204).send();
    },

    async installDevice(req: Request, res: Response): Promise<void> {
      const { deviceId } = req.body as InstallDeviceBody;
      sendSuccess(
        res,
        200,
        await vehicles.installDevice(getActor(req), vehicleId(req), deviceId),
      );
    },

    async uninstallDevice(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await vehicles.uninstallDevice(getActor(req), vehicleId(req)),
      );
    },

    async installHistory(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await vehicles.installHistory(getActor(req), vehicleId(req)),
      );
    },

    async listDevices(req: Request, res: Response): Promise<void> {
      const query = parseListQuery(req, { filterKeys: ["status"] });
      const result = await vehicles.devices(getActor(req), query);
      sendSuccess(res, 200, result.data, result.meta);
    },

    async getCrew(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await staff.crew(getActor(req), vehicleId(req)));
    },

    async replaceCrew(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await staff.replaceCrew(
          getActor(req),
          vehicleId(req),
          req.body as ReplaceCrewBody,
        ),
      );
    },

    async listStaff(req: Request, res: Response): Promise<void> {
      const query = parseListQuery(req, {
        filterKeys: ["kind", "status", "siteId"],
      });
      const result = await staff.list(getActor(req), query);
      sendSuccess(res, 200, result.data, result.meta);
    },

    async getStaff(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await staff.detail(getActor(req), staffId(req)));
    },

    async createStaff(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        201,
        await staff.create(getActor(req), req.body as CreateStaffBody),
      );
    },

    async updateStaff(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await staff.update(
          getActor(req),
          staffId(req),
          req.body as UpdateStaffBody,
        ),
      );
    },
  };
}
