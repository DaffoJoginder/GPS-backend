import { readFileSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetConfig, setConfig } from "../../src/config.js";
import { testConfig } from "../helpers/db.js";
import { buildApiContract } from "./api-contract.js";

const SNAPSHOT = new URL("../../contract/api-contract.json", import.meta.url);

beforeAll(() => setConfig(testConfig()));
afterAll(() => resetConfig());

describe("API contract snapshot (contract/api-contract.json)", () => {
  it("matches the routes, message keys and audit actions the app registers", () => {
    const contract = buildApiContract();
    const json = `${JSON.stringify(contract, null, 2)}\n`;
    if (process.env.UPDATE_CONTRACT === "1") {
      writeFileSync(SNAPSHOT, json);
      return;
    }
    let committed: string;
    try {
      committed = readFileSync(SNAPSHOT, "utf8");
    } catch {
      throw new Error(
        "contract/api-contract.json is missing: run `npm run contract:update`",
      );
    }
    // On a mismatch: run `npm run contract:update`, commit the file and copy
    // it to GPS-Frontend (`npm run contract:sync` there) in the same change.
    expect(JSON.parse(committed)).toEqual(contract);
  });

  it("records a realistic surface (the recorder still sees nested routers)", () => {
    const { routes, messageKeys } = buildApiContract();
    expect(routes.length).toBeGreaterThan(150);
    expect(routes).toContain("GET /api/health");
    expect(routes).toContain("GET /api/trips/:p");
    expect(routes).toContain("GET /api/field/trips/:p/passengers/:p/photo");
    expect(messageKeys).toContain("auth.unauthorized");
  });
});
