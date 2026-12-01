import { describe, expect, it } from "vitest";
import {
  addDays,
  dateInZone,
  daysBetween,
  wallTimeToInstant,
  weekday,
} from "../../../src/modules/transport/clock.js";

describe("transport clock", () => {
  it("converts a site's wall-clock time to UTC in any zone", () => {
    expect(
      wallTimeToInstant("2026-12-07", "07:00", "Asia/Kolkata").toISOString(),
    ).toBe("2026-12-07T01:30:00.000Z");
    expect(
      wallTimeToInstant(
        "2026-12-07",
        "07:00",
        "America/New_York",
      ).toISOString(),
    ).toBe("2026-12-07T12:00:00.000Z");
    // Summer time in New York (UTC-4).
    expect(
      wallTimeToInstant(
        "2026-07-06",
        "07:00",
        "America/New_York",
      ).toISOString(),
    ).toBe("2026-07-06T11:00:00.000Z");
    expect(wallTimeToInstant("2026-12-07", "23:59", "UTC").toISOString()).toBe(
      "2026-12-07T23:59:00.000Z",
    );
  });

  it("reads the calendar date in a zone", () => {
    const instant = new Date("2026-11-30T20:00:00Z");
    expect(dateInZone(instant, "UTC")).toBe("2026-11-30");
    expect(dateInZone(instant, "Asia/Kolkata")).toBe("2026-12-01");
  });

  it("does date arithmetic without the process time zone", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(daysBetween("2026-12-01", "2026-12-31")).toBe(30);
    expect(daysBetween("2026-12-02", "2026-12-01")).toBe(-1);
    expect(weekday("2026-12-06")).toBe(0);
    expect(weekday("2026-12-07")).toBe(1);
  });
});
