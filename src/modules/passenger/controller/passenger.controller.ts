import type { Request, Response } from "express";
import { getActor } from "../../../core/authorization/index.js";
import {
  HttpError,
  parseListQuery,
  readTextBody,
  sendSuccess,
  uuidParam,
} from "../../../core/http/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";
import type { AttendanceService } from "../attendance.service.js";
import type { ImportService } from "../import.service.js";
import { IMPORT_MAX_BYTES } from "../passenger.model.js";
import type { PassengersService } from "../passenger.service.js";
import type {
  AddGuardianBody,
  AssignTransportBody,
  CreatePassengerBody,
  MarkAttendanceBatchBody,
  MarkInput,
  UpdateGuardianBody,
  UpdatePassengerBody,
} from "../passenger.validation.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const passengerId = (req: Request) =>
  uuidParam(req, "id", MessageKey.PASSENGER_NOT_FOUND);
const guardianId = (req: Request) =>
  uuidParam(req, "userId", MessageKey.PASSENGER_GUARDIAN_NOT_FOUND);
const tripId = (req: Request) =>
  uuidParam(req, "id", MessageKey.TRANSPORT_TRIP_NOT_FOUND);
const jobId = (req: Request) =>
  uuidParam(req, "id", MessageKey.PASSENGER_IMPORT_JOB_NOT_FOUND);

export function createPassengerController(deps: {
  passengers: PassengersService;
  imports: ImportService;
  attendance: AttendanceService;
}) {
  const { passengers, imports, attendance } = deps;
  return {
    async list(req: Request, res: Response): Promise<void> {
      const query = parseListQuery(req, {
        filterKeys: ["siteId", "status", "grade", "routeId"],
      });
      const result = await passengers.list(getActor(req), query);
      sendSuccess(res, 200, result.data, result.meta);
    },

    async get(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await passengers.detail(getActor(req), passengerId(req)),
      );
    },

    async create(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        201,
        await passengers.create(getActor(req), req.body as CreatePassengerBody),
      );
    },

    async update(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await passengers.update(
          getActor(req),
          passengerId(req),
          req.body as UpdatePassengerBody,
        ),
      );
    },

    async remove(req: Request, res: Response): Promise<void> {
      await passengers.remove(getActor(req), passengerId(req));
      res.status(204).send();
    },

    async listGuardians(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await passengers.guardians(getActor(req), passengerId(req)),
      );
    },

    async addGuardian(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        201,
        await passengers.addGuardian(
          getActor(req),
          passengerId(req),
          req.body as AddGuardianBody,
        ),
      );
    },

    async updateGuardian(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await passengers.updateGuardian(
          getActor(req),
          passengerId(req),
          guardianId(req),
          req.body as UpdateGuardianBody,
        ),
      );
    },

    async removeGuardian(req: Request, res: Response): Promise<void> {
      await passengers.removeGuardian(
        getActor(req),
        passengerId(req),
        guardianId(req),
      );
      res.status(204).send();
    },

    async getTransport(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await passengers.transport(getActor(req), passengerId(req)),
      );
    },

    async assignTransport(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await passengers.assignTransport(
          getActor(req),
          passengerId(req),
          req.body as AssignTransportBody,
        ),
      );
    },

    async endTransport(req: Request, res: Response): Promise<void> {
      await passengers.endTransport(getActor(req), passengerId(req));
      res.status(204).send();
    },

    /** Raw CSV body (Content-Type text/csv), read here with a byte cap. */
    async importCsv(req: Request, res: Response): Promise<void> {
      const actor = getActor(req);
      const siteId = req.query.siteId;
      if (typeof siteId !== "string" || !UUID.test(siteId)) {
        req.resume();
        throw new HttpError(400, MessageKey.PASSENGER_INVALID_REQUEST);
      }
      const rawName = req.query.fileName;
      const fileName =
        typeof rawName === "string" && rawName.trim()
          ? rawName.trim().slice(0, 200)
          : null;
      const text = await readTextBody(
        req,
        IMPORT_MAX_BYTES,
        MessageKey.PASSENGER_IMPORT_TOO_LARGE,
      );
      sendSuccess(
        res,
        201,
        await imports.import(actor, siteId, fileName, text),
      );
    },

    async listImportJobs(req: Request, res: Response): Promise<void> {
      const query = parseListQuery(req, { filterKeys: [] });
      const result = await imports.jobs(getActor(req), query);
      sendSuccess(res, 200, result.data, result.meta);
    },

    async getImportJob(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await imports.job(getActor(req), jobId(req)));
    },

    async myChildren(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await passengers.ofGuardian(getActor(req)));
    },

    async roster(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await attendance.roster(getActor(req), tripId(req)),
      );
    },

    async mark(req: Request, res: Response): Promise<void> {
      const result = await attendance.mark(
        getActor(req),
        tripId(req),
        req.body as MarkInput,
      );
      sendSuccess(res, result.result === "recorded" ? 201 : 200, result);
    },

    async markBatch(req: Request, res: Response): Promise<void> {
      const { marks } = req.body as MarkAttendanceBatchBody;
      sendSuccess(
        res,
        200,
        await attendance.markMany(getActor(req), tripId(req), marks),
      );
    },
  };
}
