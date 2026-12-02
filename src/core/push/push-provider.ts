export const PUSH_TARGET_PLATFORMS = ["web", "android", "ios"] as const;
export type PushTargetPlatform = (typeof PUSH_TARGET_PLATFORMS)[number];

/** One registration of a user: a browser subscription or a native app token. */
export interface PushTarget {
  /** Web: the PushSubscription endpoint (https URL); android/ios: the FCM registration token. */
  token: string;
  platform: PushTargetPlatform;
  /** Web only: the subscription's encryption keys. */
  keys?: { p256dh: string; auth: string } | null;
}

export interface PushMessage {
  /** The registrations of one user. */
  targets: PushTarget[];
  title: string;
  body: string;
  /**
   * Small key/value payload for the app (ids and the in-app link only, no
   * personal data). The service worker / app reads `url`.
   */
  data?: Record<string, string>;
}

export interface PushSendResult {
  /** Registrations a provider accepted the message for. */
  accepted: number;
  /** Tokens the provider reported as no longer registered; the caller forgets them. */
  invalidTokens: string[];
}

/** The one shape callers depend on — never a concrete provider (FCM, APNs, web push) directly. */
export interface PushProvider {
  send(message: PushMessage): Promise<PushSendResult>;
}

/**
 * The JSON a browser's service worker receives (Web Push payload), and the
 * same fields FCM carries in `notification` + `data`.
 */
export function pushPayload(message: PushMessage): {
  title: string;
  body: string;
  data: Record<string, string>;
} {
  return {
    title: message.title,
    body: message.body,
    data: { ...(message.data ?? {}) },
  };
}
