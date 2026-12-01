import request from "supertest";
import type { Knex } from "knex";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { createApp } from "../../../src/app.js";
import { sha256 } from "../../../src/core/crypto/index.js";
import { LogSmsProvider } from "../../../src/core/sms/index.js";
import { cleanDb, closeTestDb, openTestDb } from "../../helpers/db.js";
import { bearer, seedOrg, seedUser } from "../../helpers/fixtures.js";

let db: Knex;
const app = () => createApp({ db });
const PHONE = "+919812345678";

beforeAll(async () => {
  db = await openTestDb();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await cleanDb(db);
});
afterAll(() => closeTestDb(db));

async function seedParent(slug = "alpha", phone = PHONE) {
  const orgId = await seedOrg(db, slug);
  await seedUser(db, orgId, {
    email: null,
    phone,
    persona: "rider",
    password: null,
    roles: [{ role: "parent" }],
  });
  return orgId;
}

/** Requests a code and returns it as the SMS provider received it. */
async function requestCode(slug = "alpha", phone = PHONE) {
  const send = vi.spyOn(LogSmsProvider.prototype, "send");
  const res = await request(app())
    .post("/api/auth/otp/request")
    .send({ orgSlug: slug, phone });
  const message = send.mock.calls.at(-1)?.[1];
  send.mockRestore();
  return {
    res,
    requestId: res.body.data?.requestId as string,
    code: message?.slice(0, 6),
  };
}

const verify = (requestId: string, code: string) =>
  request(app()).post("/api/auth/otp/verify").send({ requestId, code });

describe("POST /api/auth/otp/request", () => {
  it("texts a code to a parent of that organisation", async () => {
    await seedParent();
    const { res, code } = await requestCode();
    expect(res.status).toBe(202);
    expect(res.body.data).toMatchObject({
      expiresInSeconds: 300,
      resendAfterSeconds: 60,
    });
    expect(code).toMatch(/^\d{6}$/);
  });

  it("answers the same for an unknown phone, org or another org's parent, without texting anyone", async () => {
    await seedParent("alpha");
    await seedOrg(db, "beta");
    const send = vi.spyOn(LogSmsProvider.prototype, "send");

    for (const body of [
      { orgSlug: "alpha", phone: "+919800000000" },
      { orgSlug: "nope", phone: PHONE },
      { orgSlug: "beta", phone: PHONE },
    ]) {
      const res = await request(app()).post("/api/auth/otp/request").send(body);
      expect(res.status).toBe(202);
      expect(Object.keys(res.body.data).sort()).toEqual([
        "expiresInSeconds",
        "requestId",
        "resendAfterSeconds",
      ]);
    }
    expect(send).not.toHaveBeenCalled();
  });

  it("answers a known phone the same when the SMS provider fails or is slow (no enumeration)", async () => {
    const orgId = await seedParent();
    const other = "+919800000078";
    await seedUser(db, orgId, {
      email: null,
      phone: other,
      persona: "rider",
      password: null,
      roles: [{ role: "parent" }],
    });
    const send = vi
      .spyOn(LogSmsProvider.prototype, "send")
      .mockRejectedValueOnce(new Error("provider down"))
      .mockImplementationOnce(
        () => new Promise((resolve) => setTimeout(resolve, 3000)),
      );
    const otpRequest = (phone: string) =>
      request(app())
        .post("/api/auth/otp/request")
        .send({ orgSlug: "alpha", phone });

    const failed = await otpRequest(PHONE);
    expect(failed.status).toBe(202);
    expect(failed.body.data.requestId).toEqual(expect.any(String));

    const started = Date.now();
    const slow = await otpRequest(other);
    expect(slow.status).toBe(202);
    expect(Date.now() - started).toBeLessThan(2000);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("allows one code a minute per phone, for known and unknown phones alike", async () => {
    await seedParent();
    for (const phone of [PHONE, "+919800000000"]) {
      expect(
        (
          await request(app())
            .post("/api/auth/otp/request")
            .send({ orgSlug: "alpha", phone })
        ).status,
      ).toBe(202);
      const again = await request(app())
        .post("/api/auth/otp/request")
        .send({ orgSlug: "alpha", phone });
      expect(again.status).toBe(429);
      expect(again.body.error).toMatchObject({
        messageKey: "auth.otpSendLimit",
        retryAfterSeconds: expect.any(Number),
      });
    }
  });

  it("caps sends per phone at 3 per 15 minutes", async () => {
    await seedParent();
    for (let i = 0; i < 3; i++) {
      expect((await requestCode()).res.status).toBe(202);
      // Skip the one-a-minute cooldown; the 15-minute counter keeps counting.
      await db("rate_limits")
        .where({ key: sha256(`otp-resend:alpha:${PHONE}`) })
        .del();
    }
    expect((await requestCode()).res.status).toBe(429);
  });

  it("rejects a phone that isn't E.164", async () => {
    const res = await request(app())
      .post("/api/auth/otp/request")
      .send({ orgSlug: "alpha", phone: "98123" });
    expect(res.status).toBe(400);
    expect(res.body.error.messageKey).toBe("auth.invalidRequest");
  });
});

describe("POST /api/auth/otp/verify", () => {
  it("signs the parent in with a 30-day refresh cookie", async () => {
    await seedParent();
    const { requestId, code } = await requestCode();

    const res = await verify(requestId, code!);

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      audience: "tenant",
      persona: "rider",
    });
    const cookie = (res.headers["set-cookie"] as unknown as string[])[0];
    expect(cookie).toMatch(/Max-Age=2592000/);
    const me = await request(app())
      .get("/api/auth/me")
      .set(bearer(res.body.data.accessToken));
    expect(me.body.data.permissions).toEqual([
      "tracking.live.own",
      "trip.view.own",
    ]);
  });

  it("counts wrong codes and refuses even the right code after 3 attempts", async () => {
    await seedParent();
    const { requestId, code } = await requestCode();
    const wrong = code === "000000" ? "111111" : "000000";

    const first = await verify(requestId, wrong);
    expect(first.status).toBe(400);
    expect(first.body.error).toEqual({
      messageKey: "auth.otpInvalid",
      attemptsLeft: 2,
    });
    expect((await verify(requestId, wrong)).body.error.attemptsLeft).toBe(1);
    expect((await verify(requestId, wrong)).status).toBe(429);

    const right = await verify(requestId, code!);
    expect(right.status).toBe(429);
    expect(right.body.error.messageKey).toBe("auth.otpAttemptsExceeded");
  });

  it("counts parallel guesses atomically: never more than 3 comparisons", async () => {
    await seedParent();
    const { requestId, code } = await requestCode();
    const wrong = code === "000000" ? "111111" : "000000";

    await Promise.all(
      Array.from({ length: 10 }, () => verify(requestId, wrong)),
    );

    const row = await db("otp_codes").where({ request_id: requestId }).first();
    expect(row.attempts).toBe(3);
    expect((await verify(requestId, code!)).status).toBe(429);
  });

  it("uses a code once", async () => {
    await seedParent();
    const { requestId, code } = await requestCode();
    expect((await verify(requestId, code!)).status).toBe(200);
    const again = await verify(requestId, code!);
    expect(again.status).toBe(400);
    expect(again.body.error.messageKey).toBe("auth.otpExpired");
  });

  it("refuses an expired code and an unknown request id", async () => {
    await seedParent();
    const { requestId, code } = await requestCode();
    await db("otp_codes")
      .where({ request_id: requestId })
      .update({ expires_at: new Date(Date.now() - 1000) });
    expect((await verify(requestId, code!)).body.error.messageKey).toBe(
      "auth.otpExpired",
    );
    expect(
      (await verify("6f1c7d1e-3c4b-4f8e-9a77-1f7e2d3c4b5a", "123456")).status,
    ).toBe(400);
  });

  it("never signs anyone in from a code requested for an unknown phone", async () => {
    await seedParent();
    const res = await request(app())
      .post("/api/auth/otp/request")
      .send({ orgSlug: "alpha", phone: "+919800000000" });
    const requestId = res.body.data.requestId;
    const results = await Promise.all(
      ["000000", "123456", "999999"].map((c) => verify(requestId, c)),
    );
    expect(results.every((r) => r.status !== 200)).toBe(true);
  });

  it("throttles verification per client IP", async () => {
    await seedParent();
    const statuses: number[] = [];
    for (let i = 0; i < 21; i++) {
      statuses.push(
        (await verify("6f1c7d1e-3c4b-4f8e-9a77-1f7e2d3c4b5a", "123456")).status,
      );
    }
    expect(statuses.at(-1)).toBe(429);
  });
});
