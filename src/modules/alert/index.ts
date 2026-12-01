// Public API of the alert module: other modules and the entry points import only from here.
import type { Knex } from "knex";
import type { Logger } from "pino";
import type { EntitlementsProvider } from "../../core/authorization/index.js";
import type { RealtimePublisher } from "../../core/realtime/index.js";
import { AlertEngine } from "./alert-engine.js";
import { AlertRaiser } from "./alert-raiser.js";

export { createAlertRouter } from "./route/index.js";
export { AlertEngine } from "./alert-engine.js";
export { AlertRaiser } from "./alert-raiser.js";
export type { RaiseInput, RaiseOutcome } from "./alert-raiser.js";
export {
  ALERT_STATUSES,
  ALERT_TYPES,
  TYPE_DEFAULTS,
  mapDeviceAlarm,
} from "./alert-types.js";
export type { AlertType, AlertStatus, AlertSource } from "./alert-types.js";
export {
  decideRaise,
  effectiveRule,
  evaluateOverspeed,
  batteryVerdict,
  powerVerdict,
} from "./engine.js";
export type { AlertView, AlertRuleView } from "./alert.model.js";

/**
 * The engine the telemetry worker plugs in as its TelemetryObserver and
 * DeviceAlarmSink; `start()` runs the offline / catch-up sweep.
 */
export function createAlertEngine(deps: {
  db: Knex;
  entitlements: EntitlementsProvider;
  publisher: RealtimePublisher;
  logger: Logger;
  maxAttempts: number;
  sweepIntervalSeconds: number;
  offlineMaxAgeHours: number;
}): AlertEngine {
  return new AlertEngine(
    deps.db,
    new AlertRaiser(
      deps.db,
      deps.entitlements,
      deps.publisher,
      deps.logger,
      deps.maxAttempts,
    ),
    deps.logger,
    {
      sweepIntervalMs: deps.sweepIntervalSeconds * 1000,
      offlineMaxAgeHours: deps.offlineMaxAgeHours,
    },
  );
}
