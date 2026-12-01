import type { Knex } from "knex";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { RateLimiter } from "../../../src/core/rate-limit/index.js";
import { cleanDb, closeTestDb, openTestDb } from "../../helpers/db.js";

let db: Knex;
beforeAll(async () => {
  db = await openTestDb();
});
afterEach(() => cleanDb(db));
afterAll(() => closeTestDb(db));

describe("RateLimiter", () => {
  it("allows `limit` hits per window, counting concurrent hits exactly", async () => {
    const limiter = new RateLimiter(db);
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        limiter.hit("b", { limit: 4, windowSeconds: 60 }),
      ),
    );
    expect(results.filter((r) => r.allowed)).toHaveLength(4);
    expect(Math.max(...results.map((r) => r.count))).toBe(10);
  });

  it("starts a new window once the old one has passed", async () => {
    const limiter = new RateLimiter(db);
    await limiter.hit("b", { limit: 1, windowSeconds: 60 });
    expect(
      (await limiter.hit("b", { limit: 1, windowSeconds: 60 })).allowed,
    ).toBe(false);
    await db("rate_limits").update({
      window_started_at: new Date(Date.now() - 61_000),
    });
    expect(
      (await limiter.hit("b", { limit: 1, windowSeconds: 60 })).allowed,
    ).toBe(true);
  });

  it("locks after max failures and unlocks on reset; stores no raw bucket name", async () => {
    const limiter = new RateLimiter(db);
    const opts = { maxFailures: 2, windowSeconds: 60, lockSeconds: 120 };
    await limiter.recordFailure("login:a@b.test", opts);
    expect(await limiter.lockedFor("login:a@b.test")).toBe(0);
    await limiter.recordFailure("login:a@b.test", opts);
    expect(await limiter.lockedFor("login:a@b.test")).toBeGreaterThan(100);
    const keys = await db("rate_limits").pluck("key");
    expect(keys.join()).not.toContain("a@b.test");
    await limiter.reset("login:a@b.test");
    expect(await limiter.lockedFor("login:a@b.test")).toBe(0);
  });
});
