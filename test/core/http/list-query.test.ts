import { describe, expect, it } from "vitest";
import type { Request } from "express";
import { parseListQuery } from "../../../src/core/http/list-query.js";
import { HttpError } from "../../../src/core/http/http-error.js";

function fakeRequest(query: Record<string, unknown>): Request {
  return { query } as unknown as Request;
}

describe("parseListQuery", () => {
  it("defaults page, pageSize, search and filters when none are given", () => {
    const result = parseListQuery(fakeRequest({}), {
      filterKeys: ["isActive"],
    });

    expect(result).toEqual({
      page: 1,
      pageSize: 20,
      search: undefined,
      filters: {},
    });
  });

  it("reads an explicit page, pageSize and search", () => {
    const result = parseListQuery(
      fakeRequest({ page: "3", pageSize: "10", search: "  shoes  " }),
      { filterKeys: [] },
    );

    expect(result.page).toBe(3);
    expect(result.pageSize).toBe(10);
    expect(result.search).toBe("shoes");
  });

  it("rejects a non-numeric page", () => {
    expect(() =>
      parseListQuery(fakeRequest({ page: "abc" }), { filterKeys: [] }),
    ).toThrow(HttpError);
  });

  it("rejects a page below 1", () => {
    expect(() =>
      parseListQuery(fakeRequest({ page: "0" }), { filterKeys: [] }),
    ).toThrow(HttpError);
  });

  it("rejects a pageSize above the cap", () => {
    expect(() =>
      parseListQuery(fakeRequest({ pageSize: "101" }), { filterKeys: [] }),
    ).toThrow(HttpError);
  });

  it("reads a single-value filter for an allow-listed key", () => {
    const result = parseListQuery(fakeRequest({ isActive: "true" }), {
      filterKeys: ["isActive"],
    });

    expect(result.filters).toEqual({ isActive: ["true"] });
  });

  it("reads a multi-value filter from repeated query params", () => {
    const result = parseListQuery(fakeRequest({ categoryId: ["a", "b"] }), {
      filterKeys: ["categoryId"],
    });

    expect(result.filters).toEqual({ categoryId: ["a", "b"] });
  });

  it("reads a multi-value filter from a comma-separated value", () => {
    const result = parseListQuery(fakeRequest({ categoryId: "a,b" }), {
      filterKeys: ["categoryId"],
    });

    expect(result.filters).toEqual({ categoryId: ["a", "b"] });
  });

  it("ignores a query param not in filterKeys", () => {
    const result = parseListQuery(fakeRequest({ unlisted: "x" }), {
      filterKeys: ["isActive"],
    });

    expect(result.filters).toEqual({});
  });
});
