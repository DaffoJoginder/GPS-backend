import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import type { Express } from "express";
import type { Knex } from "knex";
import request from "supertest";
import { vi } from "vitest";
import { PLATFORM_PERMISSIONS } from "../../src/core/authorization/index.js";
import { hashPassword } from "../../src/core/crypto/index.js";
import { LogSmsProvider } from "../../src/core/sms/index.js";
import type { FileStorage } from "../../src/core/storage/index.js";

export const PASSWORD = "Passw0rd!";

// scrypt is deliberately slow; hash the shared test password once.
let passwordHash: Promise<string> | undefined;
export function testPasswordHash(): Promise<string> {
  passwordHash ??= hashPassword(PASSWORD);
  return passwordHash;
}

export async function seedOrg(
  db: Knex,
  slug: string,
  fields: Record<string, unknown> = {},
): Promise<string> {
  const [row] = await db("organizations")
    .insert({ slug, name: `Org ${slug}`, status: "ACTIVE", ...fields })
    .returning("id");
  return row.id as string;
}

export async function seedSite(
  db: Knex,
  orgId: string,
  code: string,
): Promise<string> {
  const [row] = await db("sites")
    .insert({ organization_id: orgId, name: `Site ${code}`, code })
    .returning("id");
  return row.id as string;
}

export interface SeedAssignment {
  /** A system role key (org_admin, site_admin, ...) or a role id. */
  role: string;
  scope?: "ORG" | "SITE";
  siteIds?: string[];
  validFrom?: Date | null;
  validUntil?: Date | null;
}

export async function roleId(db: Knex, role: string): Promise<string> {
  if (/^[0-9a-f-]{36}$/.test(role)) return role;
  const row = await db("roles").where({ system_key: role }).first("id");
  if (!row) throw new Error(`no system role ${role}`);
  return row.id as string;
}

export async function assign(
  db: Knex,
  orgId: string,
  userId: string,
  a: SeedAssignment,
): Promise<string> {
  const scope = a.scope ?? "ORG";
  const [row] = await db("user_roles")
    .insert({
      organization_id: orgId,
      user_id: userId,
      role_id: await roleId(db, a.role),
      scope,
      valid_from: a.validFrom ?? null,
      valid_until: a.validUntil ?? null,
    })
    .returning("id");
  for (const siteId of a.siteIds ?? []) {
    await db("user_role_sites").insert({
      user_role_id: row.id,
      site_id: siteId,
    });
  }
  return row.id as string;
}

export async function seedUser(
  db: Knex,
  orgId: string,
  fields: {
    email?: string | null;
    phone?: string | null;
    name?: string;
    status?: string;
    persona?: string;
    password?: string | null;
    roles?: SeedAssignment[];
  } = {},
): Promise<string> {
  const email =
    fields.email === undefined
      ? `u${Math.random()}@example.test`
      : fields.email;
  const [row] = await db("users")
    .insert({
      organization_id: orgId,
      name: fields.name ?? "Test User",
      email,
      phone: fields.phone ?? null,
      password_hash:
        fields.password === null
          ? null
          : fields.password
            ? await hashPassword(fields.password)
            : await testPasswordHash(),
      status: fields.status ?? "ACTIVE",
      persona: fields.persona ?? "staff",
    })
    .returning("id");
  for (const a of fields.roles ?? []) {
    await assign(db, orgId, row.id, a);
  }
  return row.id as string;
}

export async function seedPlatformUser(
  db: Knex,
  email: string,
  fields: Record<string, unknown> = {},
): Promise<string> {
  const [row] = await db("platform_users")
    .insert({
      name: "Platform",
      email,
      password_hash: await testPasswordHash(),
      permissions: [...PLATFORM_PERMISSIONS],
      ...fields,
    })
    .returning("id");
  return row.id as string;
}

export interface SignedIn {
  accessToken: string;
  /** The raw `refresh_token=...` cookie pair to send back. */
  cookie: string;
  body: Record<string, unknown>;
}

export function refreshCookieFrom(res: request.Response): string | undefined {
  const raw = res.headers["set-cookie"] as unknown as string[] | undefined;
  const cookie = raw?.find((c) => c.startsWith("refresh_token="));
  return cookie?.split(";")[0];
}

export async function login(
  app: Express,
  orgSlug: string,
  identifier: string,
  password = PASSWORD,
): Promise<SignedIn> {
  const res = await request(app)
    .post("/api/auth/login")
    .send({ orgSlug, identifier, password });
  if (res.status !== 200) {
    throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return {
    accessToken: res.body.data.accessToken,
    cookie: refreshCookieFrom(res)!,
    body: res.body.data,
  };
}

/** Signs a parent (persona rider) in by OTP, reading the code the SMS provider was given. */
export async function otpLogin(
  app: Express,
  orgSlug: string,
  phone: string,
): Promise<SignedIn> {
  const sms = vi.spyOn(LogSmsProvider.prototype, "send");
  const requested = await request(app)
    .post("/api/auth/otp/request")
    .send({ orgSlug, phone });
  const code = sms.mock.calls.at(-1)?.[1]?.slice(0, 6);
  sms.mockRestore();
  const res = await request(app)
    .post("/api/auth/otp/verify")
    .send({ requestId: requested.body.data?.requestId, code });
  if (res.status !== 200) {
    throw new Error(
      `OTP login failed: ${res.status} ${JSON.stringify(res.body)}`,
    );
  }
  return {
    accessToken: res.body.data.accessToken,
    cookie: refreshCookieFrom(res)!,
    body: res.body.data,
  };
}

export async function platformLogin(
  app: Express,
  email: string,
): Promise<SignedIn> {
  const res = await request(app)
    .post("/api/auth/platform/login")
    .send({ email, password: PASSWORD });
  if (res.status !== 200) {
    throw new Error(
      `platform login failed: ${res.status} ${JSON.stringify(res.body)}`,
    );
  }
  return {
    accessToken: res.body.data.accessToken,
    cookie: refreshCookieFrom(res)!,
    body: res.body.data,
  };
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

export interface SeedPlan {
  name?: string;
  industry?: string | null;
  max_users?: number | null;
  max_sites?: number | null;
  max_vehicles?: number | null;
  max_passengers?: number | null;
  feature_keys?: string[];
  is_active?: boolean;
}

export async function seedPlan(
  db: Knex,
  fields: SeedPlan = {},
): Promise<string> {
  const [row] = await db("plans")
    .insert({
      name: `Plan ${Math.random().toString(36).slice(2, 8)}`,
      feature_keys: ["ALERTS", "ATTENDANCE", "LIVE_TRACKING"],
      ...fields,
    })
    .returning("id");
  return row.id as string;
}

/** Makes `planId` the organisation's current subscription. */
export async function subscribe(
  db: Knex,
  orgId: string,
  planId: string,
  kind: "TRIAL" | "MANUAL" = "MANUAL",
): Promise<string> {
  await db("subscriptions")
    .where({ organization_id: orgId })
    .whereNull("ended_at")
    .update({ ended_at: db.fn.now() });
  const [row] = await db("subscriptions")
    .insert({
      organization_id: orgId,
      plan_id: planId,
      kind,
      cycle: kind === "TRIAL" ? null : "ANNUAL",
      start_date: "2026-11-01",
    })
    .returning("id");
  return row.id as string;
}

export async function seedDevice(
  db: Knex,
  imei: string,
  fields: Record<string, unknown> = {},
): Promise<string> {
  const [row] = await db("devices")
    .insert({ imei, protocol: "GT06N", model: "GT06N", ...fields })
    .returning("id");
  return row.id as string;
}

export async function seedVehicle(
  db: Knex,
  orgId: string,
  registration: string,
  fields: Record<string, unknown> = {},
): Promise<string> {
  const [row] = await db("vehicles")
    .insert({
      organization_id: orgId,
      registration_number: registration,
      type: "BUS",
      seating_capacity: 40,
      ...fields,
    })
    .returning("id");
  return row.id as string;
}

export async function seedStaff(
  db: Knex,
  orgId: string,
  phone: string,
  fields: Record<string, unknown> = {},
): Promise<string> {
  const [row] = await db("staff_profiles")
    .insert({
      organization_id: orgId,
      kind: "DRIVER",
      name: `Staff ${phone.slice(-4)}`,
      phone,
      ...fields,
    })
    .returning("id");
  return row.id as string;
}

export async function seedStop(
  db: Knex,
  orgId: string,
  siteId: string,
  name: string,
  fields: Record<string, unknown> = {},
): Promise<string> {
  const [row] = await db("stops")
    .insert({
      organization_id: orgId,
      site_id: siteId,
      name,
      latitude: 28.6,
      longitude: 77.2,
      radius_meters: 100,
      ...fields,
    })
    .returning("id");
  return row.id as string;
}

/** A route with its stops in order: [stopId, "HH:MM"] pairs. */
export async function seedRoute(
  db: Knex,
  orgId: string,
  siteId: string,
  code: string,
  stops: [string, string][] = [],
  fields: Record<string, unknown> = {},
): Promise<string> {
  const [row] = await db("routes")
    .insert({
      organization_id: orgId,
      site_id: siteId,
      code,
      name: `Route ${code}`,
      shift: "MORNING",
      direction: "PICKUP",
      days_of_week: [0, 1, 2, 3, 4, 5, 6],
      ...fields,
    })
    .returning("id");
  if (stops.length > 0) {
    await db("route_stops").insert(
      stops.map(([stopId, time], i) => ({
        organization_id: orgId,
        route_id: row.id,
        stop_id: stopId,
        sequence: i + 1,
        scheduled_time: time,
      })),
    );
  }
  return row.id as string;
}

export async function seedTrip(
  db: Knex,
  orgId: string,
  siteId: string,
  routeId: string,
  fields: Record<string, unknown> = {},
): Promise<string> {
  const [row] = await db("trips")
    .insert({
      organization_id: orgId,
      site_id: siteId,
      route_id: routeId,
      trip_date: "2026-11-30",
      planned_start: "2026-11-30T02:00:00Z",
      planned_end: "2026-11-30T03:00:00Z",
      ...fields,
    })
    .returning("id");
  return row.id as string;
}

export async function seedPassenger(
  db: Knex,
  orgId: string,
  siteId: string,
  externalId: string,
  fields: Record<string, unknown> = {},
): Promise<string> {
  const [row] = await db("passengers")
    .insert({
      organization_id: orgId,
      site_id: siteId,
      external_id: externalId,
      first_name: `Rider ${externalId}`,
      ...fields,
    })
    .returning("id");
  return row.id as string;
}

/** A tiny PNG (magic bytes + filler) as uploads store it. */
export const TEST_PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(64, 7),
]);

/** An uploaded file row; with `storage`, its bytes are written too. */
export async function seedFile(
  db: Knex,
  orgId: string,
  purpose: "ORG_LOGO" | "PASSENGER_PHOTO" | "STAFF_PHOTO",
  storage?: FileStorage,
  bytes: Buffer = TEST_PNG,
): Promise<string> {
  const key = `files/${orgId}/${randomUUID()}`;
  if (storage) await storage.write(key, Readable.from([bytes]));
  const [row] = await db("files")
    .insert({
      organization_id: orgId,
      purpose,
      original_name: "photo.png",
      mime: "image/png",
      size_bytes: bytes.length,
      sha256: "0".repeat(64),
      storage_key: key,
    })
    .returning("id");
  return row.id as string;
}
