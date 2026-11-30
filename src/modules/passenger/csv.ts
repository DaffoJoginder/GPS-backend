// A small RFC 4180 CSV reader: quoted fields, "" escapes, commas and line
// breaks inside quotes, CRLF or LF. The old importer split on "," and so
// broke on any quoted comma. Input size is capped before it gets here.

export class CsvRowLimitError extends Error {}

/**
 * Parses `text` into rows of trimmed cells, skipping blank lines. Throws
 * CsvRowLimitError as soon as more than `maxRows` rows (header included)
 * are found, so an oversized file isn't fully materialised.
 */
export function parseCsv(text: string, maxRows: number): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let i = 0;

  const endCell = () => {
    row.push(cell.trim());
    cell = "";
  };
  const endRow = () => {
    endCell();
    if (row.some((c) => c !== "")) {
      rows.push(row);
      if (rows.length > maxRows) throw new CsvRowLimitError();
    }
    row = [];
  };

  while (i < text.length) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        quoted = false;
      } else {
        cell += ch;
      }
      i += 1;
      continue;
    }
    if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      endCell();
    } else if (ch === "\n" || ch === "\r") {
      endRow();
      if (ch === "\r" && text[i + 1] === "\n") i += 1;
    } else {
      cell += ch;
    }
    i += 1;
  }
  if (cell !== "" || row.length > 0) endRow();
  return rows;
}
