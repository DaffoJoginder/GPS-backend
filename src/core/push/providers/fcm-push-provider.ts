import { createSign } from "node:crypto";
import { getLogger } from "../../logger/index.js";
import type {
  PushMessage,
  PushProvider,
  PushSendResult,
} from "../push-provider.js";
import { pushPayload } from "../push-provider.js";

export interface FcmCredentials {
  projectId: string;
  serviceAccount: {
    clientEmail: string;
    /** PEM (PKCS#8) private key. */
    privateKey: string;
    tokenUri: string;
  };
}

export type FetchLike = (
  input: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

const SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const FCM_ENDPOINT = "https://fcm.googleapis.com/v1/projects";
/** Refresh the OAuth token this long before Google says it expires. */
const EXPIRY_MARGIN_MS = 60_000;
const JWT_LIFETIME_SECONDS = 3600;

const b64url = (input: Buffer | string) =>
  Buffer.from(input).toString("base64url");

/** RS256 JWT assertion for Google's OAuth2 JWT-bearer grant (service account). */
export function serviceAccountAssertion(
  account: FcmCredentials["serviceAccount"],
  nowSeconds: number,
): string {
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(
    JSON.stringify({
      iss: account.clientEmail,
      scope: SCOPE,
      aud: account.tokenUri,
      iat: nowSeconds,
      exp: nowSeconds + JWT_LIFETIME_SECONDS,
    }),
  );
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  return `${header}.${claims}.${b64url(signer.sign(account.privateKey))}`;
}

interface FcmErrorBody {
  error?: {
    status?: string;
    message?: string;
    details?: {
      "@type"?: string;
      errorCode?: string;
      fieldViolations?: { field?: string }[];
    }[];
  };
}

/** True when FCM says this registration token is unknown or malformed. */
function isInvalidToken(status: number, body: FcmErrorBody): boolean {
  const error = body.error;
  const codes = new Set<string>(
    (error?.details ?? []).flatMap((d) => (d.errorCode ? [d.errorCode] : [])),
  );
  if (error?.status) codes.add(error.status);
  if (codes.has("UNREGISTERED") || (status === 404 && codes.size === 0)) {
    return true;
  }
  if (!codes.has("INVALID_ARGUMENT")) return false;
  // INVALID_ARGUMENT counts only when it is about the token, not the payload.
  const fields = (error?.details ?? []).flatMap((d) =>
    (d.fieldViolations ?? []).map((v) => v.field ?? ""),
  );
  return (
    fields.some((f) => f.includes("token")) ||
    /registration token|message\.token/i.test(error?.message ?? "")
  );
}

/**
 * Firebase Cloud Messaging, HTTP v1 API, for the android/ios apps. The
 * OAuth2 access token comes from the service account (a self-signed RS256
 * JWT, node:crypto) and is cached until shortly before it expires. Tokens
 * FCM reports UNREGISTERED (or INVALID_ARGUMENT for the token) are
 * returned as invalid; keys and tokens are never logged.
 */
export class FcmPushProvider implements PushProvider {
  private accessToken: { value: string; expiresAt: number } | null = null;

  constructor(
    private readonly credentials: FcmCredentials,
    private readonly fetchFn: FetchLike = (input, init) => fetch(input, init),
    private readonly now: () => number = () => Date.now(),
  ) {}

  private async token(): Promise<string> {
    if (this.accessToken && this.accessToken.expiresAt > this.now()) {
      return this.accessToken.value;
    }
    const account = this.credentials.serviceAccount;
    const assertion = serviceAccountAssertion(
      account,
      Math.floor(this.now() / 1000),
    );
    const res = await this.fetchFn(account.tokenUri, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }).toString(),
    });
    const body = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
    };
    if (!res.ok || !body.access_token) {
      const error = new Error(`FCM OAuth token request failed (${res.status})`);
      error.name = "FcmAuthError";
      throw error;
    }
    this.accessToken = {
      value: body.access_token,
      expiresAt:
        this.now() + (body.expires_in ?? 3600) * 1000 - EXPIRY_MARGIN_MS,
    };
    return body.access_token;
  }

  async send(message: PushMessage): Promise<PushSendResult> {
    const result: PushSendResult = { accepted: 0, invalidTokens: [] };
    if (message.targets.length === 0) return result;
    const accessToken = await this.token();
    const payload = pushPayload(message);
    const url = `${FCM_ENDPOINT}/${encodeURIComponent(this.credentials.projectId)}/messages:send`;
    const logger = getLogger();
    await Promise.all(
      message.targets.map(async (target) => {
        const res = await this.fetchFn(url, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            message: {
              token: target.token,
              notification: { title: payload.title, body: payload.body },
              // FCM data values must be strings.
              data: payload.data,
            },
          }),
        }).catch(() => null);
        if (!res) {
          logger.warn("[push:fcm] request failed");
          return;
        }
        if (res.ok) {
          result.accepted += 1;
          return;
        }
        const body = (await res.json().catch(() => ({}))) as FcmErrorBody;
        if (res.status === 401) this.accessToken = null;
        if (isInvalidToken(res.status, body)) {
          result.invalidTokens.push(target.token);
          return;
        }
        logger.warn(
          { status: res.status, code: body.error?.status ?? null },
          "[push:fcm] FCM refused the message",
        );
      }),
    );
    return result;
  }
}
