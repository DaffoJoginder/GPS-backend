# gps-backend

BusTrack backend API (Node.js, Express 5, TypeScript, Knex + Postgres).

The folder structure and conventions follow the StepCart `sc-backend` project.

## Setup

Requires Node.js 20 or later.

```bash
npm install
cp .env.example .env   # set DATABASE_URL at minimum
npm run migrate        # applies src/core/db/migrations; needs a reachable Postgres
npm run seed           # dev data from SEED_* vars: platform admin, demo org + Org Admin, plan catalogue, demo vehicles, route, stops and riders (idempotent)
```

The seed never hard-codes a password: set `SEED_PLATFORM_ADMIN_PASSWORD` and `SEED_ORG_ADMIN_PASSWORD` (8+ characters, a letter and a digit). Re-running it leaves existing accounts and passwords untouched.

## Run

```bash
npm run dev            # API in watch mode on http://localhost:4000 (+ WebSocket at ws://localhost:4000/ws)
npm run dev:worker     # telemetry worker (gateway streams → Postgres + live events)
npm run directory:sync # rebuild the gateway device directory in Valkey from Postgres
npm run build && npm start   # / npm run start:worker
```

The API and the worker need Postgres and Valkey (`REDIS_URL`, default `redis://localhost:6379`). For an end-to-end run, start GPS-ProtocolServer (`npm run dev` with `REDIS_PORT=6379 ALLOW_UNKNOWN_IMEI=false`) and its simulator (`npm run simulate`): the seed installs the simulator's demo IMEIs on the demo vehicles, and the worker writes their directory keys at start.

`.env` is loaded via `dotenv` (`import "dotenv/config"` in `server.ts` and `migrate.ts`). It's optional: without it, the required variables must come from the shell or container environment.

## Docker

```bash
docker build -t gps-backend:local .
docker run --rm -p 4000:4000 -e DATABASE_URL=postgres://... gps-backend:local
```

The image runs migrations and then `node dist/server.js` as the `node` user. Its healthcheck calls `/api/health`. The same image runs the telemetry worker with the command `node dist/worker.js` (one or more replicas; no port).

## Test and check

```bash
npm test             # Vitest + Supertest; needs Postgres at TEST_DATABASE_URL and Valkey at TEST_REDIS_URL (default redis://localhost:6379/15, flushed by the tests)
npm run typecheck
npm run lint
npm run format:check
npm run contract:update   # rewrite contract/api-contract.json after an API change
```

**API contract.** `contract/api-contract.json` lists every `/api` route
(`METHOD /api/path`, parameters as `:p`), every message key and every audit
action, read from the running app. `test/contract/api-contract.test.ts` fails
when the app and the file differ. After changing routes, message keys or
audit actions, run `npm run contract:update`, commit the file, and copy it to
GPS-Frontend in the same change (`npm run contract:sync` there), whose
`npm run check:contract` fails when a frontend call has no route here.

## Environment

| Variable                             | Default                  | Purpose                                                                                                                 |
| ------------------------------------ | ------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `PORT`                               | `4000`                   | Port the API listens on                                                                                                 |
| `DATABASE_URL`                       | —                        | Postgres connection string (required)                                                                                   |
| `LOG_LEVEL`                          | `info`                   | pino log level: fatal/error/warn/info/debug/trace/silent                                                                |
| `CORS_ORIGINS`                       | —                        | Comma-separated browser origins allowed cross-origin, with credentials; unset allows none                               |
| `TRUST_PROXY`                        | `0`                      | Proxy hop count for Express `trust proxy`, so per-IP throttles see the client IP                                        |
| `APP_BASE_URL`                       | `http://localhost:3000`  | Frontend origin used in reset and invite links                                                                          |
| `JWT_ACCESS_SECRET`                  | —                        | HS256 secret for access tokens (required, ≥ 32 characters)                                                              |
| `JWT_ISSUER`                         | `gps-backend`            | `iss` claim of access tokens                                                                                            |
| `ACCESS_TOKEN_TTL_SECONDS`           | `900`                    | Access token lifetime                                                                                                   |
| `REFRESH_TOKEN_TTL_SECONDS`          | `604800`                 | Staff/platform refresh token lifetime (7 days); must exceed the access TTL                                              |
| `PARENT_REFRESH_TOKEN_TTL_SECONDS`   | `2592000`                | Parent (OTP) refresh token lifetime (30 days)                                                                           |
| `REFRESH_REUSE_GRACE_SECONDS`        | `10`                     | A just-rotated refresh token is refused without revoking its family for this long (racing tabs)                         |
| `COOKIE_SECURE`                      | `true`                   | `Secure` flag on the refresh cookie; `false` only for plain-http local dev                                              |
| `OTP_TTL_SECONDS`                    | `300`                    | Parent OTP lifetime                                                                                                     |
| `OTP_MAX_ATTEMPTS`                   | `3`                      | Wrong guesses allowed per OTP                                                                                           |
| `RESET_TOKEN_TTL_SECONDS`            | `3600`                   | Password-reset link lifetime                                                                                            |
| `INVITE_TTL_SECONDS`                 | `604800`                 | Invite link lifetime                                                                                                    |
| `SMS_PROVIDER` / `MAIL_PROVIDER`     | `log`                    | Outbound SMS/mail; only `log` exists (sends nothing, logs the text at debug only)                                       |
| `GATEWAY_ADMIN_URL`                  | —                        | GPS gateway admin HTTP base URL, called only by the platform proxy; unset = "not configured"                            |
| `GATEWAY_ADMIN_TOKEN`                | —                        | Bearer token sent to the gateway admin HTTP; must equal the gateway's `ADMIN_TOKEN` (without it only `/health` answers) |
| `GEOCODER_PROVIDER`                  | `nominatim`              | Site address search: `nominatim` or `off` (search answers 503 `site.geocoderUnavailable`)                               |
| `GEOCODER_URL`                       | OSM public Nominatim     | Nominatim base URL; self-host it for real volume (the public server allows 1 request/second)                            |
| `GEOCODER_USER_AGENT`                | `BusTrack/0.1 (...)`     | User-Agent sent to Nominatim (its usage policy): an app name, never personal data                                       |
| `TRIP_SCHEDULER_ENABLED`             | `true`                   | Run the in-process trip job (generation, missed/auto-end) in this process                                               |
| `TRIP_SCHEDULER_INTERVAL_SECONDS`    | `300`                    | How often the trip job ticks (minimum 30)                                                                               |
| `REDIS_URL`                          | `redis://localhost:6379` | Valkey: gateway streams, device directory, realtime pub/sub                                                             |
| `REDIS_KEY_PREFIX`                   | `bustrack:`              | Key/channel prefix; must equal the gateway's `REDIS_KEY_PREFIX`                                                         |
| `LIVE_OFFLINE_SECONDS`               | `300`                    | A device silent this long shows OFFLINE (API reads and the worker's sweep)                                              |
| `TELEMETRY_STREAM_*`                 | `gps.*.v1`               | Stream names (`_POSITIONS`, `_STATUS`, `_ALARMS`, `_LBS`), as the gateway writes them                                   |
| `TELEMETRY_GROUP` / `_CONSUMER`      | `telemetry` / host-pid   | Consumer group shared by all worker replicas / this replica's name                                                      |
| `TELEMETRY_BATCH_SIZE`               | `200`                    | Messages per read                                                                                                       |
| `TELEMETRY_RECLAIM_IDLE_MS`          | `60000`                  | A message pending this long is claimed again (crashed replica, failed write)                                            |
| `TELEMETRY_MAX_DELIVERIES`           | `5`                      | Deliveries before a message moves to `<stream>.dead`                                                                    |
| `TELEMETRY_MAX_FUTURE_SKEW_SECONDS`  | `300`                    | Device time further ahead of the gateway clock is replaced by gateway time (flagged)                                    |
| `TELEMETRY_MAX_PAST_AGE_DAYS`        | `90`                     | Older fixes are dropped                                                                                                 |
| `TELEMETRY_LIVE_MAX_AGE_SECONDS`     | `120`                    | Older (backlog) fixes update live state but aren't pushed to sockets                                                    |
| `TELEMETRY_LBS_GPS_FRESH_SECONDS`    | `300`                    | An LBS estimate never replaces a GPS fix younger than this                                                              |
| `TELEMETRY_PUBLISH_THROTTLE_MS`      | `2000`                   | Minimum gap between position pushes per vehicle (state changes always go out)                                           |
| `DIRECTORY_SYNC_ON_START`            | `true`                   | The worker rebuilds the Valkey device directory from Postgres when it starts                                            |
| `ALERT_SWEEP_INTERVAL_SECONDS`       | `30`                     | Worker: offline-alert sweep + unprocessed-alarm catch-up (one instance at a time; minimum 10)                           |
| `ALERT_OFFLINE_MAX_AGE_HOURS`        | `24`                     | A tracker silent longer than this raises no offline alert (long-dead devices)                                           |
| `PUSH_PROVIDER`                      | `auto`                   | `auto`: web → Web Push (if VAPID set), android/ios → FCM (if account set), else log; `log`: log everything              |
| `VAPID_PUBLIC_KEY`                   | —                        | Web Push public key (URL-safe base64), served by `GET /api/notifications/push-config`; set all three VAPID vars or none |
| `VAPID_PRIVATE_KEY`                  | —                        | Web Push private key (secret, never logged)                                                                             |
| `VAPID_SUBJECT`                      | —                        | `mailto:` or `https:` contact for the push services                                                                     |
| `FCM_SERVICE_ACCOUNT_JSON`           | —                        | FCM service-account JSON inline (secret); or `FCM_SERVICE_ACCOUNT_FILE` = path to it (one of the two)                   |
| `FCM_PROJECT_ID`                     | account's `project_id`   | Firebase project for `https://fcm.googleapis.com/v1/projects/{id}/messages:send`                                        |
| `NOTIFICATION_DELIVERY_ENABLED`      | `true`                   | Run the outbox delivery loop (SMS/email/push) in this worker                                                            |
| `NOTIFICATION_DELIVERY_INTERVAL_MS`  | `2000`                   | Outbox poll interval (minimum 200)                                                                                      |
| `NOTIFICATION_DELIVERY_BATCH`        | `50`                     | Deliveries claimed per poll                                                                                             |
| `NOTIFICATION_DELIVERY_MAX_ATTEMPTS` | `5`                      | Attempts (30 s, 60 s, 120 s … ≤ 1 h backoff) before a delivery is FAILED                                                |
| `SMS_WEBHOOK_SECRET`                 | —                        | HMAC secret of `POST /api/webhooks/sms`; unset = the webhook answers 503 (fails closed)                                 |
| `STORAGE_PROVIDER`                   | `local`                  | core/storage provider for uploads and report exports; only `local` exists (S3 deferred)                                 |
| `STORAGE_LOCAL_DIR`                  | `storage`                | Root directory of the local provider (relative to the working dir; `/storage/` is git-ignored)                          |
| `FILE_UPLOAD_MAX_BYTES`              | `5242880`                | Largest `POST /api/files` body; refused with 413 while streaming                                                        |
| `REPORT_EXPORT_ENABLED`              | `true`                   | Run the report export loop in this worker                                                                               |
| `REPORT_EXPORT_INTERVAL_MS`          | `2000`                   | Export queue poll interval (minimum 200)                                                                                |
| `REPORT_EXPORT_MAX_ROWS`             | `100000`                 | A larger export fails with `report.exportTooManyRows`                                                                   |
| `REPORT_EXPORT_RETENTION_DAYS`       | `7`                      | Days an export can be downloaded; then the file is deleted and the job EXPIRED                                          |
| `MAINTENANCE_ENABLED`                | `true`                   | Run the retention jobs in this worker (each behind an advisory lock: one instance at a time)                            |
| `MAINTENANCE_INTERVAL_SECONDS`       | `3600`                   | How often the retention jobs run (minimum 60)                                                                           |
| `NOTIFICATION_RETENTION_DAYS`        | `90`                     | Inbox rows and finished outbox rows older than this are deleted                                                         |
| `DOMAIN_EVENTS_RETENTION_DAYS`       | `7`                      | Domain events whose every delivery is DONE are deleted after this (DEAD ones are kept)                                  |
| `POSITIONS_RETENTION_MONTHS`         | `12`                     | Monthly `positions_YYYYMM` partitions older than this are dropped (never current/next/DEFAULT); `0` = never             |
| `DOMAIN_EVENTS_ENABLED`              | `true`                   | Run the domain-event dispatcher in this worker                                                                          |
| `DOMAIN_EVENTS_INTERVAL_MS`          | `1000`                   | Dispatcher poll interval (minimum 200)                                                                                  |
| `DOMAIN_EVENTS_BATCH`                | `100`                    | Events fanned out and deliveries claimed per poll                                                                       |
| `DOMAIN_EVENTS_MAX_ATTEMPTS`         | `8`                      | Attempts (5 s, 10 s, 20 s … ≤ 15 min backoff) before a delivery is DEAD                                                 |
| `METRICS_ENABLED`                    | `true`                   | Serve Prometheus `GET /metrics` on the API port (outside `/api`, so the frontend proxy never exposes it)                |
| `METRICS_TOKEN`                      | —                        | Bearer token both metrics endpoints require; unset = open, so keep them on a private network                            |
| `WORKER_METRICS_PORT`                | `9464`                   | Port of the worker's `GET /metrics`; `0` = off                                                                          |
| `WORKER_METRICS_HOST`                | `0.0.0.0`                | Interface the worker metrics server binds to (`127.0.0.1` keeps it local)                                               |
| `SEED_*`                             | —                        | Read only by `npm run seed`; see `.env.example`                                                                         |

## Layout

```
src/
  server.ts              API entry point: config, DB, Valkey device directory, HTTP + realtime /ws, trip scheduler
  worker.ts              worker entry point (gateway streams, alert engine + sweep, notification delivery, report exports, domain-event dispatcher, retention jobs, metrics port)
  worker-metrics.ts      the worker's Prometheus gauges (stream lag, dead letters, event/outbox/export backlogs, last runs)
  directory-sync.ts      npm run directory:sync
  app.ts                 Express app: logger, helmet, CORS, JSON, cookies, /api, 404, errors
  api.router.ts          mounts every module's router under /api (the one place routes are composed)
  config.ts              loadConfig() validates env once; getConfig()/setConfig() for tests
  i18n/message-keys.ts   every message key the API can send
  core/                  cross-cutting infrastructure, no business logic
    db/                  Knex instance (getDb/setDb/createDb), migrate.ts, migrations/, table-names.ts
    http/                HttpError, sendSuccess, errorHandler, notFoundHandler, list query/result
    logger/              pino logger + pino-http request logger (headers never logged)
    repository/          BaseRepository<T>, TenantRepository<T> (every method takes orgId), transaction runner
    validation/          validateBody(zodSchema, messageKey) middleware
    authorization/       permission catalogue, Actor on req.actor, requireAuth/requirePermission, site-scope helpers
    crypto/              password hashing (scrypt), sha256, random tokens
    rate-limit/          Postgres-backed counters: lockout, OTP limits, per-IP throttles (never fail open)
    sms/, mail/, push/   provider interfaces + `log` providers
    redis/               ioredis connections, key names (one place), StreamGroup (consumer groups, reclaim, dead letter)
    realtime/            WebSocket gateway at /ws (auth frame, rooms, RoomAuthorizer port), Valkey pub/sub fan-out
    audit/               AuditLog port + append-only Postgres writer, request context (IP, user agent) for entries
    storage/             FileStorage port (write via temp file + rename, open, delete) + local disk provider
    events/              domain events: typed catalogue, EventPublisher port (outbox in the caller's transaction), subscriber registry, dispatcher
    metrics/             Prometheus text-format registry (counter/gauge/histogram), HTTP request metrics, /metrics handler and server
  modules/
    health/              GET /api/health (liveness)
    auth/                /api/auth: login, platform login, OTP, refresh, logout, reset, invite accept, me, sessions
    access/              /api/permissions, /api/roles, /api/users; resolves the Actor for every request
    platform/            /api/platform: organisations, subscriptions, plans, devices, platform users, dashboard, gateway proxy
    site/                /api/sites (sites, holidays, site options, geocoding) and /api/organization (profile, default settings)
    fleet/               /api/vehicles (incl. device install, crew), /api/devices, /api/staff
    transport/           /api/stops, /api/routes (ordered stops), /api/trips (generate, lifecycle) + the trip scheduler
    passenger/           /api/passengers (guardians, transport, CSV import), /api/guardian/passengers, trip roster + attendance
    tracking/            /api/tracking (live, history, distance, trip track), realtime room rules, telemetry worker (telemetry/)
    alert/               /api/alerts (list, acknowledge, resolve, field SOS), /api/alert-rules; the alert engine (worker)
    notification/        /api/notifications (inbox, preferences, push tokens), /api/notification-templates, /api/webhooks/sms; fan-out + outbox delivery
    field/               /api/field/trips (the driver/attendant app: today's crewed trips, one trip with stops, roster and actions)
    parent/              /api/parent/children (the parent portal: own children, current trip, live position during it, history)
    dashboard/           /api/dashboard (today's KPIs for the caller's sites)
    report/              /api/reports (catalogue, preview, async CSV export + single-use download links); the export worker
    billing/             /api/billing (plan, usage vs limits, invoices, banner; checkout answers 501)
    system/              /api/audit-logs, /api/platform/audit-logs, /api/files; retention scheduler
    <feature>/           one folder per domain (see "Module shape")
test/                    mirrors src/ (test/core/..., test/modules/...)
```

### Module shape

Each feature is a self-contained folder under `src/modules/`. Larger domains nest sub-modules (for example `auth/login`, `auth/user`):

```
modules/<feature>/
  <feature>.model.ts          row and domain types
  <feature>.repository.ts     extends BaseRepository<Row>; a table goes in through Tables.X
  <feature>.service.ts        business rules; calls repositories, never Knex
  <feature>.validation.ts     zod schemas for request bodies
  controller/<feature>.controller.ts + index.ts
  route/<feature>.route.ts + index.ts      Router wiring: path → middleware → controller
  index.ts                    the module's public API (routers, services and types other modules may use)
```

## Architecture rules

- **Response envelope.** Every success response is `{ "success": true, "data": ... }`, with an optional sibling `meta` for pagination, written only by `sendSuccess(res, status, data, meta?)`. Every error is `{ "success": false, "error": { "messageKey": "...", ...extra } }`, written only by the global `errorHandler`. Controllers never call `res.json` directly. `204` responses have no body.
- **Errors are thrown.** A controller or service signals failure with `throw new HttpError(status, MessageKey.X, extra?)`. Express 5 forwards errors from async handlers automatically. Any other error becomes a logged `500 http.internalError`; the client never sees a stack trace or raw message. Unknown routes return `404 http.notFound`.
- **Message keys, not text.** The API never sends display text. It sends `<feature>.<name>` keys from `src/i18n/message-keys.ts`, and gps-frontend translates them. A new key goes into `message-keys.ts` and the frontend's `en.json` in the same change.
- **Data access only through repositories.** Knex query builders appear only in `core/repository/` and in repository classes. Services and controllers never build queries.
- **Table names come from one constant.** Repositories reference tables through `Tables.X` (`core/db/table-names.ts`). Migrations, which are frozen history, spell the name as a literal.
- **Migrations live in one place.** They go in `core/db/migrations/` as `NNN_<what>.ts`, numbered across all modules. Each migration's `up` has a matching `down`.
- **Module boundaries.** A module imports another module only through its `index.ts`, never its internal files. `core/` never imports from `modules/`. Where core needs something from a module (for example a token verifier), it declares a small interface and the module implements it (`AuditLog`, `RoomAuthorizer`, `EntitlementsProvider`); a port only modules use lives in the module that owns it (`DeviceDirectory` in platform, `DeviceAlarmSink`/`LbsLocator` in tracking, `Geocoder` in site). The access module builds on auth's repositories by design: auth's `index.ts` exports them, `DirectoryRepository` extends `UsersRepository` and `AccessRepos` embeds `AuthRepos`.
- **Validation at the edge.** Request bodies are parsed by `validateBody(schema, MessageKey.X)` in the route, so a controller only ever sees typed, validated input. List endpoints use `parseListQuery` and `toListResult`.
- **Lazy singletons.** Config, DB and logger use `getX()`/`setX()`/`resetX()`, so tests inject their own instances and importing `app.ts` has no side effects. `createApp({ db })` takes its dependencies explicitly.
- **Secrets stay out of logs.** Request logs keep only the method, URL, remote address and status. Authorization, cookie and set-cookie headers are redacted.

## Auth and access

- **Tokens.** `POST /api/auth/login` (tenant: `orgSlug` + email/phone + password), `/api/auth/platform/login` and `/api/auth/otp/verify` return a 15-minute access JWT (`aud` = `tenant` or `platform`) in the body and set an opaque refresh token in an httpOnly, SameSite=Lax cookie on path `/api/auth`. `POST /api/auth/refresh` rotates it; presenting a rotated token again (after `REFRESH_REUSE_GRACE_SECONDS`) revokes the whole session family.
- **Tenancy.** Emails and phones are unique per organisation, so every tenant flow names the organisation by slug and looks accounts up inside it. Responses never reveal whether an account exists.
- **Guards.** Routes use `guards.requirePermission("user.manage")` (or `requireAuth()`); `api.router.ts` builds the guards from the auth module's token verifier and the access module's actor resolver. The resolver reads the session, user, organisation and live role assignments on every request — there is no permission cache yet, so revocation, deactivation and expiry take effect immediately.
- **Scope.** Each permission is held at ORG scope or at a set of sites (`req.actor.grants`); services check sites with `assertSiteAccess(actor, permission, siteId)` / `siteFilter(actor, permission)` from `core/authorization`.
- **Limits.** Login lockout (5 failures/15 min per org + identifier), OTP send (1/min, 3/15 min per phone) and attempt (3 per code, counted atomically) limits, and per-IP throttles live in Postgres (`rate_limits`), so they can't fail open.

## Platform admin

- **Routes.** Everything under `/api/platform` needs a platform-audience token and a `platform.*` permission (`requirePermission`, or `requireAnyPermission` where several roles read the same list), so a tenant token gets `403 auth.wrongAudience`. Platform staff roles (`SA`, `PS`, `FINANCE`, `OPS`) map to permissions in `PLATFORM_ROLE_PERMISSIONS`.
- **Entitlements.** An organisation's enabled modules (`organizations.enabled_modules`, defaulting to its industry's set) and its current plan's feature keys filter the actor's permissions on every request (`core/authorization/entitlements.ts`); the platform module provides them to the access module through `EntitlementsProvider`, wired in `api.router.ts`. An organisation without a subscription is not gated by plan. The plan's user limit caps tenant invites and reactivations (parents excluded). `/api/auth/me` reports `organization.enabledModules`.
- **Devices and the gateway.** Allocation and return to stock are single conditional UPDATEs, so a device can't be allocated twice. Each change calls the `DeviceDirectory` port (`modules/platform/device/device-directory.ts`) inside the same transaction: `markKnown` on allocation, `forget` on return to stock. The gateway accepts a tracker only when `bustrack:known:imei:{imei}` exists (with `ALLOW_UNKNOWN_IMEI=false`); the API process uses `ValkeyDeviceDirectory` (see Tracking), and `LogDeviceDirectory` remains the default for `createApp` in tests and scripts.
- **Gateway monitor.** `GET /api/platform/gateway/{health,metrics,sessions,events}` proxies the gateway's admin HTTP server from `GATEWAY_ADMIN_URL`, sending `GATEWAY_ADMIN_TOKEN` as a bearer token (5 s timeout; `503 platform.gatewayNotConfigured` when unset, `502 platform.gatewayUnavailable` when it doesn't answer). The browser never calls the gateway, so its admin port can stay private.

## Sites and fleet

- **Sites.** `/api/sites` lists, creates (org-wide `site.manage` only, within the plan's site limit), edits and soft-deletes sites (refused with `409 site.inUse` while vehicles, active staff or role assignments still use the site); a deleted site frees its code and disappears everywhere. Holidays live under `/api/sites/:id/holidays`. `GET /api/sites/options?permission=<code>` lists the sites where the caller holds that permission (role and site pickers). Settings (overspeed limit, notification channels, driver-phone visibility) are organisation defaults (`/api/organization`, `org_settings.manage`) that a site overrides field by field; a site's detail returns both its overrides and the effective values.
- **Geocoding.** `GET /api/sites/geocode?q=` goes through the `Geocoder` port (`modules/site/geocoding`): Nominatim by default (requests spaced ≥ 1.1 s per process, 24 h in-memory cache, app User-Agent), throttled per user (30/min, Postgres-backed); tests inject a fake through `createApp({ geocoder })`.
- **Fleet.** Vehicles are soft-deleted, unique by normalised registration, and capped by the plan's vehicle limit (the organisation row is locked while a create checks it, as for sites). A vehicle or staff profile without a site is reachable only with the permission org-wide.
- **Device install.** `POST/DELETE /api/vehicles/:id/device` installs one of the organisation's ALLOCATED trackers (locks the vehicle row, flips the device with a conditional UPDATE; partial unique indexes on `vehicle_devices` allow one open install per vehicle and per device) and calls `DeviceDirectory.mapVehicle` / `unmapVehicle` (`bustrack:imei:vehicle:{imei}`) in the same transaction. Uninstalling keeps the device allocated and known to the gateway.
- **Staff.** Drivers and attendants are `staff_profiles`, optionally linked to the tenant account they sign in with. Holding `staff.view` without `staff.manage` shows only your own profile. `PUT /api/vehicles/:id/staff` replaces a vehicle's crew; an expired licence is saved with a `fleet.licenceExpired` warning.

## Transport and passengers

- **Stops and routes.** Stops belong to a site (radius 10–2000 m). A route (site, upper-case code unique per site, shift, direction, weekdays, optional default vehicle at its site or site-less) has an ordered stop list replaced atomically by `PUT /api/routes/:id/stops` under a row lock (≥ 2 stops, strictly increasing `HH:MM`, same site; errors name the entry's `index`). A stop that riders use can't be dropped from its route, a stop on a route can't be deleted, and a route that ran or has riders can only be deactivated. A vehicle can't be the default of two active routes whose windows overlap on a shared weekday.
- **Trips.** `POST /api/trips/generate` (route.manage, ≤ 31 days) creates a trip per active route, weekday and date, skipping site holidays that suspend transport; planned times are the route's wall-clock times in the site's time zone. The default vehicle and its crew on that date are copied (a vehicle that isn't ACTIVE leaves the trip without one and a `transport.vehicleUnavailable` note). UNIQUE (route_id, trip_date) + `ON CONFLICT DO NOTHING` make it idempotent. Start/end are conditional UPDATEs; cancel and reassign need `trip.operate` and `trip.view` at the trip's site (crew may only start/end their own trips). `trip.view.own` lists the trips whose driver/attendant staff profile is linked to the caller.
- **Trip scheduler.** `TripScheduler` (modules/transport) runs in every API process (server.ts, `TRIP_SCHEDULER_*`), never in `createApp`. Each tick is one transaction that first takes `pg_try_advisory_xact_lock`; an instance that doesn't get it skips the tick. It marks SCHEDULED trips 60 min past their start MISSED, completes IN_PROGRESS trips 2 h past their planned end, and generates today's and tomorrow's trips for every active site in its own time zone. Every step is idempotent, so even overlapping runs can't double up.
- **Passengers.** Riders belong to a site; `external_id` is unique per site (any case). Industry fields live in `passengers.profile` (jsonb, keys `grade` and `section` only). The plan's passenger limit (riders not LEFT) is checked under an organisation row lock. Delete marks LEFT and ends transport.
- **Guardians.** Linked by phone through the access module (`createParentAccounts`): the organisation's existing account with that phone, or a new ACTIVE `rider` user with no password (OTP sign-in). Every guardian holds the Parent system role (`trip.view.own`, `tracking.live.own` only). One primary per rider; a rider with transport keeps a guardian who receives alerts. Parents read their own children at `GET /api/guardian/passengers`; `/api/passengers` needs `passenger.view`.
- **Transport assignment.** Pick-up and/or drop legs (route + a stop on it, at the rider's site), with history (a new assignment ends the previous one the day before it starts).
- **CSV import.** `POST /api/passengers/import?siteId=&fileName=` with a raw `text/csv` body, read with a 1 MiB cap (`core/http` `readTextBody`; 413 `passenger.importTooLarge`), ≤ 5000 rows. Each row is an upsert by `external_id` in its own transaction (guardian by phone, legs by route code + stop name), so re-importing a file creates nothing new. Per-row errors (row, external id, column, message key) are kept on the `import_jobs` record.
- **Roster and attendance.** `GET /api/trips/:id/roster` groups the riders on the route that day by stop with their state. `POST /api/trips/:id/attendance` (one mark) and `/attendance/batch` (up to 2000 marks; JSON bodies up to 1 MB on this path only) are idempotent per (trip, passenger, event): a repeat is `duplicate`. Batches run in chunks of 250, each holding the trip row lock. Marks need a running (or just-ended) trip, a time inside it, and a rider of the trip's site; crew or staff with the permission at the site may mark.

## Tracking

- **Telemetry worker** (`src/worker.ts`, `modules/tracking/telemetry`). Reads `gps.position.v1`, `gps.status.v1`, `gps.alarm.v1` and `gps.lbs.v1` through one consumer group per stream shared by all replicas. A message is acknowledged only after its effect is in Postgres; failures stay pending and are reclaimed after `TELEMETRY_RECLAIM_IDLE_MS` (also from a dead replica); after `TELEMETRY_MAX_DELIVERIES` (or at once when malformed) it moves to `<stream>.dead` with the reason. Every write is idempotent: positions are keyed by (device, time), alarms by (device, time, code), and live state only moves forward.
- **Per fix.** IMEI → device/vehicle/organisation comes from an in-process cache (1 min, evicted by the device directory's `bustrack:directory` announcements). A batch's fixes are grouped per vehicle and applied in time order in one transaction holding the vehicle's advisory lock (so replicas can't interleave): read live state + running trip (one query), noise filter (invalid fix, (0,0), < 3 satellites, > 150 km/h jump), distance per **org-local** day, stop arrival/departure on the running trip (`trip_stop_events`), one upsert of live state + distance. Then one batched position insert, one `device_status` upsert, the XACK, and the realtime publish — about five round trips per vehicle per batch instead of ~10 serial queries per fix.
- **Guards.** A device time more than `TELEMETRY_MAX_FUTURE_SKEW_SECONDS` ahead of the gateway's server time is replaced by the server time (`positions.time_corrected`, raw `device_time` kept). `isHistorical` fixes are stored but never touch live state; backlog older than `TELEMETRY_LIVE_MAX_AGE_SECONDS` updates live state without a push; OFFLINE is never stored — it's derived from `device_status` (`online`, `last_seen_at`) when read, and an offline sweep (one replica, advisory lock) pushes it. An LBS estimate never replaces a GPS fix younger than `TELEMETRY_LBS_GPS_FRESH_SECONDS`; GPS always replaces LBS.
- **Status, alarms, LBS.** `gps.status.v1` sets online/offline, battery, external power, fuel cut, SIM ids (an older event never overwrites a newer one). `gps.alarm.v1` rows go to `device_alarms` once; the `DeviceAlarmSink` port (Phase 8 alerts) is called for new rows only. LBS scans go through the `LbsLocator` port; no geolocation provider is wired yet, so scans only mark the device as heard from.
- **Positions partitions.** `positions` is range-partitioned by month with a DEFAULT partition. The worker creates the current and next two months at start and every 6 h. Retention is automatic: the maintenance job `positions-partitions` drops `positions_YYYYMM` partitions whose month is more than `POSITIONS_RETENTION_MONTHS` (default 12) before the current UTC month — never the current or future months, never `positions_default` — under the same advisory lock as partition creation. If a month's rows ever land in `positions_default` (worker down for months), create that partition by detaching the default, moving its rows, and re-attaching.
- **Device directory.** `ValkeyDeviceDirectory` writes `bustrack:known:imei:{imei}` (allocated devices) and `bustrack:imei:vehicle:{imei}` (installed ones) inside the device transactions; `npm run directory:sync` (and the worker at start) rebuilds both from Postgres and deletes stale keys. `bustrack:device:last_seen:*` belongs to the gateway; the backend never writes it.
- **API.** `GET /api/tracking/live?siteId=` (`tracking.live` by site scope, or `tracking.live.own`: running trips the user crews or a child of theirs rides, vehicles assigned to them today), `GET /api/tracking/vehicles/:id/live`, `/history?from&to` (`tracking.history`, ≤ 7 days, one point per 5 s then Douglas-Peucker), `/distance?from&to` (org-local days, ≤ 31), `GET /api/tracking/trips/:id/track` (`tracking.history` at the trip's site or trip view access).
- **Realtime.** `ws://<api>/ws`: send `{type:"auth", token}` first (access token; closed with 4401 when it expires), then `{type:"subscribe", room}` for `org:<id>`, `site:<id>`, `vehicle:<id>` or `route:<id>`. Every join is checked against the actor's organisation and scope (`modules/tracking/tracking-access.ts`); parents only get their child's route/vehicle while its trip is in progress, and rooms are re-checked every minute (`unsubscribed` + `realtime.roomRevoked`). Events (`vehicle.position`, `vehicle.status`, `trip.progress`) come from the worker over Valkey pub/sub (`bustrack:live:<orgId>`), so any number of API instances work; each reaches a socket once and never another organisation's.

## Alerts and notifications

- **Engine** (`modules/alert`, in the worker). Pure decisions in `engine.ts` (unit-tested), persistence around them. The tracking worker calls it as its `TelemetryObserver` (live fixes → sustained OVERSPEED over the rule's or the site's limit; `gps.status.v1` → LOW_BATTERY with hysteresis, POWER_CUT, both auto-resolved) and `DeviceAlarmSink` (tracker alarm codes per protocol → SOS, POWER_CUT, TAMPER, GEOFENCE_*), before the batch is acknowledged. Overspeed state lives in `vehicle_alert_state` (monotonic `last_fix_at`, compare-and-set), so batches, restarts and replicas share it; a replayed fix changes nothing. A sweep (`pg_try_advisory_xact_lock`, one instance at a time) raises DEVICE_OFFLINE from one indexed query over `device_status.last_seen_at`, resolves recovered trackers and replays stored alarms whose processing never finished (`device_alarms.processed_at`).
- **Idempotency.** Every raise carries a dedupe key unique per organisation (`alarm:<device alarm id>`, `sos:<user>:<client request id>`, `overspeed:<vehicle>:<episode start>`, `offline:<vehicle>:<last seen>`, `status:<type>:<vehicle>:<time>`), so a redelivered event returns the existing alert and sends nothing. Non-SOS raises for one (vehicle, type) are serialised by an advisory lock: an unresolved alert is bumped (`occurrences`), a resolved one suppresses repeats within the rule's cooldown; a partial unique index keeps one open alert per (vehicle, type). Every SOS is its own alert.
- **API.** `GET /api/alerts` (`alert.view`, site scope; filters `status,type,severity,siteId,vehicleId,from,to`), `GET /api/alerts/:id`, `POST /api/alerts/:id/acknowledge|resolve` (`alert.acknowledge` at the alert's site; conditional updates, 409 when already done), `POST /api/alerts/sos` (`alert.raise_sos`: the trip or vehicle the caller crews, or any vehicle for staff with `alert.acknowledge` there; idempotent per `clientRequestId`). `/api/alert-rules` CRUD (`alert_rule.manage`; org rule needs it org-wide, a site rule at that site; values checked against the type's limits; site rule → org rule → built-in defaults).
- **Fan-out** (`modules/notification`, `Notifier`, inside the alert's transaction): staff holding `alert.view` at the alert's site (ORG grants, or SITE grants for that site; never another organisation), plus — when the rule says so and the type allows it — guardians (receiving alerts) of riders on the affected running trip only. Per recipient: requested channels ∩ site notification switches ∩ preferences (IN_APP locked for critical) ∩ reachability. Inbox rows hold an event code + params (the frontend renders the text); SMS/email/push go to the `notification_deliveries` outbox. Realtime: `alert.created` / `alert.updated` / `notification.created` to each recipient's own `user:<id>` room (a user may join only their own).
- **Delivery** (worker): claims due outbox rows with `FOR UPDATE SKIP LOCKED` and a lease, renders the (org-overridable) template server-side in the recipient's language, sends through `core/sms|mail|push`, records SENT + provider id, or retries with backoff until FAILED; unreachable recipients are SKIPPED. Logs hold ids and error classes only. `POST /api/webhooks/sms` takes the provider's receipts: HMAC-SHA256 over `<timestamp>.<raw body>` (`X-BusTrack-Timestamp`, `X-BusTrack-Signature`), constant-time compare, ±5 min, 503 when no secret is set; SENT → DELIVERED/FAILED only.
- **Inbox API** (any tenant user, own rows only): `GET /api/notifications[?unread=true]`, `GET /api/notifications/unread-count`, `POST /api/notifications/:id/read`, `POST /api/notifications/read-all`, `GET|PUT /api/notifications/preferences`, `POST|DELETE /api/notifications/push-tokens` (web: `{platform:"web", token:<subscription endpoint>, keys:{p256dh,auth}}`; native: `{platform:"android"|"ios", token:<FCM token>}`; platform case-insensitive, stored lowercase), `GET /api/notifications/push-config` (`{webPush:{enabled, vapidPublicKey}}`). Push payload: `{title, body, data:{url, notificationId?, alertId?}}` (FCM: `notification` + string `data`); `url` is `/alerts?id=<alertId>` / `/notifications` for staff, `/parent` for parents. A PUSH delivery is SENT only when a provider accepted it for at least one device; tokens reported gone (Web Push 404/410, FCM UNREGISTERED / token INVALID_ARGUMENT) are deleted. SMS templates may carry a 19-digit DLT template id (`dltTemplateId`), passed to the SMS provider. Templates: `GET /api/notification-templates`, `PUT|DELETE /api/notification-templates/:event/:channel/:language` (`notification_settings.manage` org-wide; unknown placeholders refused).

## Field app and parent portal

- **Field** (`modules/field`, `trip.view.own`). `GET /api/field/trips` lists the trips the caller crews today in the organisation's time zone (driver or attendant staff profile linked to the account), plus theirs still running from an earlier day; `GET /api/field/trips/:id` adds stops, the roster (with `attendance.mark`) and `actions` (start/end/markAttendance/sos). Anyone not on the crew — site staff included — gets `403 field.notCrew`. Start/end, attendance (`/attendance/batch`) and SOS use the shared endpoints, which allow drivers and attendants only their own trips.
- **Parent** (`modules/parent`, `trip.view.own`). `GET /api/parent/children[/:id]` (the caller's own children through `passenger_guardians`; anything else is `404 parent.childNotFound`), the current trip (running, else next within 7 days, else today's last) with stops reached/total, the child's stop and boarding marks, and the driver's phone only when the site's effective `showDriverPhone` is on. `GET /api/parent/children/:id/live` (`tracking.live.own`) answers only while that trip is IN_PROGRESS (`409 parent.tripNotInProgress` otherwise). `GET /api/parent/children/:id/history?days=` (1–30, ≤ 40 trips).
- **Seed.** `SEED_DRIVER_EMAIL` + `SEED_DRIVER_PASSWORD` (optional `SEED_DRIVER_PHONE`) add a demo driver linked to a staff profile crewing DL01PA0001 and route M1.

## Dashboard, reports, billing, system

- **Dashboard** (`GET /api/dashboard?siteId=`, `report.view` by site scope). Today in the organisation's time zone: fleet moving/idle/stopped/offline/no data (derived at read time with the same rule as the live map, `liveStateSql`), trips by status, attendance by event (only with `passenger.view`), unresolved alerts by severity + raised today, distance today, running trips and the newest open alerts. One aggregate query per tile, run in parallel.
- **Reports** (`modules/report`). `GET /api/reports` lists `TRIP_SUMMARY`, `ATTENDANCE` (needs `passenger.view` too), `DISTANCE`, `ALERTS`, `OVERSPEED`, `DEVICE_HEALTH`. `GET /api/reports/:code?from&to&siteId&routeId&vehicleId&type&status&page&pageSize` previews a page (`{code, columns, rows}` + `meta`). Ranges are org-local days, at most 31; every query is limited to the caller's sites. Exports: `POST /api/reports/:code/exports` (`report.export`, CSV only — PDF answers `report.formatUnsupported`; ≤ 3 unfinished per user) stores a QUEUED row with the parameters and the caller's site scope; the worker claims it (`FOR UPDATE SKIP LOCKED` + 10 min lease, 3 attempts), streams the rows a page at a time into core/storage (`exports/<org>/<job>.csv`, formula-looking text neutralised) and completes it. `GET /api/reports/exports[/:id]` shows the caller's own jobs. `POST /api/reports/exports/:id/download-link` (owner, still holding `report.export`) returns a single-use link valid 5 minutes (only its sha256 is stored; redeemed by a conditional UPDATE), which `GET /api/reports/exports/:id/file?token=` streams without a Bearer token. After `REPORT_EXPORT_RETENTION_DAYS` the file is deleted and the job EXPIRED (`410 report.exportExpired`).
- **Billing.** Tenant: `GET /api/billing` (`org_settings.manage`: plan, trial days left, usage vs plan limits, features), `GET /api/billing/invoices[/:id]`, `POST /api/billing/checkout` → `501 billing.paymentsUnavailable` (no payment provider), `GET /api/billing/banner` (every tenant user: SUBSCRIPTION_ENDED, TRIAL_ENDED, INVOICE_OVERDUE, OVER_LIMIT or TRIAL_ENDING within 7 days). Platform finance (`platform.billing.manage`): `GET /api/platform/invoices[/:id]`, `POST /api/platform/organizations/:id/invoices` (number from a sequence: `INV-<year>-000001`), `POST /api/platform/invoices/:id/mark-paid|void` (conditional, `409 billing.invoiceNotPayable`). Amounts are integer minor units.
- **Audit log.** `core/audit` defines the `AuditLog` port and an insert-only writer (`AuditRepository`) that each module's repository bundle carries, so an entry commits in the same transaction as the change; the request's IP and user agent come from an AsyncLocalStorage context (`auditRequestContext` in app.ts). Recorded: sign-in (password, OTP, platform, invite acceptance), failed sign-in against a real account, logout, user invite/update/invite resend/activate/deactivate/role changes, role create/update/delete, organisation status and subscription changes, device allocate/return/install/remove, alert acknowledge/resolve, invoices, file uploads, report export requests and downloads. Secret-looking keys are stripped from `data`. A trigger refuses UPDATE on `audit_logs`. Read: `GET /api/audit-logs` (`audit.view` org-wide; site-scoped holders 403) and `GET /api/platform/audit-logs` (`platform.org.manage` or `platform.user.manage`), filters `action,entityType,entityId,actorId,from,to[,organizationId]`.
- **Files.** `POST /api/files?purpose=ORG_LOGO|PASSENGER_PHOTO|STAFF_PHOTO&name=` with the raw body (the JSON parser skips this path). The token and the purpose's permission are checked before any byte is read; a declared length over `FILE_UPLOAD_MAX_BYTES` is refused at once, and the body streams through a guard that counts bytes (413 as soon as the limit is passed, the rest drained, never buffered) and sniffs the type from the magic bytes (PNG, JPEG, WebP only; 415 otherwise — the Content-Type header is ignored) into a temp file that is renamed into place only on success. No presigned flow, so no upload tokens. `GET /api/files/:id[/content]` (same organisation; photos need `passenger.view`/`staff.view`), served with the sniffed type and `nosniff`.
- **Retention** (worker, `MAINTENANCE_*`): stale `rate_limits` counters, inbox + finished outbox rows older than `NOTIFICATION_RETENTION_DAYS`, expired export files, delivered domain events older than `DOMAIN_EVENTS_RETENTION_DAYS`, and `positions` partitions older than `POSITIONS_RETENTION_MONTHS` (see Tracking). Each job runs in a transaction behind `pg_try_advisory_xact_lock`, so with several replicas one does it.

## Domain events

- **Publishing.** A module announces a change by calling the `EventPublisher` port (`core/events`) with the transaction that makes the change: `publish(trx, event)` inserts into `domain_events`, so the event commits or rolls back with it (a refused or rolled-back trip start emits nothing). Repository bundles carry it bound to their Knex as `repos.events`, like `repos.audit`. Events come from the typed, versioned catalogue (`core/events/catalogue.ts`): `trip.started`, `trip.ended` (`auto` when the scheduler completed it), `trip.cancelled`, `trip.missed` (API and scheduler paths, `modules/transport`), `trip.stop.arrived`, `trip.stop.departed` (telemetry worker, in the transaction that writes `trip_stop_events`), `alert.raised`, `alert.resolved` (alert raiser, API resolve, auto-resolve and the offline sweep). Payloads hold ids and ISO times only (organisation, site, trip, route, vehicle, stop, alert); a breaking payload change bumps the type's version.
- **Delivery** (worker, `DOMAIN_EVENTS_*`). Subscribers (`EventSubscriber`: a stable name, event types, `handle(event, {trx, attempt})`) are exported by their module's index.ts and registered in `worker.ts`, so core never imports a module. The `DomainEventDispatcher` fans each new event out into one `domain_event_deliveries` row per interested subscriber (events claimed with `FOR UPDATE SKIP LOCKED`), then claims due deliveries (SKIP LOCKED + a 60 s lease), runs the subscriber in a transaction that also marks the row DONE only if it still holds the claim (a holder whose lease expired is rolled back), and on failure retries with backoff until `DOMAIN_EVENTS_MAX_ATTEMPTS`, then DEAD. Delivery is at least once per (event, subscriber), never by two dispatchers at once; database writes made through `ctx.trx` happen exactly once, other side effects must be idempotent by event id. Ordering across events isn't guaranteed. A subscriber added later only sees events fanned out after it was deployed.
- **Subscriber today.** `tracking.trip-realtime` (`modules/tracking`) pushes trip lifecycle and stop events to the `org:`, `site:`, `route:` and `vehicle:` rooms the tracking module already authorises (socket event type = domain event type, data = payload + `eventId` + `occurredAt`; clients drop a repeated `eventId`). Events older than 10 minutes are completed without a push. Guardian notifications (E6.1) will be another subscriber.
- **Operations.** `bustrack_domain_event_deliveries_dead{subscriber}` > 0 needs a look: `last_error` holds the error class; after fixing the cause, `UPDATE domain_event_deliveries SET status='PENDING', attempts=0, next_attempt_at=now() WHERE status='DEAD' AND subscriber='…'` replays them.

## Metrics

- **API.** `GET /metrics` on the API port (Prometheus text format; outside `/api`, so the frontend's `/api` proxy never forwards it): `bustrack_http_requests_total` and `bustrack_http_request_duration_seconds` by method, matched route pattern (`/api/trips/:id/start`, or `unmatched`) and status, the trip scheduler's last run, and process memory/CPU.
- **Worker.** `GET /metrics` on `WORKER_METRICS_PORT` (default 9464): per stream `bustrack_stream_consumer_lag_messages` and `bustrack_stream_pending_messages` (consumer group) and `bustrack_stream_dead_letter_messages`; `bustrack_domain_events_unfanned`, `bustrack_domain_event_deliveries_pending|dead{subscriber}`, `bustrack_domain_events_oldest_pending_seconds`; `bustrack_notification_outbox_messages{status}` and its oldest age; `bustrack_report_export_queue_jobs{status}`; `bustrack_job_last_run_timestamp_seconds{job}` (domain-events, maintenance, alert-sweep); loop counters. Gauges are read from Postgres/Valkey on each scrape, so every replica reports the same shared backlog — aggregate with `max()`.
- **Access.** Set `METRICS_TOKEN` and scrape with `Authorization: Bearer <token>`; without it the endpoints are open, so bind/route them privately either way (`WORKER_METRICS_HOST=127.0.0.1`, no public route to `/metrics`). The exposition is hand-written (`core/metrics`, ~200 lines) rather than prom-client: three metric types are all we need, and it avoids a runtime dependency and its global default registry.
- **Suggested alerts.** consumer lag or pending growing for 5 min; any dead letters or DEAD deliveries; oldest pending domain event/outbox row > 5 min; a `job_last_run` older than 3 intervals.

## Backup and restore

- **Backup.** `scripts/db-backup.sh [DATABASE_URL] [OUT_DIR]` runs `pg_dump --format=custom` (compressed, no owners/grants) into `<OUT_DIR>/<db>-<UTC timestamp>.dump` (default `./backups`, git-ignored), checks the archive reads back, writes a `.sha256` next to it and prints the path. `BACKUP_KEEP_DAYS=N` prunes that database's older dumps. Run it from cron or the platform scheduler, and copy the files off the host.
- **Restore.** `scripts/db-restore.sh <dump> <new-db-name> [ADMIN_URL]` verifies the checksum, creates the database (it refuses an existing one), restores with `pg_restore --exit-on-error --jobs=4` and runs `ANALYZE`. `ADMIN_URL` (default: `DATABASE_URL` pointed at `postgres`) needs `CREATEDB`. Check the copy, then point `DATABASE_URL` at it (or rename databases) and restart API and workers; `npm run migrate` brings an older dump up to date.
- **Drill** (1 Dec 2026): dev DB `gps` backed up, restored into a throwaway database, row counts of all 56 tables compared equal (52 migrations, 4 position partitions), then dropped.
