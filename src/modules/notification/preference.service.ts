import { HttpError } from "../../core/http/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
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

/** NOT-09 (a stub in the old code): per-user, per-event channel choices. */
export class PreferenceService {
  constructor(private readonly repos: NotificationRepos) {}

  async get(orgId: string, userId: string): Promise<PreferencesView> {
    const stored = await this.repos.preferences.forUser(orgId, userId);
    return {
      channels: [...CHANNELS],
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
    input: PreferencesInput,
  ): Promise<PreferencesView> {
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
        rows.push({ event_code: event.code, channel, enabled });
      }
    }
    await this.repos.preferences.upsert(orgId, userId, rows);
    return this.get(orgId, userId);
  }
}
