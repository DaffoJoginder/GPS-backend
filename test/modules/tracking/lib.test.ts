import { describe, expect, it } from "vitest";
import {
  simplifyTrack,
  douglasPeucker,
} from "../../../src/modules/tracking/lib/downsample.js";
import { localDate } from "../../../src/modules/tracking/lib/geo.js";
import {
  classifyMovement,
  liveState,
  noiseReason,
} from "../../../src/modules/tracking/lib/movement.js";
import {
  applyFix,
  progressOf,
  type TrackedStop,
} from "../../../src/modules/tracking/lib/stop-detection.js";

const t = (s: number) => new Date(Date.UTC(2026, 10, 30, 8, 0, s));

describe("movement", () => {
  it("classifies by speed and ignition, speed alone without ignition", () => {
    expect(classifyMovement(30, true)).toBe("MOVING");
    expect(classifyMovement(2, true)).toBe("IDLE");
    expect(classifyMovement(30, false)).toBe("STOPPED");
    expect(classifyMovement(30, null)).toBe("MOVING");
    expect(classifyMovement(0, null)).toBe("STOPPED");
  });

  it("derives OFFLINE / NO_DATA at read time", () => {
    const now = t(600);
    const base = { now, offlineSeconds: 300 };
    expect(
      liveState({ ...base, stored: null, online: null, lastSeenAt: null }),
    ).toBe("NO_DATA");
    expect(
      liveState({
        ...base,
        stored: "MOVING",
        online: true,
        lastSeenAt: t(500),
      }),
    ).toBe("MOVING");
    expect(
      liveState({
        ...base,
        stored: "MOVING",
        online: true,
        lastSeenAt: t(100),
      }),
    ).toBe("OFFLINE");
    expect(
      liveState({
        ...base,
        stored: "MOVING",
        online: false,
        lastSeenAt: t(590),
      }),
    ).toBe("OFFLINE");
  });

  it("flags invalid fixes, (0,0), few satellites and jumps within 10 minutes only", () => {
    const fix = (lat: number, s: number, extra = {}) => ({
      lat,
      lng: 77.2,
      recordedAt: t(s),
      satellites: 8,
      gpsValid: true,
      ...extra,
    });
    expect(noiseReason(null, fix(28.6, 0, { gpsValid: false }))).toBe(
      "INVALID_FIX",
    );
    expect(noiseReason(null, { ...fix(0, 0), lng: 0 })).toBe("NULL_ISLAND");
    expect(noiseReason(null, fix(28.6, 0, { satellites: 2 }))).toBe(
      "LOW_SATELLITES",
    );
    expect(noiseReason(fix(28.6, 0), fix(28.7, 10))).toBe("JUMP");
    expect(noiseReason(fix(28.6, 0), fix(28.7, 1200))).toBeNull();
    expect(noiseReason(fix(28.6, 0), fix(28.6001, 10))).toBeNull();
  });
});

describe("localDate", () => {
  it("uses the zone's calendar date", () => {
    const at = new Date("2026-11-30T19:00:00Z");
    expect(localDate(at, "Asia/Kolkata")).toBe("2026-12-01");
    expect(localDate(at, "UTC")).toBe("2026-11-30");
    expect(localDate(at, "Not/AZone")).toBe("2026-11-30");
  });
});

describe("downsampling", () => {
  it("keeps the shape of a track and drops collinear points", () => {
    const line = Array.from({ length: 100 }, (_, i) => ({
      lat: 28 + i * 0.001,
      lng: 77,
      recordedAt: t(i * 10),
    }));
    expect(douglasPeucker(line, 0.0001)).toHaveLength(2);
    const corner = [...line, { lat: 28.099, lng: 77.05, recordedAt: t(1100) }];
    expect(douglasPeucker(corner, 0.0001)).toHaveLength(3);
  });

  it("thins to one point per 5 s before simplifying", () => {
    const dense = Array.from({ length: 50 }, (_, i) => ({
      lat: 28 + (i % 2) * 0.01,
      lng: 77 + i * 0.001,
      recordedAt: t(i),
    }));
    expect(simplifyTrack(dense).length).toBeLessThanOrEqual(12);
  });
});

describe("stop detection", () => {
  const stop = (id: string, sequence: number, lat: number): TrackedStop => ({
    id,
    sequence,
    latitude: lat,
    longitude: 77.2,
    radiusMeters: 100,
    scheduledAt: t(0),
    status: "PENDING",
    dwellStartedAt: null,
    arrivedAt: null,
    departedAt: null,
    delaySeconds: null,
  });

  it("arrives after 15 s dwell, departs on leaving, skips stops passed by", () => {
    const stops = [
      stop("a", 1, 28.6),
      stop("b", 2, 28.61),
      stop("c", 3, 28.62),
    ];
    applyFix(stops, { lat: 28.6, lng: 77.2, speedKmph: 0, at: t(0) });
    expect(stops[0].status).toBe("PENDING");
    applyFix(stops, { lat: 28.6, lng: 77.2, speedKmph: 0, at: t(20) });
    expect(stops[0]).toMatchObject({ status: "ARRIVED", delaySeconds: 20 });
    applyFix(stops, { lat: 28.605, lng: 77.2, speedKmph: 30, at: t(60) });
    expect(stops[0].status).toBe("DEPARTED");
    const changed = applyFix(stops, {
      lat: 28.62,
      lng: 77.2,
      speedKmph: 30,
      at: t(120),
    });
    expect(stops[1].status).toBe("SKIPPED");
    expect(changed).toContain(stops[1]);
    expect(progressOf(stops.map((s) => ({ ...s, name: s.id })))).toEqual({
      reached: 2,
      total: 3,
      nextStopName: "c",
    });
  });
});
