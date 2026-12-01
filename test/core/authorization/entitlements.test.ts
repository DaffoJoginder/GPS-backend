import { describe, expect, it } from "vitest";
import {
  effectiveModules,
  isEntitled,
  type OrgEntitlements,
} from "../../../src/core/authorization/index.js";

const all: OrgEntitlements = {
  modules: ["sites", "fleet", "transport", "tracking", "alerts", "passengers"],
  featureKeys: null,
  limits: { sites: null, vehicles: null, passengers: null, users: null },
};

describe("entitlements", () => {
  it("falls back to the industry's modules when none are listed", () => {
    expect(effectiveModules("FLEET", [])).not.toContain("passengers");
    expect(effectiveModules("SCHOOL", [])).toContain("passengers");
    expect(effectiveModules("SCHOOL", ["fleet"])).toEqual(["fleet"]);
  });

  it("drops permissions of a module the organisation doesn't run", () => {
    const fleetOnly = { ...all, modules: ["sites", "fleet", "transport"] };
    expect(isEntitled("passenger.view", fleetOnly)).toBe(false);
    expect(isEntitled("vehicle.view", fleetOnly)).toBe(true);
    // access/reports/system codes are never module-gated
    expect(isEntitled("user.manage", fleetOnly)).toBe(true);
  });

  it("drops feature-gated permissions the plan lacks, and gates nothing without a plan", () => {
    const basic = { ...all, featureKeys: ["LIVE_TRACKING"] };
    expect(isEntitled("attendance.mark", basic)).toBe(false);
    expect(isEntitled("alert.view", basic)).toBe(false);
    expect(isEntitled("tracking.live", basic)).toBe(true);
    expect(isEntitled("attendance.mark", all)).toBe(true);
  });
});
