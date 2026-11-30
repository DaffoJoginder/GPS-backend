import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Knex } from "knex";
import pino from "pino";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../../src/app.js";
import { getConfig, setConfig } from "../../../src/config.js";
import { LocalFileStorage } from "../../../src/core/storage/index.js";
import { notificationRetentionJob } from "../../../src/modules/notification/index.js";
import {
  createMaintenanceScheduler,
  rateLimitCleanupJob,
  safeFileName,
  sniffMime,
} from "../../../src/modules/system/index.js";
import { cleanDb, closeTestDb, openTestDb } from "../../helpers/db.js";
import { bearer, login, seedOrg, seedUser } from "../../helpers/fixtures.js";

const MAX = 1024;
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(200, 7),
]);
const JPEG = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  Buffer.alloc(100, 1),
]);

let db: Knex;
let dir: string;
let storage: LocalFileStorage;
let orgId: string;
const tokens: Record<string, string> = {};
const app = () => createApp({ db, storage });
const upload = (
  who: string | null,
  query: string,
  body: Buffer,
  type = "image/png",
) => {
  const r = request(app())
    .post(`/api/files?${query}`)
    .set("Content-Type", type);
  if (who) r.set(bearer(tokens[who]));
  return r.send(body);
};
const stored = async () => {
  try {
    return (await readdir(join(dir, "files", orgId))).filter(
      (f) => !f.endsWith(".part"),
    );
  } catch {
    return [];
  }
};

beforeAll(async () => {
  db = await openTestDb();
  setConfig({
    ...getConfig(),
    storage: { ...getConfig().storage, uploadMaxBytes: MAX },
  });
  dir = await mkdtemp(join(tmpdir(), "gps-files-"));
  storage = new LocalFileStorage(dir);
});
afterAll(async () => {
  await cleanDb(db);
  await closeTestDb(db);
  await rm(dir, { recursive: true, force: true });
});

beforeEach(async () => {
  await cleanDb(db);
  await rm(dir, { recursive: true, force: true });
  orgId = await seedOrg(db, "alpha");
  await seedUser(db, orgId, {
    email: "admin@a.test",
    roles: [{ role: "org_admin" }],
  });
  await seedUser(db, orgId, {
    email: "driver@a.test",
    roles: [{ role: "driver" }],
  });
  const beta = await seedOrg(db, "beta");
  await seedUser(db, beta, {
    email: "admin@b.test",
    roles: [{ role: "org_admin" }],
  });
  tokens.admin = (await login(app(), "alpha", "admin@a.test")).accessToken;
  tokens.driver = (await login(app(), "alpha", "driver@a.test")).accessToken;
  tokens.beta = (await login(app(), "beta", "admin@b.test")).accessToken;
});

describe("POST /api/files", () => {
  it("stores an image within the limit with the sniffed type, not the declared one", async () => {
    const res = await upload(
      "admin",
      "purpose=ORG_LOGO&name=../../logo%22.jpg",
      JPEG,
      "text/html",
    );
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      purpose: "ORG_LOGO",
      name: "logo.jpg",
      mime: "image/jpeg",
      sizeBytes: JPEG.length,
    });
    const content = await request(app())
      .get(res.body.data.url)
      .set(bearer(tokens.driver))
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on("data", (c: Buffer) => chunks.push(c));
        r.on("end", () => cb(null, Buffer.concat(chunks)));
      });
    expect(content.status).toBe(200);
    expect(content.headers["content-type"]).toBe("image/jpeg");
    expect(content.headers["x-content-type-options"]).toBe("nosniff");
    expect(Buffer.compare(content.body as Buffer, JPEG)).toBe(0);
    // Another organisation can't read it.
    expect(
      (await request(app()).get(res.body.data.url).set(bearer(tokens.beta)))
        .status,
    ).toBe(404);
    expect(
      (await db("audit_logs").where({ action: "FILE_UPLOADED" })).length,
    ).toBe(1);
  });

  it("refuses a body over the limit (declared or streamed) and stores nothing", async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(MAX, 1)]);
    const declared = await upload("admin", "purpose=ORG_LOGO", big);
    expect(declared.status).toBe(413);
    expect(declared.body.error.messageKey).toBe("file.tooLarge");

    const chunked = request(app())
      .post("/api/files?purpose=ORG_LOGO")
      .set(bearer(tokens.admin))
      .set("Content-Type", "application/octet-stream");
    for (let i = 0; i < 8; i += 1) chunked.write(PNG);
    const streamed = await chunked;
    expect(streamed.status).toBe(413);
    expect(await stored()).toEqual([]);
    expect(await db("files").count({ n: "*" })).toEqual([{ n: "0" }]);
  });

  it("refuses unrecognised or non-image content and empty bodies", async () => {
    const html = await upload(
      "admin",
      "purpose=ORG_LOGO",
      Buffer.from("<svg onload=alert(1)>"),
      "image/png",
    );
    expect(html.status).toBe(415);
    expect(html.body.error.messageKey).toBe("file.typeNotAllowed");
    const empty = await upload("admin", "purpose=ORG_LOGO", Buffer.alloc(0));
    expect(empty.status).toBe(400);
    expect(empty.body.error.messageKey).toBe("file.empty");
    const purpose = await upload("admin", "purpose=EXE", PNG);
    expect(purpose.body.error.messageKey).toBe("file.invalidRequest");
    expect(await stored()).toEqual([]);
  });

  it("checks the token and the purpose's permission before reading the body", async () => {
    expect((await upload(null, "purpose=ORG_LOGO", PNG)).status).toBe(401);
    const driver = await upload("driver", "purpose=PASSENGER_PHOTO", PNG);
    expect(driver.status).toBe(403);
    expect(await stored()).toEqual([]);
  });
});

describe("helpers", () => {
  it("sniffs magic bytes", () => {
    expect(sniffMime(PNG)).toBe("image/png");
    expect(sniffMime(Buffer.from("RIFF0000WEBPVP8 "))).toBe("image/webp");
    expect(sniffMime(Buffer.from("%PDF-1.4 hello"))).toBeNull();
    expect(safeFileName("C:\\x\\a\u0000b.png")).toBe("ab.png");
    expect(safeFileName("")).toBe("upload");
  });
});

describe("maintenance", () => {
  it("purges stale rows, one instance at a time", async () => {
    await db("rate_limits").insert([
      {
        key: "old",
        count: 1,
        window_started_at: new Date(0),
        updated_at: new Date(0),
      },
      {
        key: "fresh",
        count: 1,
        window_started_at: new Date(),
        updated_at: new Date(),
      },
      {
        key: "locked",
        count: 5,
        window_started_at: new Date(0),
        updated_at: new Date(0),
        locked_until: new Date(Date.now() + 60_000),
      },
    ]);
    const userId = (
      await db("users").where({ email: "admin@a.test" }).first("id")
    ).id;
    await db("notifications").insert([
      {
        organization_id: orgId,
        user_id: userId,
        event_code: "x",
        severity: "INFO",
        params: "{}",
        dedupe_key: "a",
        created_at: new Date(Date.now() - 100 * 86_400_000),
      },
      {
        organization_id: orgId,
        user_id: userId,
        event_code: "y",
        severity: "INFO",
        params: "{}",
        dedupe_key: "b",
      },
    ]);
    const scheduler = createMaintenanceScheduler({
      db,
      logger: pino({ level: "silent" }),
      intervalSeconds: 3600,
      jobs: [rateLimitCleanupJob, notificationRetentionJob(90)],
    });
    // Another instance holding the lock makes this one skip.
    const held = await db.transaction(async (trx) => {
      await trx.raw(
        "SELECT pg_advisory_xact_lock(hashtextextended('maintenance:rate-limits', 10))",
      );
      return scheduler.runOnce();
    });
    expect(held).toEqual({ "rate-limits": "skipped", notifications: 1 });
    const result = await scheduler.runOnce();
    expect(result).toEqual({ "rate-limits": 1, notifications: 0 });
    const keys = await db("rate_limits").pluck("key");
    expect(keys).toEqual(expect.arrayContaining(["fresh", "locked"]));
    expect(keys).not.toContain("old");
    expect(await db("notifications").pluck("event_code")).toEqual(["y"]);
  });
});
