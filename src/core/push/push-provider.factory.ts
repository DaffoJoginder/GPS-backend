import type { PushProvider } from "./push-provider.js";
import {
  FcmPushProvider,
  type FcmCredentials,
} from "./providers/fcm-push-provider.js";
import { LogPushProvider } from "./providers/log-push-provider.js";
import { RoutingPushProvider } from "./providers/routing-push-provider.js";
import {
  WebPushProvider,
  type VapidKeys,
} from "./providers/web-push-provider.js";

/**
 * PUSH_PROVIDER=auto: web registrations through Web Push when VAPID keys
 * are configured, android/ios through FCM when a service account is; any
 * platform without credentials falls back to the log provider. `log`
 * logs everything. Callers only ever see PushProvider.
 */
export function createPushProvider(config: {
  pushProvider: string;
  push: { vapid: VapidKeys | null; fcm: FcmCredentials | null };
}): PushProvider {
  switch (config.pushProvider) {
    case "log":
      return new LogPushProvider();
    case "auto": {
      const log = new LogPushProvider();
      const web = config.push.vapid
        ? new WebPushProvider(config.push.vapid)
        : log;
      const fcm = config.push.fcm ? new FcmPushProvider(config.push.fcm) : log;
      return new RoutingPushProvider({ web, android: fcm, ios: fcm });
    }
    default:
      throw new Error(`Unknown PUSH_PROVIDER: ${config.pushProvider}`);
  }
}
