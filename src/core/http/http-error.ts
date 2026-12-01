import type { MessageKey } from "../../i18n/message-keys.js";

/** The one way a controller signals an error; caught by the global error-handling middleware. */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly messageKey: MessageKey,
    public readonly extra?: Record<string, unknown>,
  ) {
    super(messageKey);
  }
}
