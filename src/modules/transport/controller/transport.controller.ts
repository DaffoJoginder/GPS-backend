import type { Request, Response } from "express";
import { getActor } from "../../../core/authorization/index.js";
import {
  parseListQuery,
  sendSuccess,
  uuidParam,
} from "../../../core/http/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";
import type { RoutesService } from "../route.service.js";
import type { StopsService } from "../stop.service.js";
import type { TripsService } from "../trip.service.js";
import type {
  CancelTripBody,
  CreateRouteBody,
  CreateStopBody,
  GenerateTripsBody,
  ReassignTripBody,
  ReplaceRouteStopsBody,
  UpdateRouteBody,
  UpdateStopBody,
} from "../transport.validation.js";

const stopId = (req: Request) =>
  uuidParam(req, "id", MessageKey.TRANSPORT_STOP_NOT_FOUND);
const routeId = (req: Request) =>
  uuidParam(req, "id", MessageKey.TRANSPORT_ROUTE_NOT_FOUND);
const tripId = (req: Request) =>
  uuidParam(req, "id", MessageKey.TRANSPORT_TRIP_NOT_FOUND);

export function createTransportController(deps: {
  stops: StopsService;
  routes: RoutesService;
  trips: TripsService;
}) {
  const { stops, routes, trips } = deps;
  return {
    async listStops(req: Request, res: Response): Promise<void> {
      const query = parseListQuery(req, { filterKeys: ["siteId"] });
      const result = await stops.list(getActor(req), query);
      sendSuccess(res, 200, result.data, result.meta);
    },

    async getStop(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await stops.detail(getActor(req), stopId(req)));
    },

    async createStop(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        201,
        await stops.create(getActor(req), req.body as CreateStopBody),
      );
    },

    async updateStop(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await stops.update(
          getActor(req),
          stopId(req),
          req.body as UpdateStopBody,
        ),
      );
    },

    async deleteStop(req: Request, res: Response): Promise<void> {
      await stops.remove(getActor(req), stopId(req));
      res.status(204).send();
    },

    async listRoutes(req: Request, res: Response): Promise<void> {
      const query = parseListQuery(req, {
        filterKeys: ["siteId", "shift", "direction", "active"],
      });
      const result = await routes.list(getActor(req), query);
      sendSuccess(res, 200, result.data, result.meta);
    },

    async getRoute(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await routes.detail(getActor(req), routeId(req)));
    },

    async createRoute(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        201,
        await routes.create(getActor(req), req.body as CreateRouteBody),
      );
    },

    async updateRoute(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await routes.update(
          getActor(req),
          routeId(req),
          req.body as UpdateRouteBody,
        ),
      );
    },

    async deleteRoute(req: Request, res: Response): Promise<void> {
      await routes.remove(getActor(req), routeId(req));
      res.status(204).send();
    },

    async replaceRouteStops(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await routes.replaceStops(
          getActor(req),
          routeId(req),
          req.body as ReplaceRouteStopsBody,
        ),
      );
    },

    async listTrips(req: Request, res: Response): Promise<void> {
      const query = parseListQuery(req, {
        filterKeys: ["date", "siteId", "routeId", "status"],
      });
      const result = await trips.list(getActor(req), query);
      sendSuccess(res, 200, result.data, result.meta);
    },

    async getTrip(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await trips.detail(getActor(req), tripId(req)));
    },

    async generateTrips(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await trips.generate(getActor(req), req.body as GenerateTripsBody),
      );
    },

    async startTrip(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await trips.start(getActor(req), tripId(req)));
    },

    async endTrip(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await trips.end(getActor(req), tripId(req)));
    },

    async cancelTrip(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await trips.cancel(
          getActor(req),
          tripId(req),
          req.body as CancelTripBody,
        ),
      );
    },

    async reassignTrip(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await trips.reassign(
          getActor(req),
          tripId(req),
          req.body as ReassignTripBody,
        ),
      );
    },
  };
}
