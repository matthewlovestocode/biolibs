/**
 * Python's `csv.reader(handle, delimiter=",", quotechar='"')`, which the PM CSV parser reads through.
 *
 * Only the dialect `Bio.phenotype` asks for is implemented, but that dialect's details matter: a field
 * is quoted or it is not, a doubled quote inside a quoted field is one quote, a line break inside quotes
 * belongs to the field, and a row of one empty field is what a blank line gives.
 */

/**
 * Split CSV text into rows of fields.
 *
 * @param text - The whole file.
 * @returns One array of fields per row.
 */
export function csvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let started = false;
  let i = 0;

  /** End the field being read and put it in the row. */
  const endField = (): void => {
    row.push(field);
    field = "";
    started = false;
  };

  /** End the row and start the next one. */
  const endRow = (): void => {
    endField();
    rows.push(row);
    row = [];
  };

  while (i < text.length) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }
    if (ch === '"' && !started) {
      quoted = true;
      started = true;
      i += 1;
      continue;
    }
    if (ch === ",") {
      endField();
      i += 1;
      continue;
    }
    if (ch === "\r" || ch === "\n") {
      endRow();
      // A CRLF ends one row, not two.
      i += ch === "\r" && text[i + 1] === "\n" ? 2 : 1;
      continue;
    }
    field += ch;
    started = true;
    i += 1;
  }
  // A file that does not end in a newline still ends its last row; one that does has nothing left over.
  if (field !== "" || row.length > 0) endRow();
  return rows;
}
