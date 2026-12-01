import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, type WebSocket } from "ws";
import type {
  AccessTokenVerifier,
  Actor,
  ActorResolver,
} from "../authorization/index.js";
import { getLogger } from "../logger/index.js";
import type { RealtimeEvent, RealtimeSubscriber } from "./event-bus.js";
import { RateLimiter } from "./rate-limit.js";
import { parseRoom, roomName, type Room } from "./rooms.js";

/** Close codes beside the standard ones (1009: frame too big). */
export const CLOSE_UNAUTHORIZED = 4401;
export const CLOSE_TOO_MANY_SOCKETS = 4429;

export const MAX_FRAME_BYTES = 4 * 1024;
export const MAX_SOCKETS_PER_USER = 5;
export const MAX_ROOMS_PER_SOCKET = 100;
/** A socket this far behind (bytes queued) skips events instead of buffering without bound. */
const MAX_BUFFERED_BYTES = 1024 * 1024;
const RATE_MAX = 30;
const RATE_WINDOW_MS = 10_000;
const AUTH_TIMEOUT_MS = 5_000;
const HEARTBEAT_MS = 30_000;
const REVALIDATE_MS = 60_000;

/**
 * Decides whether an actor may join a room. Implemented by the feature that
 * owns the rooms (tracking): org and scope checks, a parent only while their
 * child's trip is running. Core knows nothing of vehicles or routes.
 */
export interface RoomAuthorizer {
  canJoin(actor: Actor, room: Room): Promise<boolean>;
}

export interface RealtimeOptions {
  verifier: AccessTokenVerifier;
  resolver: ActorResolver;
  authorizer: RoomAuthorizer;
  subscriber: RealtimeSubscriber;
  /** Browser origins allowed to connect; empty allows any (no Origin header is always allowed). */
  allowedOrigins?: string[];
  authTimeoutMs?: number;
  /** How often a socket's actor and rooms are checked again (revocation, trip ended). */
  revalidateMs?: number;
}

export interface Realtime {
  /** Delivers one event to the matching sockets of this process (what the subscriber calls). */
  deliver(event: RealtimeEvent): void;
  close(): Promise<void>;
}

interface Connection {
  id: number;
  actor: Actor;
  rooms: Set<string>;
  send(frame: object): void;
  sendRaw(frame: string): void;
  canTakeMore(): boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * A WebSocket endpoint at /ws on the API's HTTP server (sc pattern). A socket
 * signs in with a first `auth` frame carrying the access token (never in the
 * URL), only for the tenant audience, and is closed when the token expires.
 * It then joins rooms with `subscribe`; every join is authorised against the
 * actor's organisation and scope by the RoomAuthorizer (review C3: the old
 * gateway let anyone with tracking.live join another organisation's school or
 * route room). Rooms are re-checked every minute and dropped with
 * `unsubscribed` + `realtime.roomRevoked` once access lapses. Events arrive
 * from Valkey pub/sub (any worker or instance) and each goes to a socket at
 * most once, only within its organisation.
 */
export function attachRealtime(
  server: Server,
  options: RealtimeOptions,
): Realtime {
  const byRoom = new Map<string, Set<Connection>>();
  const byUser = new Map<string, Set<Connection>>();
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_FRAME_BYTES,
  });
  const allowedOrigins = options.allowedOrigins ?? [];
  const authTimeoutMs = options.authTimeoutMs ?? AUTH_TIMEOUT_MS;
  const revalidateMs = options.revalidateMs ?? REVALIDATE_MS;
  let nextId = 1;

  const onUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const path = (req.url ?? "").split("?")[0];
    if (path !== "/ws") {
      socket.destroy();
      return;
    }
    const origin = req.headers.origin;
    if (
      origin &&
      allowedOrigins.length > 0 &&
      !allowedOrigins.includes(origin)
    ) {
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => connect(ws));
  };
  server.on("upgrade", onUpgrade);

  function join(conn: Connection, room: string) {
    conn.rooms.add(room);
    const set = byRoom.get(room) ?? new Set<Connection>();
    set.add(conn);
    byRoom.set(room, set);
  }

  function leave(conn: Connection, room: string) {
    conn.rooms.delete(room);
    const set = byRoom.get(room);
    set?.delete(conn);
    if (set?.size === 0) byRoom.delete(room);
  }

  function connect(ws: WebSocket): void {
    let conn: Connection | undefined;
    /**
     * Set by the close handler. signIn and subscribe check it after every
     * await: the close handler only cleans up what exists when it runs, so
     * anything registered after a mid-await close would never be removed.
     */
    let closed = false;
    let alive = true;
    let expiryTimer: NodeJS.Timeout | undefined;
    let revalidateTimer: NodeJS.Timeout | undefined;
    const limiter = new RateLimiter(RATE_MAX, RATE_WINDOW_MS);
    let queue: Promise<void> = Promise.resolve();

    const send = (frame: object) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(frame));
    };
    const authTimer = setTimeout(
      () => ws.close(CLOSE_UNAUTHORIZED, "auth timeout"),
      authTimeoutMs,
    );
    const heartbeat = setInterval(() => {
      if (!alive) {
        ws.terminate();
        return;
      }
      alive = false;
      ws.ping();
    }, HEARTBEAT_MS);
    ws.on("pong", () => {
      alive = true;
    });

    async function signIn(frame: Record<string, unknown>): Promise<void> {
      let actor: Actor;
      let exp: number | undefined;
      try {
        if (typeof frame.token !== "string") throw new Error("no token");
        const claims = options.verifier.verifyAccessToken(frame.token);
        if (claims.aud !== "tenant") throw new Error("wrong audience");
        exp = claims.exp;
        actor = await options.resolver.resolve(claims);
      } catch {
        ws.close(CLOSE_UNAUTHORIZED, "unauthorized");
        return;
      }
      // The socket closed while the actor was being resolved: registering it
      // now would leak the connection and its revalidate timer for good.
      if (closed) return;
      const sockets = byUser.get(actor.userId) ?? new Set<Connection>();
      if (sockets.size >= MAX_SOCKETS_PER_USER) {
        ws.close(CLOSE_TOO_MANY_SOCKETS, "too many sockets");
        return;
      }
      clearTimeout(authTimer);
      conn = {
        id: nextId++,
        actor,
        rooms: new Set(),
        send,
        sendRaw: (frame) => {
          if (ws.readyState === ws.OPEN) ws.send(frame);
        },
        canTakeMore: () => ws.bufferedAmount < MAX_BUFFERED_BYTES,
      };
      sockets.add(conn);
      byUser.set(actor.userId, sockets);
      if (exp) {
        expiryTimer = setTimeout(
          () => ws.close(CLOSE_UNAUTHORIZED, "token expired"),
          Math.max(0, exp * 1000 - Date.now()),
        );
      }
      revalidateTimer = setInterval(() => {
        queue = queue.then(() => revalidate(frame.token as string));
      }, revalidateMs);
      send({ type: "ready" });
    }

    /** Re-resolves the actor (deactivation, revoked session, lost permission) and re-checks every room. */
    async function revalidate(token: string): Promise<void> {
      if (!conn) return;
      try {
        conn.actor = await options.resolver.resolve(
          options.verifier.verifyAccessToken(token),
        );
      } catch {
        ws.close(CLOSE_UNAUTHORIZED, "unauthorized");
        return;
      }
      for (const name of [...conn.rooms]) {
        const room = parseRoom(name)!;
        if (!(await options.authorizer.canJoin(conn.actor, room))) {
          leave(conn, name);
          send({
            type: "unsubscribed",
            room: name,
            reason: "realtime.roomRevoked",
          });
        }
      }
    }

    async function subscribe(c: Connection, value: unknown): Promise<void> {
      const room: Room | null = parseRoom(value);
      if (!room) {
        send({ type: "error", code: "realtime.roomInvalid", room: value });
        return;
      }
      const name = roomName(room);
      if (c.rooms.has(name)) {
        send({ type: "subscribed", room: name });
        return;
      }
      if (c.rooms.size >= MAX_ROOMS_PER_SOCKET) {
        send({ type: "error", code: "realtime.tooManyRooms", room: name });
        return;
      }
      if (!(await options.authorizer.canJoin(c.actor, room))) {
        getLogger().debug(
          { userId: c.actor.userId, room: name },
          "room denied",
        );
        send({ type: "error", code: "realtime.roomDenied", room: name });
        return;
      }
      if (closed) return; // closed during canJoin: don't add a dead socket to the room
      join(c, name);
      send({ type: "subscribed", room: name });
    }

    async function handle(raw: string): Promise<void> {
      let frame: unknown;
      try {
        frame = JSON.parse(raw);
      } catch {
        frame = undefined;
      }
      if (!conn) {
        if (isRecord(frame) && frame.type === "auth") {
          await signIn(frame);
        } else {
          ws.close(CLOSE_UNAUTHORIZED, "sign in first");
        }
        return;
      }
      if (!isRecord(frame) || typeof frame.type !== "string") {
        send({ type: "error", code: "frame.invalid" });
        return;
      }
      switch (frame.type) {
        case "ping":
          send({ type: "pong" });
          return;
        case "subscribe":
        case "unsubscribe":
          if (!limiter.allow()) {
            send({ type: "error", code: "rate.limited" });
            return;
          }
          if (frame.type === "subscribe") {
            await subscribe(conn, frame.room);
          } else {
            const room = parseRoom(frame.room);
            if (room) leave(conn, roomName(room));
            send({ type: "unsubscribed", room: frame.room });
          }
          return;
        default:
          send({ type: "error", code: "frame.invalid" });
      }
    }

    ws.on("message", (data) => {
      const raw = data.toString();
      queue = queue.then(() =>
        handle(raw).catch((err: unknown) => {
          getLogger().error({ err }, "realtime frame failed");
          send({ type: "error", code: "http.internalError" });
        }),
      );
    });
    ws.on("close", () => {
      closed = true;
      clearTimeout(authTimer);
      clearTimeout(expiryTimer);
      clearInterval(revalidateTimer);
      clearInterval(heartbeat);
      if (!conn) return;
      for (const room of [...conn.rooms]) leave(conn, room);
      const sockets = byUser.get(conn.actor.userId);
      sockets?.delete(conn);
      if (sockets?.size === 0) byUser.delete(conn.actor.userId);
    });
    ws.on("error", () => ws.terminate());
  }

  function deliver(event: RealtimeEvent): void {
    const targets = new Set<Connection>();
    for (const room of event.rooms) {
      for (const conn of byRoom.get(room) ?? []) targets.add(conn);
    }
    const frame = JSON.stringify({ type: event.type, data: event.data });
    for (const conn of targets) {
      // Defence in depth: rooms are authorised on join, but never cross an organisation.
      if (conn.actor.orgId !== event.orgId || !conn.canTakeMore()) continue;
      conn.sendRaw(frame);
    }
  }

  const subscribed = options.subscriber
    .subscribe(deliver)
    .catch((err: unknown) => {
      getLogger().error({ err }, "realtime subscribe failed");
    });

  return {
    deliver,
    async close() {
      await subscribed;
      server.off("upgrade", onUpgrade);
      for (const ws of wss.clients) ws.terminate();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await options.subscriber.close();
    },
  };
}
