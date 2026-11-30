import type { TenantPermission } from "../../core/authorization/index.js";
import type { RealtimeEvent } from "../../core/realtime/index.js";
import type { PermissionHolders, Recipient } from "../access/index.js";
import type { TripGuardians } from "../passenger/index.js";
import { effectiveSettings, orgDefaults } from "../site/index.js";
import {
  eventDefinition,
  isOutbound,
  resolveChannels,
} from "./notification-events.js";
import {
  toNotificationView,
  type Channel,
  type NotificationParams,
  type NotificationRow,
  type Severity,
} from "./notification.model.js";
import type { NotificationRepos } from "./notification.repos.js";
import type { NewDelivery, NewNotification } from "./repository/index.js";

/** One domain event to fan out (an alert today; trip/attendance events later). */
export interface NotifyInput {
  orgId: string;
  eventCode: string;
  severity: Severity;
  siteId: string | null;
  /** The running trip the event concerns: its riders' guardians may be told. */
  tripId: string | null;
  alertId: string | null;
  /** Unique per event: a retried fan-out creates nothing new. */
  dedupeKey: string;
  params: NotificationParams;
  /** Channels the source asks for (an alert rule's); IN_APP is always offered. */
  channels: readonly Channel[];
  /** Staff who hold this permission at the site are told. */
  staffPermission: TenantPermission;
  /** Also tell the guardians of the trip's riders (only their own child's trip). */
  includeGuardians: boolean;
}

export interface NotifyResult {
  /** Staff holding `staffPermission` at the site (for realtime pushes of the subject itself). */
  staffUserIds: string[];
  notifications: NotificationRow[];
  deliveries: number;
}

/**
 * Fans an event out to its recipients, inside the caller's transaction (so
 * an alert and its notifications commit together): staff holding the
 * permission at the event's site — never another organisation's — plus,
 * when asked, the guardians of the riders of the affected trip. Each
 * recipient's channels are the requested ones, filtered by the site's
 * notification switches, the user's preferences and what they can be
 * reached on. The inbox row is written here; SMS/email/push go to the
 * outbox for the delivery worker.
 */
export class Notifier {
  constructor(
    private readonly repos: NotificationRepos,
    private readonly holders: PermissionHolders,
    private readonly guardians: TripGuardians,
    private readonly maxAttempts: number,
  ) {}

  async notify(input: NotifyInput): Promise<NotifyResult> {
    const event = eventDefinition(input.eventCode);
    if (!event)
      throw new Error(`unknown notification event ${input.eventCode}`);
    const staff = await this.holders.at(
      input.orgId,
      input.staffPermission,
      input.siteId,
    );
    const recipients = new Map<string, Recipient>(staff.map((u) => [u.id, u]));
    if (input.includeGuardians && input.tripId) {
      for (const g of await this.guardians.ofTrip(input.orgId, input.tripId)) {
        if (!recipients.has(g.id)) recipients.set(g.id, g);
      }
    }
    const result: NotifyResult = {
      staffUserIds: staff.map((u) => u.id),
      notifications: [],
      deliveries: 0,
    };
    if (recipients.size === 0) return result;

    const ids = [...recipients.keys()];
    const { defaults, site } = await this.repos.context.settings(
      input.orgId,
      input.siteId,
    );
    const switches = effectiveSettings(
      orgDefaults(defaults as never),
      site as never,
    ).notificationDefaults;
    const prefs = await this.repos.preferences.forUsers(
      input.orgId,
      ids,
      input.eventCode,
    );
    const withPush = await this.repos.pushTokens.usersWithTokens(
      input.orgId,
      ids,
    );

    const inbox: NewNotification[] = [];
    const outbox: NewDelivery[] = [];
    for (const user of recipients.values()) {
      const preferences: Partial<Record<Channel, boolean>> = {};
      for (const p of prefs) {
        if (p.user_id === user.id) preferences[p.channel] = p.enabled;
      }
      const channels = resolveChannels(event, {
        requested: input.channels,
        siteEnabled: {
          sms: switches.smsEnabled,
          email: switches.emailEnabled,
          push: switches.pushEnabled,
        },
        preferences,
        reachable: {
          phone: Boolean(user.phone),
          email: Boolean(user.email),
          push: withPush.has(user.id),
        },
      });
      for (const channel of channels) {
        if (!isOutbound(channel)) {
          inbox.push({
            organization_id: input.orgId,
            user_id: user.id,
            event_code: input.eventCode,
            severity: input.severity,
            params: input.params,
            alert_id: input.alertId,
            dedupe_key: input.dedupeKey,
          });
        } else {
          outbox.push({
            organization_id: input.orgId,
            user_id: user.id,
            alert_id: input.alertId,
            channel,
            event_code: input.eventCode,
            language: user.language || "en",
            params: input.params,
            dedupe_key: input.dedupeKey,
            max_attempts: this.maxAttempts,
          });
        }
      }
    }
    result.notifications = await this.repos.notifications.insertMany(inbox);
    result.deliveries = await this.repos.deliveries.insertMany(outbox);
    return result;
  }
}

/** Realtime `notification.created` pushes, one per new inbox row, to its owner's personal room. */
export function notificationEvents(rows: NotificationRow[]): RealtimeEvent[] {
  return rows.map((row) => ({
    type: "notification.created",
    orgId: row.organization_id,
    rooms: [`user:${row.user_id}`],
    data: toNotificationView(row),
  }));
}
