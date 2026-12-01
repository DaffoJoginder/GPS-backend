import type {
  Channel,
  OutboundChannel,
  Severity,
} from "./notification.model.js";

/**
 * The events the notifier fans out. Each has the channels a user gets
 * unless they opt out, the channels they can't turn off, and the template
 * variables its SMS/email/push bodies may use.
 */
export interface EventDefinition {
  code: string;
  defaults: Record<Channel, boolean>;
  locked: Channel[];
  variables: string[];
}

const ALERT_VARIABLES = [
  "type",
  "severity",
  "vehicle",
  "site",
  "route",
  "time",
];

export const EVENTS: readonly EventDefinition[] = [
  {
    code: "ALERT_CRITICAL",
    defaults: { IN_APP: true, PUSH: true, SMS: true, EMAIL: false },
    locked: ["IN_APP"],
    variables: ALERT_VARIABLES,
  },
  {
    code: "ALERT_WARNING",
    defaults: { IN_APP: true, PUSH: true, SMS: false, EMAIL: false },
    locked: [],
    variables: ALERT_VARIABLES,
  },
  {
    code: "ALERT_INFO",
    defaults: { IN_APP: true, PUSH: false, SMS: false, EMAIL: false },
    locked: [],
    variables: ALERT_VARIABLES,
  },
];

export const EVENT_CODES = EVENTS.map((e) => e.code);

export function eventDefinition(code: string): EventDefinition | undefined {
  return EVENTS.find((e) => e.code === code);
}

export function alertEventCode(severity: Severity): string {
  return severity === "CRITICAL"
    ? "ALERT_CRITICAL"
    : severity === "WARNING"
      ? "ALERT_WARNING"
      : "ALERT_INFO";
}

export interface ChannelInputs {
  /** Channels the source asks for (an alert rule's channels); IN_APP is always offered. */
  requested: readonly Channel[];
  /** The site's notification switches (Phase 3 settings). */
  siteEnabled: { sms: boolean; email: boolean; push: boolean };
  /** The user's stored choices for this event (missing = the event default). */
  preferences: Partial<Record<Channel, boolean>>;
  /** What the user can be reached on. */
  reachable: { phone: boolean; email: boolean; push: boolean };
}

/**
 * The channels one recipient gets for one event: requested ∩ site switch ∩
 * preference (locked channels always on) ∩ reachable. Pure, unit-tested.
 */
export function resolveChannels(
  event: EventDefinition,
  input: ChannelInputs,
): Channel[] {
  const requested = new Set<Channel>([...input.requested, "IN_APP"]);
  const out: Channel[] = [];
  for (const channel of ["IN_APP", "PUSH", "SMS", "EMAIL"] as const) {
    if (!requested.has(channel)) continue;
    const locked = event.locked.includes(channel);
    const wanted =
      locked || (input.preferences[channel] ?? event.defaults[channel]);
    if (!wanted) continue;
    if (channel === "SMS" && !(input.siteEnabled.sms && input.reachable.phone))
      continue;
    if (
      channel === "EMAIL" &&
      !(input.siteEnabled.email && input.reachable.email)
    )
      continue;
    if (channel === "PUSH" && !(input.siteEnabled.push && input.reachable.push))
      continue;
    out.push(channel);
  }
  return out;
}

export const isOutbound = (c: Channel): c is OutboundChannel => c !== "IN_APP";
