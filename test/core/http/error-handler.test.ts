import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { errorHandler, HttpError } from "../../../src/core/http/index.js";
import { MessageKey } from "../../../src/i18n/message-keys.js";

function appThatThrows(error: unknown) {
  const app = express();
  app.get("/boom", async () => {
    throw error;
  });
  app.use(errorHandler);
  return app;
}

describe("errorHandler", () => {
  it("turns an HttpError into its status and an error envelope with extra fields", async () => {
    const res = await request(
      appThatThrows(
        new HttpError(400, MessageKey.LIST_QUERY_INVALID, { field: "page" }),
      ),
    ).get("/boom");

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      success: false,
      error: { messageKey: "listQuery.invalid", field: "page" },
    });
  });

  it("hides any other error behind a generic 500 envelope", async () => {
    const res = await request(
      appThatThrows(new Error("db password is hunter2")),
    ).get("/boom");

    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      success: false,
      error: { messageKey: "http.internalError" },
    });
    expect(JSON.stringify(res.body)).not.toContain("hunter2");
  });
  it("answers oversized and malformed JSON bodies as client errors", async () => {
    const app = express();
    app.use(express.json({ limit: "1kb" }));
    app.post("/echo", (_req, res) => {
      res.status(204).send();
    });
    app.use(errorHandler);

    const big = await request(app)
      .post("/echo")
      .set("Content-Type", "application/json")
      .send(JSON.stringify({ text: "x".repeat(2048) }));
    expect(big.status).toBe(413);
    expect(big.body.error.messageKey).toBe("http.payloadTooLarge");

    const broken = await request(app)
      .post("/echo")
      .set("Content-Type", "application/json")
      .send("{not json");
    expect(broken.status).toBe(400);
    expect(broken.body.error.messageKey).toBe("http.badRequest");
  });
});
