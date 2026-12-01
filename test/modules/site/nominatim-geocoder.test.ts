import { describe, expect, it, vi } from "vitest";
import {
  GeocoderUnavailableError,
  NominatimGeocoder,
} from "../../../src/modules/site/geocoding/index.js";

function setup(responses: (Response | Error)[]) {
  const fetchMock = vi.fn<typeof fetch>();
  for (const r of responses) {
    if (r instanceof Error) fetchMock.mockRejectedValueOnce(r);
    else fetchMock.mockResolvedValueOnce(r);
  }
  let clock = 1_000_000;
  const sleeps: number[] = [];
  const geocoder = new NominatimGeocoder({
    url: "https://geo.test",
    userAgent: "BusTrack/test",
    minIntervalMs: 1000,
    fetch: fetchMock,
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
  });
  return { geocoder, fetchMock, sleeps };
}

const row = (name: string, lat: string, lon: string) => ({
  display_name: name,
  lat,
  lon,
});

describe("NominatimGeocoder", () => {
  it("calls /search with the app User-Agent and maps the rows", async () => {
    const { geocoder, fetchMock } = setup([
      Response.json([row("MG Road", "12.97", "77.6"), { lat: "x" }]),
    ]);
    expect(await geocoder.search(" MG Road ")).toEqual([
      { address: "MG Road", latitude: 12.97, longitude: 77.6 },
    ]);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe(
      "https://geo.test/search?q=MG+Road&format=jsonv2&limit=5",
    );
    expect(init?.headers).toMatchObject({ "User-Agent": "BusTrack/test" });
  });

  it("spaces upstream requests and caches repeated queries", async () => {
    const { geocoder, fetchMock, sleeps } = setup([
      Response.json([row("A", "1", "2")]),
      Response.json([row("B", "3", "4")]),
    ]);
    await Promise.all([geocoder.search("alpha"), geocoder.search("beta")]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sleeps).toEqual([1000]);
    expect(await geocoder.search("ALPHA")).toEqual([
      { address: "A", latitude: 1, longitude: 2 },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("reports an unreachable or failing upstream as unavailable", async () => {
    const { geocoder } = setup([
      new Error("ECONNREFUSED"),
      new Response("busy", { status: 503 }),
      Response.json({ error: "bad" }),
    ]);
    for (const q of ["one", "two", "three"]) {
      await expect(geocoder.search(q)).rejects.toBeInstanceOf(
        GeocoderUnavailableError,
      );
    }
  });
});
