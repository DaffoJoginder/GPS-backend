import type { PushProvider } from "./push-provider.js";
import { LogPushProvider } from "./providers/log-push-provider.js";

/** A real provider (FCM, APNs) is a new case here plus a provider file; callers never change. */
export function createPushProvider(config: {
  pushProvider: string;
}): PushProvider {
  switch (config.pushProvider) {
    case "log":
      return new LogPushProvider();
    default:
      throw new Error(`Unknown PUSH_PROVIDER: ${config.pushProvider}`);
  }
}
