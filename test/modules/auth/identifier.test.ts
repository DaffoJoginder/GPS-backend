import { describe, expect, it } from "vitest";
import {
  normalizePhone,
  parseIdentifier,
} from "../../../src/modules/auth/index.js";

describe("normalizePhone", () => {
  it.each([
    ["+91 98123-45678", "+919812345678"],
    ["9812345678", "+919812345678"],
    ["98123 45678", "+919812345678"],
    ["08901118857", "+918901118857"],
    ["(0)98123.45678", "+919812345678"],
    ["919812345678", "+919812345678"],
    ["0091 9812345678", "+919812345678"],
    ["+1 415 555 0100", "+14155550100"],
  ])("normalizes %s to %s", (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });

  it.each(["12345", "5812345678", "0581234567", "011234567"])(
    "leaves %s without a country code, so it fails E.164",
    (input) => {
      expect(normalizePhone(input).startsWith("+")).toBe(false);
    },
  );
});

describe("parseIdentifier", () => {
  it("accepts a local Indian mobile number as a phone", () => {
    expect(parseIdentifier("08901118857")).toEqual({
      kind: "phone",
      value: "+918901118857",
    });
  });

  it("rejects a number it cannot complete", () => {
    expect(parseIdentifier("12345")).toBeNull();
  });
});
