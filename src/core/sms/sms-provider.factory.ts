import type { SmsProvider } from "./sms-provider.js";
import { LogSmsProvider } from "./providers/log-sms-provider.js";

/** A real provider is a new case here plus a provider file; callers never change. */
export function createSmsProvider(config: {
  smsProvider: string;
}): SmsProvider {
  switch (config.smsProvider) {
    case "log":
      return new LogSmsProvider();
    default:
      throw new Error(`Unknown SMS_PROVIDER: ${config.smsProvider}`);
  }
}
