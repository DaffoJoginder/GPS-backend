export interface PushMessage {
  /** Device registration tokens of one user. */
  tokens: string[];
  title: string;
  body: string;
  /** Small key/value payload for the app (ids only, no personal data). */
  data?: Record<string, string>;
}

export interface PushSendResult {
  /** Tokens the provider reported as no longer registered; the caller forgets them. */
  invalidTokens: string[];
}

/** The one shape callers depend on — never a concrete provider (FCM, APNs, web push) directly. */
export interface PushProvider {
  send(message: PushMessage): Promise<PushSendResult>;
}
