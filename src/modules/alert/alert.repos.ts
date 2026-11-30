import type { Knex } from "knex";
import { AuditRepository, type AuditLog } from "../../core/audit/index.js";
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
}

export function createAlertRepos(db: Knex): AlertRepos {
  return {
    alerts: new AlertsRepository(db),
    rules: new AlertRulesRepository(db),
    engine: new EngineRepository(db),
    audit: new AuditRepository(db),
  };
}
