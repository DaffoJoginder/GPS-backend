import { describe, expect, it } from "vitest";
import {
  batteryVerdict,
  decideRaise,
  effectiveRule,
  evaluateOverspeed,
  mapDeviceAlarm,
  powerVerdict,
} from "../../../src/modules/alert/index.js";
import {
  backoffSeconds,
  EVENTS,
  renderTemplate,
  resolveChannels,
  unknownPlaceholders,
} from "../../../src/modules/notification/index.js";

const t = (s: number) => new Date(Date.UTC(2026, 10, 30, 8, 0, s));
const fix = (s: number, speedKmph: number | null) => ({
  recordedAt: t(s),
  lat: 28.6,
  lng: 77.2,
  speedKmph,
});
const clear = { lastFixAt: null, since: null, peakKmph: null, alerted: false };

describe("evaluateOverspeed", () => {
  it("triggers once the speed stays over the limit for the duration", () => {
    const r = evaluateOverspeed(
      clear,
      [fix(0, 70), fix(5, 75), fix(10, 72)],
      60,
      15,
    );
    expect(r.trigger).toBeNull();
    expect(r.state.since).toEqual(t(0));
    const r2 = evaluateOverspeed(r.state, [fix(15, 71), fix(20, 80)], 60, 15);
    expect(r2.trigger).toMatchObject({
      since: t(0),
      at: t(15),
      peakKmph: 75,
      durationSeconds: 15,
    });
    expect(r2.state.alerted).toBe(true);
    expect(r2.state.peakKmph).toBe(80);
  });

  it("triggers once per episode and re-arms below the limit", () => {
    let s = evaluateOverspeed(clear, [fix(0, 70), fix(20, 70)], 60, 15).state;
    const again = evaluateOverspeed(s, [fix(25, 90), fix(30, 90)], 60, 15);
    expect(again.trigger).toBeNull();
    s = evaluateOverspeed(again.state, [fix(35, 40)], 60, 15).state;
    expect(s).toMatchObject({ since: null, alerted: false });
    const next = evaluateOverspeed(s, [fix(40, 70), fix(60, 70)], 60, 15);
    expect(next.trigger?.since).toEqual(t(40));
  });

  it("ignores replayed fixes (at or before lastFixAt)", () => {
    const first = evaluateOverspeed(clear, [fix(0, 70), fix(20, 70)], 60, 15);
    const replay = evaluateOverspeed(
      first.state,
      [fix(0, 70), fix(20, 70)],
      60,
      15,
    );
    expect(replay.trigger).toBeNull();
    expect(replay.state).toEqual(first.state);
  });

  it("starts a new episode after a data gap and treats a missing speed as 0", () => {
    const a = evaluateOverspeed(clear, [fix(0, 70)], 60, 15);
    const gap = evaluateOverspeed(a.state, [fix(200, 70)], 60, 15);
    expect(gap.state.since).toEqual(t(200));
    expect(gap.trigger).toBeNull();
    expect(
      evaluateOverspeed(a.state, [fix(5, null)], 60, 15).state.since,
    ).toBeNull();
  });

  it("reports every episode that crossed the duration within one batch", () => {
    const r = evaluateOverspeed(
      clear,
      [fix(0, 70), fix(20, 70), fix(25, 40), fix(30, 70), fix(50, 70)],
      60,
      15,
    );
    expect(r.triggers.map((x) => x.since)).toEqual([t(0), t(30)]);
    expect(r.trigger?.since).toEqual(t(30));
  });

  it("sorts fixes and triggers immediately with a zero duration", () => {
    const r = evaluateOverspeed(clear, [fix(10, 30), fix(0, 70)], 60, 0);
    expect(r.trigger?.at).toEqual(t(0));
    expect(r.state.since).toBeNull();
  });
});

describe("decideRaise", () => {
  const at = t(600);
  it("creates when nothing exists, and always for SOS", () => {
    expect(decideRaise("OVERSPEED", null, at, 300)).toBe("create");
    expect(
      decideRaise("SOS", { status: "OPEN", last_occurred_at: at }, at, 300),
    ).toBe("create");
  });
  it("bumps an unresolved alert", () => {
    expect(
      decideRaise(
        "POWER_CUT",
        { status: "ACKNOWLEDGED", last_occurred_at: t(0) },
        at,
        300,
      ),
    ).toBe("bump");
  });
  it("suppresses within the cooldown after resolution, creates after it", () => {
    expect(
      decideRaise(
        "TAMPER",
        { status: "RESOLVED", last_occurred_at: t(400) },
        at,
        300,
      ),
    ).toBe("suppress");
    expect(
      decideRaise(
        "TAMPER",
        { status: "RESOLVED", last_occurred_at: t(200) },
        at,
        300,
      ),
    ).toBe("create");
  });
});

describe("effectiveRule", () => {
  const rule = (
    siteId: string | null,
    fields: Record<string, unknown> = {},
  ) => ({
    site_id: siteId,
    enabled: true,
    threshold: null,
    duration_seconds: null,
    cooldown_seconds: 60,
    severity: null,
    channels: ["IN_APP" as const],
    notify_guardians: false,
    ...fields,
  });
  it("prefers the site rule, then the org rule, then defaults", () => {
    const rules = [
      rule(null, { threshold: 50 }),
      rule("s1", { threshold: 40 }),
    ];
    expect(effectiveRule("OVERSPEED", rules, "s1").threshold).toBe(40);
    expect(effectiveRule("OVERSPEED", rules, "s2").threshold).toBe(50);
    expect(effectiveRule("OVERSPEED", [], "s2")).toMatchObject({
      threshold: null,
      durationSeconds: 15,
      severity: "WARNING",
      cooldownSeconds: 300,
    });
  });
  it("keeps SOS enabled and critical, and guardians off for device-health types", () => {
    expect(
      effectiveRule(
        "SOS",
        [rule(null, { enabled: false, severity: "INFO" })],
        null,
      ),
    ).toMatchObject({
      enabled: true,
      severity: "CRITICAL",
    });
    expect(
      effectiveRule("POWER_CUT", [rule(null, { notify_guardians: true })], null)
        .notifyGuardians,
    ).toBe(false);
  });
});

describe("status verdicts and alarm mapping", () => {
  it("applies battery hysteresis and external power", () => {
    expect(batteryVerdict(10, 20)).toBe("raise");
    expect(batteryVerdict(22, 20)).toBe("none");
    expect(batteryVerdict(25, 20)).toBe("resolve");
    expect(batteryVerdict(null, 20)).toBe("none");
    expect(powerVerdict(false)).toBe("raise");
    expect(powerVerdict(true)).toBe("resolve");
    expect(powerVerdict(null)).toBe("none");
  });
  it("maps alarm codes per protocol and ignores unknown ones", () => {
    expect(mapDeviceAlarm("GT06N", 1)).toBe("SOS");
    expect(mapDeviceAlarm("G17", 0x0e)).toBe("LOW_BATTERY");
    expect(mapDeviceAlarm("GT06N", 0x0e)).toBe("TAMPER");
    expect(mapDeviceAlarm("ZHONGXUN", 0x99)).toBe("SOS");
    expect(mapDeviceAlarm("GT06N", 0x06)).toBeNull();
    expect(mapDeviceAlarm("OTHER", 1)).toBeNull();
  });
});

describe("notification helpers", () => {
  const critical = EVENTS.find((e) => e.code === "ALERT_CRITICAL")!;
  const all = { sms: true, email: true, push: true };
  const reach = { phone: true, email: true, push: true };
  it("intersects requested, preference, site switch and reachability", () => {
    expect(
      resolveChannels(critical, {
        requested: ["SMS", "PUSH", "EMAIL"],
        siteEnabled: all,
        preferences: {},
        reachable: reach,
      }),
    ).toEqual(["IN_APP", "PUSH", "SMS"]);
    expect(
      resolveChannels(critical, {
        requested: ["SMS", "PUSH"],
        siteEnabled: { ...all, sms: false },
        preferences: { PUSH: false, IN_APP: false },
        reachable: reach,
      }),
    ).toEqual(["IN_APP"]);
    expect(
      resolveChannels(critical, {
        requested: ["SMS"],
        siteEnabled: all,
        preferences: {},
        reachable: { ...reach, phone: false },
      }),
    ).toEqual(["IN_APP"]);
  });
  it("renders templates and finds unknown placeholders", () => {
    expect(
      renderTemplate("{{type}} on {{ vehicle }} {{site}}", {
        type: "SOS",
        vehicle: "KA01",
      }),
    ).toBe("SOS on KA01");
    expect(unknownPlaceholders("{{type}} {{secret}}", ["type"])).toEqual([
      "secret",
    ]);
  });
  it("backs off exponentially with a cap", () => {
    expect([1, 2, 3].map(backoffSeconds)).toEqual([30, 60, 120]);
    expect(backoffSeconds(20)).toBe(3600);
  });
});
