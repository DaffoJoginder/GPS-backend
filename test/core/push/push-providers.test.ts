import { createVerify, generateKeyPairSync } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  createPushProvider,
  FcmPushProvider,
  LogPushProvider,
  RoutingPushProvider,
  WebPushProvider,
  type FetchLike,
  type PushMessage,
  type PushProvider,
} from "../../../src/core/push/index.js";

const VAPID = {
  publicKey: "BPublicKey_-0123456789",
  privateKey: "privateKey_-0123456789",
  subject: "mailto:ops@example.test",
};
const KEYS = { p256dh: "BKeyP256dh", auth: "authSecret" };
const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});
const FCM = {
  projectId: "demo-project",
  serviceAccount: {
    clientEmail: "push@demo-project.iam.gserviceaccount.com",
    privateKey,
    tokenUri: "https://oauth2.example.test/token",
  },
};

const message = (targets: PushMessage["targets"]): PushMessage => ({
  targets,
  title: "SOS",
  body: "SOS on KA01",
  data: { url: "/alerts?id=a1", alertId: "a1", notificationId: "n1" },
});

describe("WebPushProvider", () => {
  it("sends the JSON payload with VAPID details and reports 404/410 subscriptions as invalid", async () => {
    const sender = vi.fn(async (sub: { endpoint: string }) => {
      if (sub.endpoint.endsWith("gone")) {
        throw Object.assign(new Error("Gone"), { statusCode: 410 });
      }
      if (sub.endpoint.endsWith("missing")) {
        throw Object.assign(new Error("Not found"), { statusCode: 404 });
      }
      if (sub.endpoint.endsWith("busy")) {
        throw Object.assign(new Error("Busy"), { statusCode: 503 });
      }
      return {};
    });
    const provider = new WebPushProvider(VAPID, sender);
    const result = await provider.send(
      message(
        ["ok", "gone", "missing", "busy"].map((s) => ({
          token: `https://push.example.test/${s}`,
          platform: "web" as const,
          keys: KEYS,
        })),
      ),
    );
    expect(result.accepted).toBe(1);
    expect(result.invalidTokens.sort()).toEqual([
      "https://push.example.test/gone",
      "https://push.example.test/missing",
    ]);
    const [sub, payload, options] = sender.mock.calls[0] as unknown as [
      unknown,
      string,
      { vapidDetails: unknown },
    ];
    expect(sub).toEqual({
      endpoint: "https://push.example.test/ok",
      keys: KEYS,
    });
    expect(JSON.parse(payload)).toEqual({
      title: "SOS",
      body: "SOS on KA01",
      data: { url: "/alerts?id=a1", alertId: "a1", notificationId: "n1" },
    });
    expect(options.vapidDetails).toEqual(VAPID);
  });
});

describe("FcmPushProvider", () => {
  function fakeFetch(
    sendReply: (token: string) => { status: number; body: unknown },
  ) {
    const calls: {
      url: string;
      headers: Record<string, string>;
      body: string;
    }[] = [];
    const fetchFn: FetchLike = async (url, init) => {
      calls.push({ url, headers: init.headers, body: init.body });
      if (url === FCM.serviceAccount.tokenUri) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ access_token: "ya29.token", expires_in: 3600 }),
        };
      }
      const token = (JSON.parse(init.body) as { message: { token: string } })
        .message.token;
      const reply = sendReply(token);
      return {
        ok: reply.status < 300,
        status: reply.status,
        json: async () => reply.body,
      };
    };
    return { fetchFn, calls };
  }

  it("signs an RS256 service-account JWT, caches the OAuth token and sends notification + string data", async () => {
    const { fetchFn, calls } = fakeFetch(() => ({ status: 200, body: {} }));
    let now = 1_800_000_000_000;
    const provider = new FcmPushProvider(FCM, fetchFn, () => now);
    const target = { token: "fcm-1", platform: "android" as const };
    expect((await provider.send(message([target]))).accepted).toBe(1);
    await provider.send(message([target]));
    const oauth = calls.filter((c) => c.url === FCM.serviceAccount.tokenUri);
    expect(oauth).toHaveLength(1);

    const assertion = new URLSearchParams(oauth[0].body).get("assertion")!;
    const [header, claims, signature] = assertion.split(".");
    const verify = createVerify("RSA-SHA256");
    verify.update(`${header}.${claims}`);
    expect(verify.verify(publicKey, Buffer.from(signature, "base64url"))).toBe(
      true,
    );
    expect(
      JSON.parse(Buffer.from(claims, "base64url").toString()),
    ).toMatchObject({
      iss: FCM.serviceAccount.clientEmail,
      aud: FCM.serviceAccount.tokenUri,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
    });

    const send = calls.find((c) => c.url.includes("messages:send"))!;
    expect(send.url).toBe(
      "https://fcm.googleapis.com/v1/projects/demo-project/messages:send",
    );
    expect(send.headers.Authorization).toBe("Bearer ya29.token");
    expect(JSON.parse(send.body)).toEqual({
      message: {
        token: "fcm-1",
        notification: { title: "SOS", body: "SOS on KA01" },
        data: { url: "/alerts?id=a1", alertId: "a1", notificationId: "n1" },
      },
    });

    // Expired: a new OAuth token is fetched.
    now += 3_600_000;
    await provider.send(message([target]));
    expect(
      calls.filter((c) => c.url === FCM.serviceAccount.tokenUri),
    ).toHaveLength(2);
  });

  it("reports UNREGISTERED and token INVALID_ARGUMENT as invalid; other errors are not accepted", async () => {
    const fcmError = (status: string, errorCode: string, extra = {}) => ({
      error: {
        status,
        message: "error",
        details: [
          {
            "@type": "type.googleapis.com/google.firebase.fcm.v1.FcmError",
            errorCode,
          },
          ...(Object.keys(extra).length ? [extra] : []),
        ],
      },
    });
    const { fetchFn } = fakeFetch((token) => {
      switch (token) {
        case "unregistered":
          return { status: 404, body: fcmError("NOT_FOUND", "UNREGISTERED") };
        case "bad-token":
          return {
            status: 400,
            body: fcmError("INVALID_ARGUMENT", "INVALID_ARGUMENT", {
              "@type": "type.googleapis.com/google.rpc.BadRequest",
              fieldViolations: [{ field: "message.token" }],
            }),
          };
        case "bad-payload":
          return {
            status: 400,
            body: fcmError("INVALID_ARGUMENT", "INVALID_ARGUMENT"),
          };
        case "down":
          return { status: 503, body: fcmError("UNAVAILABLE", "UNAVAILABLE") };
        default:
          return { status: 200, body: {} };
      }
    });
    const provider = new FcmPushProvider(FCM, fetchFn);
    const result = await provider.send(
      message(
        ["ok", "unregistered", "bad-token", "bad-payload", "down"].map(
          (token) => ({ token, platform: "ios" as const }),
        ),
      ),
    );
    expect(result.accepted).toBe(1);
    expect(result.invalidTokens.sort()).toEqual(["bad-token", "unregistered"]);
  });

  it("throws when the OAuth token can't be obtained (the outbox retries)", async () => {
    const provider = new FcmPushProvider(FCM, async () => ({
      ok: false,
      status: 400,
      json: async () => ({ error: "invalid_grant" }),
    }));
    await expect(
      provider.send(message([{ token: "t", platform: "android" }])),
    ).rejects.toThrow(/OAuth/);
  });
});

describe("RoutingPushProvider and the factory", () => {
  const recorder = (
    accepted: (n: number) => number,
  ): PushProvider & {
    seen: PushMessage[];
  } => {
    const seen: PushMessage[] = [];
    return {
      seen,
      async send(m) {
        seen.push(m);
        return { accepted: accepted(m.targets.length), invalidTokens: [] };
      },
    };
  };

  it("sends each target through its platform's provider and merges the results", async () => {
    const web = recorder((n) => n);
    const fcm = recorder(() => 0);
    const router = new RoutingPushProvider({ web, android: fcm, ios: fcm });
    const result = await router.send(
      message([
        { token: "https://push.example.test/1", platform: "web", keys: KEYS },
        { token: "a1", platform: "android" },
        { token: "i1", platform: "ios" },
      ]),
    );
    expect(result).toEqual({ accepted: 1, invalidTokens: [] });
    expect(web.seen[0].targets.map((t) => t.token)).toEqual([
      "https://push.example.test/1",
    ]);
    expect(fcm.seen[0].targets.map((t) => t.token)).toEqual(["a1", "i1"]);
    expect(fcm.seen[0].title).toBe("SOS");
  });

  it("propagates the error only when every provider failed", async () => {
    const failing: PushProvider = {
      send: async () => {
        throw new Error("down");
      },
    };
    const ok = recorder((n) => n);
    const both = new RoutingPushProvider({
      web: ok,
      android: failing,
      ios: failing,
    });
    expect(
      (
        await both.send(
          message([
            { token: "w", platform: "web", keys: KEYS },
            { token: "a", platform: "android" },
          ]),
        )
      ).accepted,
    ).toBe(1);
    await expect(
      both.send(message([{ token: "a", platform: "android" }])),
    ).rejects.toThrow("down");
  });

  it("falls back to the log provider for unconfigured platforms", async () => {
    const log = vi.spyOn(LogPushProvider.prototype, "send");
    const provider = createPushProvider({
      pushProvider: "auto",
      push: { vapid: null, fcm: null },
    });
    expect(provider).toBeInstanceOf(RoutingPushProvider);
    const result = await provider.send(
      message([{ token: "a", platform: "android" }]),
    );
    expect(result.accepted).toBe(1);
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
    expect(
      createPushProvider({
        pushProvider: "log",
        push: { vapid: VAPID, fcm: FCM },
      }),
    ).toBeInstanceOf(LogPushProvider);
  });
});
