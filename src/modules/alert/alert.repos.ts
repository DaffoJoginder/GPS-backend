import type { Knex } from "knex";
import { AuditRepository, type AuditLog } from "../../core/audit/index.js";
import {
  bindEventPublisher,
  type BoundEventPublisher,
} from "../../core/events/index.js";
import {
  AlertRulesRepository,
  AlertsRepository,
  EngineRepository,
} from "./repository/index.js";

export interface AlertRepos {
  alerts: AlertsRepository;
  rules: AlertRulesRepository;
  engine: EngineRepository;
  audit: AuditLog;
  /** alert.raised / alert.resolved, in the same Knex (transaction) as the change. */
  events: BoundEventPublisher;
}

export function createAlertRepos(db: Knex): AlertRepos {
  return {
    alerts: new AlertsRepository(db),
    rules: new AlertRulesRepository(db),
    engine: new EngineRepository(db),
    audit: new AuditRepository(db),
    events: bindEventPublisher(db),
  };
}
