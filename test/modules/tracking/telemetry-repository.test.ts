import { describe, expect, it } from "vitest";
import { touchSeenRows } from "../../../src/modules/tracking/repository/telemetry.repository.js";

describe("touchSeenRows", () => {
  it("orders the upsert rows by device id whatever the message order", () => {
    const at = new Date("2026-01-01T00:00:00Z");
    const ids = [
      "c0000000-0000-4000-8000-000000000003",
      "a0000000-0000-4000-8000-000000000001",
      "b0000000-0000-4000-8000-000000000002",
    ];
    const forward = touchSeenRows(new Map(ids.map((id) => [id, at])));
    const reverse = touchSeenRows(
      new Map([...ids].reverse().map((id) => [id, at])),
    );

    expect(forward.map((r) => r.device_id)).toEqual([...ids].sort());
    expect(reverse).toEqual(forward);
    expect(forward[0]).toEqual({
      device_id: ids[1],
      last_seen_at: at,
      online: true,
    });
  });
});
