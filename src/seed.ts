// Dev seed: npm run seed. Creates (if missing) a platform super admin and one
// demo organisation with an Org Admin, two sites with addresses, two demo
// vehicles, and a demo route with stops and riders, from SEED_* env vars —
// no password lives in code. Existing accounts are left untouched (their
// passwords are never reset by re-running it).
import "dotenv/config";
import { PLATFORM_ROLE_PERMISSIONS } from "./core/authorization/index.js";
import { hashPassword } from "./core/crypto/index.js";
import { createDb } from "./core/db/index.js";
import { createTransactionRunner } from "./core/repository/index.js";
import { createAccessRepos } from "./modules/access/index.js";
import { createFleetRepos } from "./modules/fleet/index.js";
import { createPassengerRepos } from "./modules/passenger/index.js";
import { createPlatformRepos } from "./modules/platform/index.js";
import { createTransportRepos } from "./modules/transport/index.js";
import { isStrongPassword, normalizeEmail } from "./modules/auth/index.js";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

function password(name: string): string {
  const value = required(name);
  if (!isStrongPassword(value)) {
    throw new Error(`${name} must be 8+ characters with a letter and a digit`);
  }
  return value;
}

const databaseUrl = required("DATABASE_URL");
const platformEmail = normalizeEmail(required("SEED_PLATFORM_ADMIN_EMAIL"));
const platformPassword = password("SEED_PLATFORM_ADMIN_PASSWORD");
const orgSlug = (process.env.SEED_ORG_SLUG ?? "demo").trim().toLowerCase();
const orgName = process.env.SEED_ORG_NAME?.trim() || "Demo School";
const orgAdminEmail = normalizeEmail(required("SEED_ORG_ADMIN_EMAIL"));
const orgAdminPassword = password("SEED_ORG_ADMIN_PASSWORD");
/** Optional: a parent who signs in by OTP (E.164, e.g. +919812345678). */
const riderPhone = process.env.SEED_RIDER_PHONE?.trim() || null;
/**
 * Optional: a driver account (field app) linked to a staff profile that
 * crews the demo bus and route M1. Password from env only.
 */
const driverEmail = process.env.SEED_DRIVER_EMAIL?.trim()
  ? normalizeEmail(process.env.SEED_DRIVER_EMAIL)
  : null;
const driverPassword = driverEmail ? password("SEED_DRIVER_PASSWORD") : null;
const driverPhone = process.env.SEED_DRIVER_PHONE?.trim() || "+919800000201";

/** Demo sites (created with the organisation) and the vehicles added when it has none. */
const DEMO_SITES = [
  {
    code: "MAIN",
    address: "Sector 12, Dwarka, New Delhi",
    latitude: 28.5921,
    longitude: 77.046,
  },
  {
    code: "EAST",
    address: "Mayur Vihar Phase 1, New Delhi",
    latitude: 28.6077,
    longitude: 77.2948,
  },
];
const DEMO_VEHICLES = [
  { registration: "DL01PA0001", siteCode: "MAIN", seats: 40 },
  { registration: "DL01PA0002", siteCode: "EAST", seats: 32 },
];
/**
 * Trackers installed on the demo vehicles: the gateway simulator's demo IMEIs
 * (GPS-ProtocolServer `npm run simulate`), so a local gateway with
 * ALLOW_UNKNOWN_IMEI=false streams positions for them. Valkey's directory is
 * filled from these rows by `npm run directory:sync` or the worker's start.
 */
const DEMO_TRACKERS = [
  { imei: "356938035643809", registration: "DL01PA0001" },
  { imei: "490154203237518", registration: "DL01PA0002" },
];
/** Demo morning route at MAIN (added when the organisation has no stops). */
const DEMO_STOPS = [
  {
    name: "Dwarka Sector 6",
    latitude: 28.5893,
    longitude: 77.0596,
    time: "07:00",
  },
  {
    name: "Dwarka Sector 10",
    latitude: 28.5815,
    longitude: 77.0569,
    time: "07:15",
  },
  {
    name: "Main Campus gate",
    latitude: 28.5921,
    longitude: 77.046,
    time: "07:40",
  },
];
const DEMO_RIDERS = [
  {
    externalId: "DEMO-001",
    firstName: "Aarav",
    lastName: "Sharma",
    grade: "5",
    stop: 0,
  },
  {
    externalId: "DEMO-002",
    firstName: "Diya",
    lastName: "Sharma",
    grade: "3",
    stop: 0,
  },
  {
    externalId: "DEMO-003",
    firstName: "Kabir",
    lastName: "Mehta",
    grade: "5",
    stop: 1,
  },
];

/** Starting catalogue; edit plans in the platform portal afterwards. */
const CATALOGUE_PLANS = [
  {
    name: "Starter",
    industry: "SCHOOL" as const,
    max_sites: 1,
    max_vehicles: 10,
    max_passengers: 500,
    max_users: 10,
    sms_credits: 1000,
    retention_days: 90,
    feature_keys: ["ALERTS", "LIVE_TRACKING"],
  },
  {
    name: "Growth",
    industry: "SCHOOL" as const,
    max_sites: 5,
    max_vehicles: 50,
    max_passengers: 3000,
    max_users: 40,
    sms_credits: 5000,
    retention_days: 365,
    feature_keys: ["ALERTS", "ATTENDANCE", "LIVE_TRACKING"],
  },
  {
    name: "Enterprise",
    industry: "SCHOOL" as const,
    max_sites: 50,
    max_vehicles: 500,
    max_passengers: 25000,
    max_users: 200,
    sms_credits: 25000,
    retention_days: 730,
    feature_keys: ["ALERTS", "ATTENDANCE", "LIVE_TRACKING"],
  },
  {
    name: "Shuttle",
    industry: "SHUTTLE" as const,
    max_sites: 8,
    max_vehicles: 25,
    max_passengers: 400,
    max_users: 30,
    sms_credits: 4000,
    retention_days: 365,
    feature_keys: ["ALERTS", "ATTENDANCE", "LIVE_TRACKING"],
  },
  {
    name: "Fleet",
    industry: "FLEET" as const,
    max_sites: 15,
    max_vehicles: 80,
    max_passengers: 0,
    max_users: 25,
    sms_credits: 2000,
    retention_days: 365,
    feature_keys: ["ALERTS", "LIVE_TRACKING"],
  },
];

const db = createDb(databaseUrl);
const log = (line: string) => console.log(`seed: ${line}`);

try {
  await createTransactionRunner(
    db,
    createAccessRepos,
  )(async (r) => {
    if (await r.auth.platformUsers.findByEmail(platformEmail)) {
      log(`platform admin ${platformEmail} exists, left unchanged`);
    } else {
      await r.auth.platformUsers.insert({
        name: "Platform Admin",
        email: platformEmail,
        password_hash: await hashPassword(platformPassword),
        status: "ACTIVE",
        role: "SA",
        permissions: [...PLATFORM_ROLE_PERMISSIONS.SA],
        token_version: 0,
        invite_token_hash: null,
        invite_expires_at: null,
        last_login_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      });
      log(`created platform admin ${platformEmail}`);
    }

    let org = await r.auth.orgs.findBySlug(orgSlug);
    if (!org) {
      org = await r.auth.orgs.insert({
        slug: orgSlug,
        name: orgName,
        status: "ACTIVE",
        status_reason: null,
        industry: "SCHOOL",
        enabled_modules: [
          "sites",
          "fleet",
          "transport",
          "tracking",
          "alerts",
          "passengers",
        ],
        timezone: "Asia/Kolkata",
        contact_email: orgAdminEmail,
        contact_phone: null,
        logo_url: null,
        logo_file_id: null,
        sms_credits_remaining: 0,
        default_settings: null,
        created_at: new Date(),
        updated_at: new Date(),
      });
      log(`created organisation ${orgSlug}`);
      for (const [name, code] of [
        ["Main Campus", "MAIN"],
        ["East Campus", "EAST"],
      ]) {
        await r.sites.insert(org.id, { name, code, status: "ACTIVE" });
      }
      log("created sites MAIN and EAST");
    } else {
      log(`organisation ${orgSlug} exists`);
    }

    const orgAdminRole = await r.roles.findSystemByKey("org_admin");
    const parentRole = await r.roles.findSystemByKey("parent");
    if (!orgAdminRole || !parentRole) {
      throw new Error("System roles missing: run npm run migrate first");
    }

    if (riderPhone) {
      if (
        await r.auth.users.findByIdentifier(org.id, {
          kind: "phone",
          value: riderPhone,
        })
      ) {
        log(`parent ${riderPhone} exists, left unchanged`);
      } else {
        const rider = await r.auth.users.insert(org.id, {
          name: "Demo Parent",
          email: null,
          phone: riderPhone,
          password_hash: null,
          status: "ACTIVE",
          persona: "rider",
          token_version: 0,
          preferred_language: "en",
          invite_token_hash: null,
          invite_expires_at: null,
          last_login_at: null,
          created_at: new Date(),
          updated_at: new Date(),
        });
        await r.userRoles.replaceForUser(org.id, rider.id, [
          {
            roleId: parentRole.id,
            scope: "ORG",
            siteIds: [],
            validFrom: null,
            validUntil: null,
          },
        ]);
        log(`created parent ${riderPhone} (OTP sign-in)`);
      }
    }

    const existing = await r.auth.users.findByIdentifier(org.id, {
      kind: "email",
      value: orgAdminEmail,
    });
    if (existing) {
      log(`org admin ${orgAdminEmail} exists, left unchanged`);
      return;
    }
    const admin = await r.auth.users.insert(org.id, {
      name: "Org Admin",
      email: orgAdminEmail,
      phone: null,
      password_hash: await hashPassword(orgAdminPassword),
      status: "ACTIVE",
      persona: "org_admin",
      token_version: 0,
      preferred_language: "en",
      invite_token_hash: null,
      invite_expires_at: null,
      last_login_at: null,
      created_at: new Date(),
      updated_at: new Date(),
    });
    await r.userRoles.replaceForUser(org.id, admin.id, [
      {
        roleId: orgAdminRole.id,
        scope: "ORG",
        siteIds: [],
        validFrom: null,
        validUntil: null,
      },
    ]);
    log(`created org admin ${orgAdminEmail} in ${orgSlug}`);
  });

  // Plan catalogue (only when there are no plans yet), and the demo org on
  // the Growth plan so its permissions follow a real subscription.
  await createTransactionRunner(
    db,
    createPlatformRepos,
  )(async (r) => {
    const existing = await r.plans.paginatePlans({ page: 1, pageSize: 1 });
    if (existing.total === 0) {
      for (const plan of CATALOGUE_PLANS) {
        await r.plans.insert({
          ...plan,
          is_active: true,
          created_at: new Date(),
          updated_at: new Date(),
        });
      }
      log(`created ${CATALOGUE_PLANS.length} catalogue plans`);
    } else {
      log("plans exist, left unchanged");
    }
    const org = await r.orgs.findBySlug(orgSlug);
    const growth = await r.plans.findByName("Growth");
    if (org && growth && !(await r.subscriptions.current(org.id))) {
      await r.subscriptions.insert(org.id, {
        plan_id: growth.id,
        kind: "MANUAL",
        cycle: "ANNUAL",
        start_date: new Date().toISOString().slice(0, 10),
        end_date: null,
        ended_at: null,
        created_by: null,
        created_at: new Date(),
      });
      log(`subscribed ${orgSlug} to Growth`);
    }
  });
  // Demo site addresses (only where none is set yet) and demo vehicles
  // (only when the organisation has none).
  await createTransactionRunner(
    db,
    createFleetRepos,
  )(async (r) => {
    const org = await createAccessRepos(db).auth.orgs.findBySlug(orgSlug);
    if (!org) return;
    const sites = await r.sites.listOptions(org.id, null);
    const byCode = new Map(sites.map((s) => [s.code, s]));
    for (const demo of DEMO_SITES) {
      const site = byCode.get(demo.code);
      if (site && site.address === "") {
        await r.sites.update(org.id, site.id, {
          address: demo.address,
          latitude: demo.latitude,
          longitude: demo.longitude,
          updated_at: new Date(),
        });
        log(`set the address of site ${demo.code}`);
      }
    }
    if ((await r.vehicles.countLive(org.id)) > 0) {
      log("vehicles exist, left unchanged");
      return;
    }
    for (const demo of DEMO_VEHICLES) {
      await r.vehicles.insert(org.id, {
        site_id: byCode.get(demo.siteCode)?.id ?? null,
        registration_number: demo.registration,
        type: "BUS",
        make: null,
        model: null,
        year: null,
        seating_capacity: demo.seats,
        colour: null,
        fuel: null,
        overspeed_limit_kmh: null,
        status: "ACTIVE",
        deleted_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      });
    }
    log(`created ${DEMO_VEHICLES.length} demo vehicles`);
  });
  // Demo trackers: added to stock, allocated to the organisation and
  // installed on the demo vehicles — each step only where it hasn't happened.
  await db.transaction(async (trx) => {
    const org = await createAccessRepos(trx).auth.orgs.findBySlug(orgSlug);
    if (!org) return;
    const platform = createPlatformRepos(trx);
    const fleet = createFleetRepos(trx);
    await platform.devices.insertNew(
      DEMO_TRACKERS.map((t) => ({
        imei: t.imei,
        sim_number: null,
        protocol: "GT06N",
        model: "GT06N",
      })),
    );
    const devices = await platform.devices.findByImeis(
      DEMO_TRACKERS.map((t) => t.imei),
    );
    await platform.devices.allocate(
      devices.filter((d) => d.status === "IN_STOCK").map((d) => d.id),
      org.id,
    );
    let installed = 0;
    for (const tracker of DEMO_TRACKERS) {
      const device = devices.find((d) => d.imei === tracker.imei);
      const vehicle = await fleet.vehicles.findByRegistration(
        org.id,
        tracker.registration,
      );
      if (!device || !vehicle) continue;
      const [current] = await fleet.installs.activeForVehicles(org.id, [
        vehicle.id,
      ]);
      if (current) continue;
      if (!(await fleet.devices.markInstalled(org.id, device.id))) continue;
      await fleet.installs.insert(org.id, {
        vehicle_id: vehicle.id,
        device_id: device.id,
        installed_at: new Date(),
        removed_at: null,
        installed_by: null,
        removed_by: null,
      });
      installed += 1;
    }
    if (installed > 0) log(`installed ${installed} demo trackers`);
  });
  // Demo stops, a morning route and riders with a guardian and transport
  // (only when the organisation has no stops yet).
  await createTransactionRunner(
    db,
    createPassengerRepos,
  )(async (r) => {
    const org = await createAccessRepos(db).auth.orgs.findBySlug(orgSlug);
    if (!org) return;
    const site = (await r.sites.listOptions(org.id, null)).find(
      (s) => s.code === "MAIN",
    );
    if (!site) return;
    if ((await r.stops.count(org.id)) > 0) {
      log("stops exist, demo route left unchanged");
      return;
    }
    const stops: { id: string }[] = [];
    for (const demo of DEMO_STOPS) {
      stops.push(
        await r.stops.insert(org.id, {
          site_id: site.id,
          name: demo.name,
          landmark: null,
          latitude: demo.latitude,
          longitude: demo.longitude,
          radius_meters: 100,
          created_at: new Date(),
          updated_at: new Date(),
        }),
      );
    }
    const bus = await createFleetRepos(db).vehicles.findByRegistration(
      org.id,
      "DL01PA0001",
    );
    const route = await r.routes.insert(org.id, {
      site_id: site.id,
      code: "M1",
      name: "Dwarka morning",
      shift: "MORNING",
      direction: "PICKUP",
      days_of_week: [1, 2, 3, 4, 5],
      default_vehicle_id: bus?.site_id === site.id ? bus.id : null,
      active: true,
      created_at: new Date(),
      updated_at: new Date(),
    });
    await r.routeStops.replaceForRoute(
      org.id,
      route.id,
      DEMO_STOPS.map((demo, i) => ({
        stop_id: stops[i].id,
        sequence: i + 1,
        scheduled_time: demo.time,
      })),
    );
    const { user: guardian } = await r.parents.ensureParent(org.id, {
      name: "Demo Parent",
      phone: riderPhone ?? "+919800000101",
    });
    const today = new Date().toISOString().slice(0, 10);
    for (const demo of DEMO_RIDERS) {
      const rider = await r.passengers.insert(org.id, {
        site_id: site.id,
        external_id: demo.externalId,
        first_name: demo.firstName,
        last_name: demo.lastName,
        photo_url: null,
        photo_file_id: null,
        profile: { grade: demo.grade },
        status: "ACTIVE",
        created_at: new Date(),
        updated_at: new Date(),
      });
      await r.guardians.insert(org.id, {
        passenger_id: rider.id,
        user_id: guardian.id,
        relation: "MOTHER",
        is_primary: true,
        receives_alerts: true,
        created_at: new Date(),
      });
      await r.assignments.insert(org.id, {
        passenger_id: rider.id,
        pickup_route_id: route.id,
        pickup_stop_id: stops[demo.stop].id,
        drop_route_id: null,
        drop_stop_id: null,
        valid_from: today,
        valid_to: null,
        created_by: null,
        created_at: new Date(),
      });
    }
    log(
      `created ${DEMO_STOPS.length} stops, route M1 and ${DEMO_RIDERS.length} riders at MAIN`,
    );
  });
  // Demo driver (only with SEED_DRIVER_EMAIL): a sign-in account, its staff
  // profile, the primary crew of DL01PA0001 and the driver of route M1's
  // trips from today on that have none yet (generated trips copy the crew).
  if (driverEmail && driverPassword) {
    await db.transaction(async (trx) => {
      const access = createAccessRepos(trx);
      const org = await access.auth.orgs.findBySlug(orgSlug);
      if (!org) return;
      const driverRole = await access.roles.findSystemByKey("driver");
      if (!driverRole) throw new Error("System roles missing: run migrate");
      let user = await access.auth.users.findByIdentifier(org.id, {
        kind: "email",
        value: driverEmail,
      });
      if (user) {
        log(`driver ${driverEmail} exists, left unchanged`);
      } else {
        user = await access.auth.users.insert(org.id, {
          name: "Demo Driver",
          email: driverEmail,
          phone: null,
          password_hash: await hashPassword(driverPassword),
          status: "ACTIVE",
          persona: "driver",
          token_version: 0,
          preferred_language: "en",
          invite_token_hash: null,
          invite_expires_at: null,
          last_login_at: null,
          created_at: new Date(),
          updated_at: new Date(),
        });
        await access.userRoles.replaceForUser(org.id, user.id, [
          {
            roleId: driverRole.id,
            scope: "ORG",
            siteIds: [],
            validFrom: null,
            validUntil: null,
          },
        ]);
        log(`created driver ${driverEmail}`);
      }
      const fleet = createFleetRepos(trx);
      const bus = await fleet.vehicles.findByRegistration(org.id, "DL01PA0001");
      let profile = await fleet.staff.findOne(org.id, { user_id: user.id });
      if (!profile) {
        profile = await fleet.staff.insert(org.id, {
          site_id: bus?.site_id ?? null,
          user_id: user.id,
          kind: "DRIVER",
          name: "Demo Driver",
          phone: driverPhone,
          email: driverEmail,
          status: "ACTIVE",
          licence_number: null,
          licence_expiry: null,
          joining_date: null,
          emergency_contact_name: null,
          emergency_contact_phone: null,
          photo_file_id: null,
          created_at: new Date(),
          updated_at: new Date(),
        });
        log("created the demo driver's staff profile");
      }
      const today = new Date().toISOString().slice(0, 10);
      if (bus) {
        const crew = await fleet.crew.crewFor(org.id, [bus.id]);
        if (!crew.some((c) => c.staff_id === profile.id)) {
          await fleet.crew.replaceForVehicle(org.id, bus.id, [
            ...crew
              .filter((c) => c.role !== "PRIMARY" || c.kind !== "DRIVER")
              .map((c) => ({
                staff_id: c.staff_id,
                role: c.role,
                valid_from: c.valid_from,
                valid_to: c.valid_to,
              })),
            {
              staff_id: profile.id,
              role: "PRIMARY",
              valid_from: today,
              valid_to: null,
            },
          ]);
          log("made the demo driver the primary crew of DL01PA0001");
        }
      }
      const transport = createTransportRepos(trx);
      const main = (await fleet.sites.listOptions(org.id, null)).find(
        (s) => s.code === "MAIN",
      );
      const route = main
        ? await transport.routes.findByCode(org.id, main.id, "M1")
        : undefined;
      if (route) {
        const open = (
          await transport.trips.find(org.id, {
            route_id: route.id,
            driver_staff_id: null,
          })
        ).filter((t) => t.trip_date >= today && t.status === "SCHEDULED");
        for (const trip of open) {
          await transport.trips.update(org.id, trip.id, {
            driver_staff_id: profile.id,
            vehicle_id: trip.vehicle_id ?? bus?.id ?? null,
          });
        }
        if (open.length > 0) {
          log(`made the demo driver the driver of ${open.length} M1 trips`);
        }
      }
    });
  }
} finally {
  await db.destroy();
}
