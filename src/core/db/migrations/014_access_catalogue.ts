import type { Knex } from "knex";

// Frozen snapshot of core/authorization/permission.ts at the time of writing
// (migrations never import app code). A later permission or default change is
// a new migration; test/core/authorization/catalogue.test.ts checks the DB
// still matches the code catalogue.
const PERMISSIONS: [code: string, module: string, featureKey: string | null][] =
  [
    ["user.view", "access", null],
    ["user.manage", "access", null],
    ["role.view", "access", null],
    ["role.manage", "access", null],
    ["site.view", "sites", null],
    ["site.manage", "sites", null],
    ["org_settings.manage", "sites", null],
    ["vehicle.view", "fleet", null],
    ["vehicle.manage", "fleet", null],
    ["device.view", "fleet", null],
    ["device.assign", "fleet", null],
    ["staff.view", "fleet", null],
    ["staff.manage", "fleet", null],
    ["stop.view", "transport", null],
    ["stop.manage", "transport", null],
    ["route.view", "transport", null],
    ["route.manage", "transport", null],
    ["trip.view", "transport", null],
    ["trip.view.own", "transport", null],
    ["trip.operate", "transport", null],
    ["passenger.view", "passengers", null],
    ["passenger.manage", "passengers", null],
    ["passenger.import", "passengers", null],
    ["attendance.mark", "passengers", "ATTENDANCE"],
    ["tracking.live", "tracking", "LIVE_TRACKING"],
    ["tracking.live.own", "tracking", "LIVE_TRACKING"],
    ["tracking.history", "tracking", "LIVE_TRACKING"],
    ["alert.view", "alerts", "ALERTS"],
    ["alert.acknowledge", "alerts", "ALERTS"],
    ["alert.raise_sos", "alerts", "ALERTS"],
    ["alert_rule.manage", "alerts", "ALERTS"],
    ["notification_settings.manage", "notifications", null],
    ["report.view", "reports", null],
    ["report.export", "reports", null],
    ["audit.view", "system", null],
  ];

const ALL = PERMISSIONS.map(([code]) => code);

const SYSTEM_ROLES: [key: string, name: string, permissions: string[]][] = [
  ["org_admin", "Org Admin", ALL],
  [
    "site_admin",
    "Site Admin",
    ALL.filter((c) => c !== "role.manage" && c !== "org_settings.manage"),
  ],
  [
    "transport_manager",
    "Transport Manager",
    [
      "site.view",
      "vehicle.view",
      "vehicle.manage",
      "device.view",
      "device.assign",
      "staff.view",
      "staff.manage",
      "stop.view",
      "stop.manage",
      "route.view",
      "route.manage",
      "trip.view",
      "trip.operate",
      "passenger.view",
      "tracking.live",
      "tracking.history",
      "alert.view",
      "alert.acknowledge",
      "alert.raise_sos",
      "report.view",
      "report.export",
    ],
  ],
  [
    "driver",
    "Driver",
    [
      "staff.view",
      "trip.view.own",
      "trip.operate",
      "tracking.live.own",
      "attendance.mark",
      "alert.raise_sos",
      "passenger.view",
    ],
  ],
  [
    "attendant",
    "Attendant",
    [
      "staff.view",
      "trip.view.own",
      "attendance.mark",
      "passenger.view",
      "alert.raise_sos",
    ],
  ],
  ["parent", "Parent", ["trip.view.own", "tracking.live.own"]],
];

export async function up(knex: Knex): Promise<void> {
  await knex("permissions").insert(
    PERMISSIONS.map(([code, module, featureKey]) => ({
      code,
      module,
      feature_key: featureKey,
    })),
  );
  for (const [key, name, permissions] of SYSTEM_ROLES) {
    const [role] = await knex("roles")
      .insert({ system_key: key, name, organization_id: null })
      .returning("id");
    await knex("role_permissions").insert(
      permissions.map((code) => ({ role_id: role.id, permission_code: code })),
    );
  }
}

export async function down(knex: Knex): Promise<void> {
  // user_roles → roles is ON DELETE RESTRICT; a rollback drops the assignments too.
  await knex("user_roles")
    .whereIn("role_id", knex("roles").select("id").whereNotNull("system_key"))
    .del();
  await knex("roles").whereNotNull("system_key").del();
  await knex("permissions")
    .whereIn(
      "code",
      PERMISSIONS.map(([code]) => code),
    )
    .del();
}
