import {
  getActorOrgId,
  siteFilter,
  type Actor,
} from "../../core/authorization/index.js";
import { HttpError } from "../../core/http/index.js";
import { isUniqueViolation } from "../../core/repository/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import { reaches } from "./alert-access.js";
import {
  toRuleView,
  type AlertRuleRow,
  type AlertRuleView,
} from "./alert.model.js";
import type { AlertRepos } from "./alert.repos.js";
import {
  ALERT_TYPES,
  TYPE_DEFAULTS,
  type AlertType,
  type TypeDefaults,
} from "./alert-types.js";
import type { CreateRuleInput, UpdateRuleInput } from "./alert.validation.js";

/**
 * Alert rules CRUD (ALR-08 — the old endpoints were stubs). An org-wide rule
 * needs alert_rule.manage org-wide; a site rule needs it at that site.
 * Values are checked against the type's limits.
 */
export class RuleService {
  constructor(private readonly repos: AlertRepos) {}

  async list(actor: Actor, siteId?: string) {
    const orgId = getActorOrgId(actor);
    const sites = siteFilter(actor, "alert_rule.manage");
    if (siteId && sites && !sites.includes(siteId)) {
      throw new HttpError(403, MessageKey.ACCESS_SCOPE_OUT_OF_BOUNDS);
    }
    const rows = await this.repos.rules.list(orgId, siteId ? [siteId] : sites);
    return {
      rules: rows.map(toRuleView),
      defaults: Object.fromEntries(
        ALERT_TYPES.map((t) => [t, TYPE_DEFAULTS[t]]),
      ) as Record<AlertType, TypeDefaults>,
    };
  }

  async create(actor: Actor, input: CreateRuleInput): Promise<AlertRuleView> {
    const orgId = getActorOrgId(actor);
    this.assertReach(actor, input.siteId);
    if (
      input.siteId &&
      !(await this.repos.engine.siteExists(orgId, input.siteId))
    ) {
      throw new HttpError(404, MessageKey.SITE_NOT_FOUND);
    }
    const d = TYPE_DEFAULTS[input.type];
    const values = checked(input.type, {
      enabled: input.enabled ?? true,
      threshold: input.threshold ?? null,
      duration_seconds: input.durationSeconds ?? null,
      cooldown_seconds: input.cooldownSeconds ?? d.cooldownSeconds,
      severity: input.severity ?? null,
      channels: input.channels ?? d.channels,
      notify_guardians: input.notifyGuardians ?? d.notifyGuardians,
    });
    try {
      const row = await this.repos.rules.insert(orgId, {
        site_id: input.siteId,
        type: input.type,
        ...values,
        updated_by: actor.userId,
        created_at: new Date(),
        updated_at: new Date(),
      });
      return await this.view(orgId, row.id);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new HttpError(409, MessageKey.ALERT_RULE_DUPLICATE);
      }
      throw error;
    }
  }

  async update(
    actor: Actor,
    id: string,
    input: UpdateRuleInput,
  ): Promise<AlertRuleView> {
    const orgId = getActorOrgId(actor);
    const current = await this.load(actor, orgId, id);
    const values = checked(current.type, {
      enabled: input.enabled ?? current.enabled,
      threshold:
        input.threshold === undefined ? current.threshold : input.threshold,
      duration_seconds:
        input.durationSeconds === undefined
          ? current.duration_seconds
          : input.durationSeconds,
      cooldown_seconds: input.cooldownSeconds ?? current.cooldown_seconds,
      severity:
        input.severity === undefined ? current.severity : input.severity,
      channels: input.channels ?? current.channels,
      notify_guardians: input.notifyGuardians ?? current.notify_guardians,
    });
    await this.repos.rules.update(orgId, id, {
      ...values,
      updated_by: actor.userId,
      updated_at: new Date(),
    });
    return this.view(orgId, id);
  }

  /** Re-reads a rule with its site name; 404 if it was deleted concurrently. */
  private async view(orgId: string, id: string): Promise<AlertRuleView> {
    const row = await this.repos.rules.withSiteName(orgId, id);
    if (!row) throw new HttpError(404, MessageKey.ALERT_RULE_NOT_FOUND);
    return toRuleView(row);
  }

  async remove(actor: Actor, id: string): Promise<void> {
    const orgId = getActorOrgId(actor);
    await this.load(actor, orgId, id);
    await this.repos.rules.delete(orgId, id);
  }

  private async load(
    actor: Actor,
    orgId: string,
    id: string,
  ): Promise<AlertRuleRow> {
    const row = await this.repos.rules.findById(orgId, id);
    if (!row) throw new HttpError(404, MessageKey.ALERT_RULE_NOT_FOUND);
    this.assertReach(actor, row.site_id);
    return row;
  }

  private assertReach(actor: Actor, siteId: string | null) {
    if (!reaches(actor, "alert_rule.manage", siteId)) {
      throw new HttpError(403, MessageKey.ACCESS_SCOPE_OUT_OF_BOUNDS);
    }
  }
}

type RuleValues = Pick<
  AlertRuleRow,
  | "enabled"
  | "threshold"
  | "duration_seconds"
  | "cooldown_seconds"
  | "severity"
  | "channels"
  | "notify_guardians"
>;

/** A value outside the type's limits is 400 alert.ruleInvalid naming the field. */
function checked(type: AlertType, v: RuleValues): RuleValues {
  const d = TYPE_DEFAULTS[type];
  const invalid = (field: string) =>
    new HttpError(400, MessageKey.ALERT_RULE_INVALID, { field });
  if (v.threshold !== null) {
    if (d.thresholdUnit === null) throw invalid("threshold");
    if (v.threshold < d.thresholdMin! || v.threshold > d.thresholdMax!)
      throw invalid("threshold");
  }
  if (v.duration_seconds !== null) {
    if (!d.durationApplies) throw invalid("durationSeconds");
    if (
      v.duration_seconds < d.durationMin! ||
      v.duration_seconds > d.durationMax!
    ) {
      throw invalid("durationSeconds");
    }
  }
  if (d.severityFixed && v.severity !== null && v.severity !== d.severity)
    throw invalid("severity");
  if (v.notify_guardians && !d.guardiansAllowed)
    throw invalid("notifyGuardians");
  if (type === "SOS" && !v.enabled) throw invalid("enabled");
  const channels = [...new Set(v.channels)];
  if (!channels.includes("IN_APP")) channels.unshift("IN_APP");
  return { ...v, channels };
}
