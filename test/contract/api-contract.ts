import knex from "knex";
import { createApp } from "../../src/app.js";
import { AUDIT_ACTIONS } from "../../src/core/audit/audit-log.js";
import { MessageKey } from "../../src/i18n/message-keys.js";

/**
 * The API surface the web app depends on, as the running app registers it.
 * GPS-Frontend vendors this file (contract/api-contract.json) and its
 * `npm run check:contract` fails when a frontend call, message key or audit
 * action is not here — so a gap between the two repos breaks CI instead of a
 * screen.
 */
export interface ApiContract {
  /** "METHOD /api/path" with every path parameter written as ":p". */
  routes: string[];
  messageKeys: string[];
  auditActions: string[];
}

/** The parts of Express 5's `router` Layer/Route this walk reads. */
interface Layer {
  rawPath?: string | string[];
  route?: { path: string; methods: Record<string, boolean> };
  handle?: { stack?: Layer[] };
}

const join = (a: string, b: string) =>
  `${a}/${b}`.replace(/\/+/g, "/").replace(/(.)\/$/, "$1");

/** Every "METHOD path" under `stack`, following mounted routers. */
function collect(stack: Layer[], prefix: string, out: Set<string>): void {
  for (const layer of stack) {
    const paths = [layer.rawPath ?? "/"].flat();
    if (layer.route) {
      for (const method of Object.keys(layer.route.methods)) {
        if (method === "_all") continue;
        out.add(
          `${method.toUpperCase()} ${join(prefix, layer.route.path)}`.replace(
            /:[A-Za-z_]+/g,
            ":p",
          ),
        );
      }
    } else if (layer.handle?.stack) {
      for (const path of paths)
        collect(layer.handle.stack, join(prefix, path), out);
    }
  }
}

/**
 * Builds the app and reads its router stack. Nothing touches the database:
 * the Knex instance is created but never queried.
 */
export function buildApiContract(): ApiContract {
  const db = knex({ client: "pg", connection: "postgres://unused/unused" });
  try {
    const app = createApp({ db }) as unknown as { router: { stack: Layer[] } };
    const routes = new Set<string>();
    collect(app.router.stack, "", routes);
    return {
      routes: [...routes]
        .filter((r) => r.split(" ")[1].startsWith("/api/"))
        .sort(),
      messageKeys: [...new Set(Object.values(MessageKey))].sort(),
      auditActions: [...AUDIT_ACTIONS].sort(),
    };
  } finally {
    void db.destroy();
  }
}
