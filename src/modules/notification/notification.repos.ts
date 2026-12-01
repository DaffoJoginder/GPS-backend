import type { Knex } from "knex";
import {
  DeliveriesRepository,
  NotificationContextRepository,
  NotificationsRepository,
  PreferencesRepository,
  PushTokensRepository,
  TemplatesRepository,
} from "./repository/index.js";

/** Every repository of the notification module, bound to one Knex (the app DB or a transaction). */
export interface NotificationRepos {
  notifications: NotificationsRepository;
  deliveries: DeliveriesRepository;
  templates: TemplatesRepository;
  preferences: PreferencesRepository;
  pushTokens: PushTokensRepository;
  context: NotificationContextRepository;
}

export function createNotificationRepos(db: Knex): NotificationRepos {
  return {
    notifications: new NotificationsRepository(db),
    deliveries: new DeliveriesRepository(db),
    templates: new TemplatesRepository(db),
    preferences: new PreferencesRepository(db),
    pushTokens: new PushTokensRepository(db),
    context: new NotificationContextRepository(db),
  };
}
