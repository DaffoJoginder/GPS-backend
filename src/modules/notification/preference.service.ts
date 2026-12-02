import { HttpError } from "../../core/http/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import { effectiveSettings, orgDefaults } from "../site/index.js";
import { EVENTS, eventDefinition } from "./notification-events.js";
import { CHANNELS, type Channel } from "./notification.model.js";
import type { NotificationRepos } from "./notification.repos.js";
import type { PreferencesInput } from "./notification.validation.js";

export interface PreferencesView {
  channels: Channel[];
  events: {
    eventCode: string;
    channels: Record<Channel, boolean>;
    locked: Channel[];
  }[];
}

/**
 * The sites whose notifications reach a user: null for every site of the
 * organisation (an ORG-scoped user, guardians included), else the user's sites.
 */
export type PreferenceSites = string[] | null;

const SWITCH = {
  SMS: "smsEnabled",
  EMAIL: "emailEnabled",
  PUSH: "pushEnabled",
} as const;

/**
 * NOT-09 (a stub in the old code): per-user, per-event channel choices.
 * Only channels the organisation can actually send to the user are offered:
 * IN_APP always, SMS/EMAIL/PUSH when switched on in the organisation's
 * defaults (ORG-wide users) or at any of the user's sites (a site override
 * wins over the default, as when sending). Choices stored for a channel
 * that is later switched off are kept, not deleted.
 */
export class PreferenceService {
  constructor(private readonly repos: NotificationRepos) {}

  /** The channels offered to a user reached through `sites`, in CHANNELS order. */
  async offeredChannels(
    orgId: string,
    sites: PreferenceSites,
  ): Promise<Channel[]> {
    const raw = await this.repos.context.channelSettings(orgId, sites);
    const defaults = orgDefaults(raw.defaults as never);
    const switches = raw.sites.map(
      (site) => effectiveSettings(defaults, site as never).notificationDefaults,
    );
    // An ORG-wide user also gets site-less events, sent under the defaults;
    // a SITE user with no live site is left with the defaults alone.
    if (sites === null || switches.length === 0) {
      switches.push(defaults.notificationDefaults);
    }
    return CHANNELS.filter(
      (channel) =>
        channel === "IN_APP" || switches.some((s) => s[SWITCH[channel]]),
    );
  }

  async get(
    orgId: string,
    userId: string,
    sites: PreferenceSites,
  ): Promise<PreferencesView> {
    const [stored, offered] = await Promise.all([
      this.repos.preferences.forUser(orgId, userId),
      this.offeredChannels(orgId, sites),
    ]);
    return {
      channels: offered,
      events: EVENTS.map((event) => {
        const channels = { ...event.defaults };
        for (const row of stored) {
          if (row.event_code === event.code)
            channels[row.channel] = row.enabled;
        }
        for (const locked of event.locked) channels[locked] = true;
        return { eventCode: event.code, channels, locked: [...event.locked] };
      }),
    };
  }

  async update(
    orgId: string,
    userId: string,
    sites: PreferenceSites,
    input: PreferencesInput,
  ): Promise<PreferencesView> {
    const offered = await this.offeredChannels(orgId, sites);
    const rows: { event_code: string; channel: Channel; enabled: boolean }[] =
      [];
    for (const entry of input.events) {
      const event = eventDefinition(entry.eventCode);
      if (!event)
        throw new HttpError(400, MessageKey.NOTIFICATION_INVALID_REQUEST, {
          eventCode: entry.eventCode,
        });
      for (const [channel, enabled] of Object.entries(entry.channels) as [
        Channel,
        boolean | undefined,
      ][]) {
        if (enabled === undefined) continue;
        if (event.locked.includes(channel) && !enabled) {
          throw new HttpError(400, MessageKey.NOTIFICATION_PREFERENCE_LOCKED, {
            eventCode: event.code,
            channel,
          });
        }
        // Turning a channel off is always kept; turning on one the
        // organisation doesn't send to this user is refused.
        if (enabled && !offered.includes(channel)) {
          throw new HttpError(
            400,
            MessageKey.NOTIFICATION_CHANNEL_UNAVAILABLE,
            { eventCode: event.code, channel },
          );
        }
        rows.push({ event_code: event.code, channel, enabled });
      }
    }
    await this.repos.preferences.upsert(orgId, userId, rows);
    return this.get(orgId, userId, sites);
  }
}
