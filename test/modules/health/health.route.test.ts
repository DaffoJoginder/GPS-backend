import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../../src/app.js";

describe("GET /api/health", () => {
  it("returns the health message key in the success envelope", async () => {
    const res = await request(createApp()).get("/api/health");

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/application\/json/);
    expect(res.body).toEqual({
      success: true,
      data: { messageKey: "health.ok", status: "ok" },
    });
  });

  it("returns a 404 envelope for an unknown route", async () => {
    const res = await request(createApp()).get("/api/does-not-exist");

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      success: false,
      error: { messageKey: "http.notFound" },
    });
  });
});
