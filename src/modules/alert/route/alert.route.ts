import { Router } from "express";
import type { Knex } from "knex";
import type {
  AuthGuards,
  EntitlementsProvider,
} from "../../../core/authorization/index.js";
import { getLogger } from "../../../core/logger/index.js";
import type { RealtimePublisher } from "../../../core/realtime/index.js";
import { createTransactionRunner } from "../../../core/repository/index.js";
import { validateBody } from "../../../core/validation/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";
import { AlertRaiser } from "../alert-raiser.js";
import { createAlertRepos } from "../alert.repos.js";
import { AlertService } from "../alert.service.js";
import {
  createRuleSchema,
  noteSchema,
  sosSchema,
  updateRuleSchema,
} from "../alert.validation.js";
import { createAlertController } from "../controller/index.js";
import { RuleService } from "../rule.service.js";

/**
 * /api/alerts (alert.view to read, alert.acknowledge to act, alert.raise_sos
 * for the field SOS) and /api/alert-rules (alert_rule.manage). Guards check
 * the permission; the services check site scope.
 */
export function createAlertRouter(
  db: Knex,
  guards: AuthGuards,
  deps: {
    entitlements: EntitlementsProvider;
    publisher: RealtimePublisher;
    maxAttempts: number;
  },
): Router {
  const repos = createAlertRepos(db);
  const raiser = new AlertRaiser(
    db,
    deps.entitlements,
    deps.publisher,
    getLogger(),
    deps.maxAttempts,
  );
  const controller = createAlertController(
    new AlertService(
      repos,
      createTransactionRunner(db, createAlertRepos),
      raiser,
    ),
    new RuleService(repos),
  );
  const { requirePermission } = guards;
  const invalid = MessageKey.ALERT_INVALID_REQUEST;
  const view = requirePermission("alert.view");
  const act = requirePermission("alert.acknowledge");
  const rules = requirePermission("alert_rule.manage");
  const router = Router();
  router.get("/alerts", view, controller.list);
  router.post(
    "/alerts/sos",
    requirePermission("alert.raise_sos"),
    validateBody(sosSchema, invalid),
    controller.sos,
  );
  router.get("/alerts/:id", view, controller.get);
  router.post(
    "/alerts/:id/acknowledge",
    act,
    validateBody(noteSchema, invalid),
    controller.acknowledge,
  );
  router.post(
    "/alerts/:id/resolve",
    act,
    validateBody(noteSchema, invalid),
    controller.resolve,
  );
  router.get("/alert-rules", rules, controller.listRules);
  router.post(
    "/alert-rules",
    rules,
    validateBody(createRuleSchema, MessageKey.ALERT_RULE_INVALID),
    controller.createRule,
  );
  router.patch(
    "/alert-rules/:id",
    rules,
    validateBody(updateRuleSchema, MessageKey.ALERT_RULE_INVALID),
    controller.updateRule,
  );
  router.delete("/alert-rules/:id", rules, controller.deleteRule);
  return router;
}
