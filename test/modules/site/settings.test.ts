import { describe, expect, it } from "vitest";
import {
  applyDefaultsPatch,
  applySiteSettingsPatch,
  effectiveSettings,
  FALLBACK_SETTINGS,
  isTransportSuspendedOn,
  orgDefaults,
} from "../../../src/modules/site/settings.js";

describe("site settings", () => {
  it("fills organisation defaults from the fallback, ignoring malformed values", () => {
    expect(orgDefaults(null)).toEqual(FALLBACK_SETTINGS);
    expect(
      orgDefaults({
        overspeedLimitKmh: -3,
        showDriverPhone: true,
        notificationDefaults: { smsEnabled: false } as never,
      }),
    ).toEqual({
      overspeedLimitKmh: 60,
      notificationDefaults: {
        emailEnabled: true,
        smsEnabled: false,
        pushEnabled: true,
      },
      showDriverPhone: true,
    });
  });

  it("lets site overrides win field by field", () => {
    expect(
      effectiveSettings(FALLBACK_SETTINGS, {
        overspeedLimitKmh: 30,
        notificationDefaults: { pushEnabled: false },
      }),
    ).toEqual({
      overspeedLimitKmh: 30,
      notificationDefaults: {
        emailEnabled: true,
        smsEnabled: true,
        pushEnabled: false,
      },
      showDriverPhone: false,
    });
  });

  it("patches overrides: values set, null removes, absent keeps", () => {
    const current = {
      overspeedLimitKmh: 40,
      showDriverPhone: false,
      notificationDefaults: { smsEnabled: false, emailEnabled: true },
    };
    expect(
      applySiteSettingsPatch(current, {
        overspeedLimitKmh: null,
        notificationDefaults: { emailEnabled: null, pushEnabled: true },
      }),
    ).toEqual({
      showDriverPhone: false,
      notificationDefaults: { smsEnabled: false, pushEnabled: true },
    });
    expect(
      applySiteSettingsPatch(null, {
        notificationDefaults: { smsEnabled: null },
      }),
    ).toEqual({});
  });

  it("patches complete organisation defaults", () => {
    expect(
      applyDefaultsPatch(FALLBACK_SETTINGS, {
        notificationDefaults: { emailEnabled: false },
      }).notificationDefaults,
    ).toEqual({ emailEnabled: false, smsEnabled: true, pushEnabled: true });
  });

  it("tells whether a holiday suspends transport on a date", () => {
    const holidays = [
      { date: "2026-12-25", suspends_transport: true },
      { date: "2026-12-26", suspends_transport: false },
    ];
    expect(isTransportSuspendedOn(holidays, "2026-12-25")).toBe(true);
    expect(isTransportSuspendedOn(holidays, "2026-12-26")).toBe(false);
    expect(isTransportSuspendedOn(holidays, "2026-12-27")).toBe(false);
  });
});
