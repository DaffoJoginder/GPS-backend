// The alert engine's decisions as pure functions (unit-tested); the
// persistence around them is in alert-raiser.ts and alert-engine.ts.
import type { Channel, Severity } from "../notification/index.js";
import { TYPE_DEFAULTS, type AlertType } from "./alert-types.js";

/** A stored rule's settable fields (alert_rules row). */
export interface RuleFields {
  site_id: string | null;
  enabled: boolean;
  threshold: number | null;
  duration_seconds: number | null;
  cooldown_seconds: number;
  severity: Severity | null;
  channels: Channel[];
  notify_guardians: boolean;
}

export interface EffectiveRule {
  enabled: boolean;
  severity: Severity;
  threshold: number | null;
  durationSeconds: number | null;
  cooldownSeconds: number;
  channels: Channel[];
  notifyGuardians: boolean;
}

/**
 * Site rule → org rule → type defaults (the old resolution order). SOS is
 * always enabled and CRITICAL; guardians only for types that allow them.
 */
export function effectiveRule(
  type: AlertType,
  rules: RuleFields[],
  siteId: string | null,
): EffectiveRule {
  const d = TYPE_DEFAULTS[type];
  const rule =
    (siteId ? rules.find((r) => r.site_id === siteId) : undefined) ??
    rules.find((r) => r.site_id === null);
  const sos = type === "SOS";
  return {
    enabled: sos || (rule?.enabled ?? true),
    severity: d.severityFixed ? d.severity : (rule?.severity ?? d.severity),
    threshold: rule?.threshold ?? d.threshold,
    durationSeconds: rule?.duration_seconds ?? d.durationSeconds,
    cooldownSeconds: rule ? rule.cooldown_seconds : d.cooldownSeconds,
    channels: rule ? rule.channels : d.channels,
    notifyGuardians:
      d.guardiansAllowed && (rule?.notify_guardians ?? d.notifyGuardians),
  };
}

export type RaiseDecision = "create" | "bump" | "suppress";

/**
 * One unresolved alert per (vehicle, type): a repeat while it is open bumps
 * its count; after it is resolved, nothing new within the cooldown (counted
 * from its last occurrence). SOS never merges: every distinct SOS is an
 * alert (redelivery is handled by the dedupe key, not here) — the old code
 * let SOS bypass the cooldown *and* the dedupe, so a redelivered packet
 * raised a second SOS and SMS.
 */
export function decideRaise(
  type: AlertType,
  latest: { status: string; last_occurred_at: Date } | null,
  at: Date,
  cooldownSeconds: number,
): RaiseDecision {
  if (type === "SOS" || !latest) return "create";
  if (latest.status !== "RESOLVED") return "bump";
  const since =
    (at.getTime() - new Date(latest.last_occurred_at).getTime()) / 1000;
  return since < cooldownSeconds ? "suppress" : "create";
}

export interface OverspeedState {
  lastFixAt: Date | null;
  since: Date | null;
  peakKmph: number | null;
  alerted: boolean;
}

export interface OverspeedFix {
  recordedAt: Date;
  lat: number;
  lng: number;
  speedKmph: number | null;
}

export interface OverspeedTrigger {
  since: Date;
  at: Date;
  peakKmph: number;
  speedKmph: number;
  durationSeconds: number;
  lat: number;
  lng: number;
}

/** A gap longer than this between two fixes over the limit starts a new episode. */
export const OVERSPEED_MAX_GAP_SECONDS = 60;

/**
 * Sustained overspeed: speed above the limit continuously for
 * `minDurationSeconds` triggers once per episode; dropping to or below the
 * limit (or a data gap) re-arms. Fixes at or before `lastFixAt` are ignored,
 * so a replayed batch changes nothing. The state is persisted between
 * batches (and survives restarts) by the caller.
 */
export function evaluateOverspeed(
  state: OverspeedState,
  fixes: OverspeedFix[],
  limitKmph: number,
  minDurationSeconds: number,
): {
  state: OverspeedState;
  /** Every episode that crossed the duration in this batch, oldest first. */
  triggers: OverspeedTrigger[];
  trigger: OverspeedTrigger | null;
} {
  let { lastFixAt, since, peakKmph, alerted } = state;
  const triggers: OverspeedTrigger[] = [];
  const sorted = [...fixes].sort(
    (a, b) => a.recordedAt.getTime() - b.recordedAt.getTime(),
  );
  for (const fix of sorted) {
    if (lastFixAt && fix.recordedAt <= lastFixAt) continue;
    const gap = lastFixAt
      ? (fix.recordedAt.getTime() - lastFixAt.getTime()) / 1000
      : 0;
    lastFixAt = fix.recordedAt;
    const speed = fix.speedKmph ?? 0;
    if (speed <= limitKmph) {
      since = null;
      peakKmph = null;
      alerted = false;
      continue;
    }
    if (!since || gap > OVERSPEED_MAX_GAP_SECONDS) {
      since = fix.recordedAt;
      peakKmph = speed;
      alerted = false;
    } else {
      peakKmph = Math.max(peakKmph ?? 0, speed);
    }
    const duration = (fix.recordedAt.getTime() - since.getTime()) / 1000;
    if (!alerted && duration >= minDurationSeconds) {
      alerted = true;
      triggers.push({
        since,
        at: fix.recordedAt,
        peakKmph: peakKmph ?? speed,
        speedKmph: speed,
        durationSeconds: Math.round(duration),
        lat: fix.lat,
        lng: fix.lng,
      });
    }
  }
  return {
    state: { lastFixAt, since, peakKmph, alerted },
    triggers,
    trigger: triggers.at(-1) ?? null,
  };
}

/** Battery hysteresis: a LOW_BATTERY alert auto-resolves this many points above the threshold. */
export const BATTERY_RESOLVE_MARGIN = 5;

export type StatusVerdict = "raise" | "resolve" | "none";

export function batteryVerdict(
  percent: number | null,
  thresholdPercent: number,
): StatusVerdict {
  if (percent === null) return "none";
  if (percent < thresholdPercent) return "raise";
  if (percent >= thresholdPercent + BATTERY_RESOLVE_MARGIN) return "resolve";
  return "none";
}

export function powerVerdict(externalPower: boolean | null): StatusVerdict {
  if (externalPower === null) return "none";
  return externalPower ? "resolve" : "raise";
}
