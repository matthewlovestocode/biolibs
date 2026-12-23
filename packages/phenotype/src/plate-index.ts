/**
 * The matrix-style indexing of a plate: `plate["A01"]`, `plate[0]`, `plate[1:5]`, `plate[3, 4]` and the
 * slice combinations, as `PlateRecord.__getitem__` implements them.
 *
 * It is a module of its own because it is the longest single piece of the record, and because it works
 * from the row and column identifiers, which are derived from the well names rather than given.
 */
import { IndexError, KeyError } from "@biolibs/core";
import type { PlateRecord } from "./plate-record.js";
import { type Slice, sliceList } from "./slice.js";
import type { WellRecord } from "./well-record.js";

/**
 * Part of a plate.
 *
 * @param plate - The plate. @param index - A well identifier, a row index, or a slice of rows.
 * @param col - The column index or slice, where there is one.
 * @returns One well, or a plate of the wells that were asked for.
 * @throws {@link KeyError} for an unknown well, {@link IndexError} for a row or column that is not
 * there, and a `TypeError` for an index of a shape upstream rejects.
 */
export function plateIndex(
  plate: PlateRecord, index: string | number | Slice, col?: number | Slice,
): WellRecord | PlateRecord {
  if (col === undefined) {
    if (typeof index === "string") {
      const well = plate.wells.get(index);
      if (well === undefined) throw new KeyError(`Well ${index} not found!`);
      return well;
    }
    if (typeof index === "number") {
      const row = rowAt(plate, index);
      return subPlate(plate, (w) => w.id.startsWith(row));
    }
    const rows = sliceList(plate.rows, index);
    return subPlate(plate, (w) => rows.includes(w.id[0] ?? ""));
  }

  if (typeof index === "string") throw new TypeError("Invalid index type.");

  if (typeof index === "number" && typeof col === "number") {
    const row = rowAt(plate, index);
    const column = columnAt(plate, col, "Column");
    return plate.wells.get(row + column)!;
  }
  if (typeof index === "number") {
    const row = rowAt(plate, index);
    const cols = sliceList(plate.columns, col as Slice);
    return subPlate(plate, (w) => w.id.startsWith(row) && cols.includes(w.id.slice(1)));
  }
  if (typeof col === "number") {
    // Upstream reads the column before the rows in this one case, and spells its error "Columns".
    const column = columnAt(plate, col, "Columns");
    const rows = sliceList(plate.rows, index);
    return subPlate(plate, (w) => w.id.endsWith(column) && rows.includes(w.id[0] ?? ""));
  }
  const rows = sliceList(plate.rows, index);
  const cols = sliceList(plate.columns, col);
  return subPlate(plate, (w) => rows.includes(w.id[0] ?? "") && cols.includes(w.id.slice(1)));
}

/**
 * A plate of the wells that pass a test, in the original plate's own well order.
 *
 * @param plate - The plate. @param keep - The test. @returns The new plate, with the same id.
 */
function subPlate(plate: PlateRecord, keep: (well: WellRecord) => boolean): PlateRecord {
  const cls = plate.constructor as new (id: string | null, wells: Iterable<WellRecord>) => PlateRecord;
  return new cls(plate.id, [...plate.wells.values()].filter(keep));
}

/**
 * The row letter at an index, Python-style.
 *
 * @param plate - The plate. @param index - The index; negative counts from the end.
 * @returns The letter.
 * @throws {@link IndexError} if there is no such row.
 */
function rowAt(plate: PlateRecord, index: number): string {
  const i = index < 0 ? index + plate.rows.length : index;
  if (i < 0 || i >= plate.rows.length) throw new IndexError(`Row ${index} not found!`);
  return plate.rows[i]!;
}

/**
 * The column identifier at an index, Python-style.
 *
 * @param plate - The plate. @param index - The index; negative counts from the end.
 * @param label - `Column` or `Columns`, since upstream words the two cases differently.
 * @returns The identifier.
 * @throws {@link IndexError} if there is no such column.
 */
function columnAt(plate: PlateRecord, index: number, label: "Column" | "Columns"): string {
  const i = index < 0 ? index + plate.columns.length : index;
  if (i < 0 || i >= plate.columns.length) throw new IndexError(`${label} ${index} not found!`);
  return plate.columns[i]!;
}
