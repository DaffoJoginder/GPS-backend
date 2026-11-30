import { describe, expect, it } from "vitest";
import {
  CsvRowLimitError,
  parseCsv,
} from "../../../src/modules/passenger/csv.js";

describe("parseCsv", () => {
  it("handles quotes, escaped quotes, embedded commas and line breaks, CRLF and blank lines", () => {
    const text =
      'a,b,c\r\n"x, y","say ""hi""","two\nlines"\r\n\r\n  1 , 2 ,3\n';
    expect(parseCsv(text, 10)).toEqual([
      ["a", "b", "c"],
      ["x, y", 'say "hi"', "two\nlines"],
      ["1", "2", "3"],
    ]);
  });

  it("keeps empty cells and reads a last line without a newline", () => {
    expect(parseCsv("a,,c\n,,", 10)).toEqual([["a", "", "c"]]);
    expect(parseCsv("a,b\nc,d", 10)).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });

  it("stops as soon as the row limit is passed", () => {
    expect(() => parseCsv("a\nb\nc\n", 2)).toThrow(CsvRowLimitError);
    expect(parseCsv("a\nb\n", 2)).toHaveLength(2);
  });
});
