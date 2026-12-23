/**
 * {@link PlateRecord}: every well of one Phenotype Microarray plate, with the metadata the file carried.
 *
 * The wells are held by identifier, and the row letters and column numbers are derived from those
 * identifiers rather than assumed, so a plate of any shape — including the odd one a damaged file
 * produces — indexes the way upstream's does.
 */
import { KeyError, ValueError } from "@biolibs/core";
import { registerPlateClass } from "./empty-plate.js";
import { plateIndex } from "./plate-index.js";
import { combinePlates, subtractControlWell } from "./plate-math.js";
import type { Slice } from "./slice.js";
import { WellRecord } from "./well-record.js";

/** The metadata a plate carries: the `csv_data` block of a PM file, and anything else that was in it. */
export type Qualifiers = Record<string, unknown>;

/**
 * One plate: its identifier, its metadata and its wells.
 *
 * @example
 * ```ts
 * const plate = new PlateRecord("PM01", [wellA01, wellA02]);
 * plate.get("A01");        // the well
 * plate.get(0);            // row A, as a plate of its own
 * plate.get({}, 1);        // column 2, as a plate
 * plate.get(0, 1);         // the well at row A, column 2
 * ```
 */
export class PlateRecord {
  /** The plate identifier, `PM01` and so on, or null for a plate that has not been named yet. */
  id: string | null;

  /** The metadata, as the parsers filled it in. */
  qualifiers: Qualifiers = {};

  /** The wells by identifier, in the order they were added. */
  readonly wells = new Map<string, WellRecord>();

  /** The row letters present, sorted; the indexing in `plate-index.ts` reads them. */
  rows: string[] = [];

  /** The column identifiers present — everything after the first character — sorted; likewise. */
  columns: string[] = [];

  /**
   * @param plateid - The identifier, or null.
   * @param wells - The wells to start with.
   * @throws {@link ValueError} if one of them is not a {@link WellRecord}.
   * @throws {TypeError} if the wells cannot be iterated, which is what upstream reports when its own
   * loop raises one.
   */
  constructor(plateid: string | null, wells?: Iterable<WellRecord>) {
    this.id = plateid;
    if (wells !== undefined && wells !== null && typeof (wells as Iterable<WellRecord>)[Symbol.iterator] !== "function") {
      throw new TypeError("You must provide an iterator-like object containing the single wells");
    }
    for (const w of wells ?? []) {
      isWell(w);
      this.set(w.id, w);
    }
    this.update();
  }

  /** Recompute the row and column identifiers after the wells changed. */
  private update(): void {
    this.rows = [...new Set([...this.wells.keys()].map((x) => x[0] ?? ""))].sort();
    this.columns = [...new Set([...this.wells.keys()].map((x) => x.slice(1)))].sort();
  }

  /** How many wells the plate holds. */
  get size(): number {
    return this.wells.size;
  }

  /** The wells, ordered by identifier, so that a plate can be iterated over. */
  *[Symbol.iterator](): IterableIterator<WellRecord> {
    for (const id of [...this.wells.keys()].sort()) yield this.wells.get(id)!;
  }

  /** Whether a well identifier is on the plate. */
  has(wellid: string): boolean {
    return this.wells.has(wellid);
  }

  /**
   * Add or replace a well.
   *
   * @param key - The well identifier. @param value - The well.
   * @throws {@link ValueError} if the well is not a {@link WellRecord}, or its id is not `key`.
   */
  set(key: string, value: WellRecord): void {
    if (typeof key !== "string") throw new ValueError("Well identifier should be string-like");
    isWell(value);
    if (value.id !== key) {
      // Upstream's message formats the *types* of the two, not the values; kept as it is.
      throw new ValueError(
        `WellRecord ID and provided key are different (got '${typeRepr(value.id)}' and '${typeRepr(key)}')`,
      );
    }
    this.wells.set(key, value);
    this.update();
  }

  /**
   * Remove a well.
   *
   * @param key - Its identifier.
   * @throws {@link ValueError} if `key` is not a string, {@link KeyError} if no such well is present.
   */
  delete(key: string): void {
    if (typeof key !== "string") throw new ValueError("Well identifier should be string-like");
    if (!this.wells.has(key)) throw new KeyError(key);
    this.wells.delete(key);
    this.update();
  }

  /**
   * Part of the plate, indexed as NumPy indexes a matrix.
   *
   * - a well identifier gives that well;
   * - an integer or a slice gives those rows as a plate;
   * - two integers give one well; an integer and a slice give that row or column as a plate;
   * - two slices give a sub-plate.
   *
   * @param index - The well identifier, the row, or the rows.
   * @param col - The column or columns, where the first argument is a row.
   * @returns The well or the sub-plate.
   * @throws {@link KeyError} for an unknown well identifier, {@link IndexError} for a row or column
   * that is not there, with upstream's messages.
   */
  get(index: string): WellRecord;
  get(index: number | Slice): PlateRecord;
  get(index: number, col: number): WellRecord;
  get(index: number | Slice, col: number | Slice): PlateRecord;
  get(index: string | number | Slice, col?: number | Slice): WellRecord | PlateRecord {
    return plateIndex(this, index, col);
  }

  /**
   * The wells of one row.
   *
   * @param row - The row letter; a number is read as its text, as Python's `str()` reads it.
   * @returns The wells, ordered by identifier.
   * @throws {@link ValueError} if the identifier is longer than one character.
   */
  *getRow(row: string | number): IterableIterator<WellRecord> {
    const letter = String(row);
    if (letter.length > 1) throw new ValueError("Row identifier must be of maximum one letter");
    for (const id of [...this.wells.keys()].filter((x) => x.startsWith(letter)).sort()) {
      yield this.wells.get(id)!;
    }
  }

  /**
   * The wells of one column.
   *
   * @param column - The column number; a string is read as one, as Python's `int()` reads it.
   * @returns The wells, ordered by identifier.
   * @throws {@link ValueError} if it is not a number.
   */
  *getColumn(column: number | string): IterableIterator<WellRecord> {
    const n = typeof column === "number" ? Math.trunc(column) : Number.parseInt(column, 10);
    if (!Number.isFinite(n)) throw new ValueError("Column identifier should be a number");
    // A 96-well plate numbers its columns in two digits.
    const suffix = String(Math.abs(n)).padStart(2, "0");
    const tail = n < 0 ? `-${suffix}` : suffix;
    for (const id of [...this.wells.keys()].filter((x) => x.endsWith(tail)).sort()) {
      yield this.wells.get(id)!;
    }
  }

  /**
   * Add another plate's signals to this one's, well by well.
   *
   * @param plate - The other plate, which must hold the same wells.
   * @returns A new plate with this one's id.
   * @throws {@link TypeError} if `plate` is not a plate, {@link ValueError} if the wells differ.
   */
  add(plate: PlateRecord): PlateRecord {
    return combinePlates(this, plate, (a, b) => a.add(b));
  }

  /**
   * Subtract another plate's signals from this one's, well by well.
   *
   * @param plate - The other plate, which must hold the same wells.
   * @returns A new plate with this one's id.
   * @throws {@link TypeError} if `plate` is not a plate, {@link ValueError} if the wells differ.
   */
  subtract(plate: PlateRecord): PlateRecord {
    return combinePlates(this, plate, (a, b) => a.subtract(b));
  }

  /**
   * Subtract a control well from the plate's wells.
   *
   * @param control - The control well's identifier; `A01` by default.
   * @param wells - Which wells to subtract it from; all of them by default.
   * @returns A new plate with this one's id.
   * @throws {@link ValueError} if the control, or any named well, is not on the plate.
   */
  subtractControl(control = "A01", wells?: Iterable<string>): PlateRecord {
    return subtractControlWell(this, control, wells);
  }

  /** A truncated view of the wells, as Python's `repr` writes it. */
  toRepr(): string {
    const ids = [...this.wells.keys()].sort();
    const shown = (id: string): string => `WellRecord['${id}']`;
    if (ids.length > 4) {
      return `PlateRecord('${ids.slice(0, 3).map(shown).join(", ")}, ..., ${shown(ids[ids.length - 1]!)}')`;
    }
    return `PlateRecord(${ids.map(shown).join(", ")})`;
  }

  /** A human-readable summary, as `print(plate)` writes it. */
  toString(): string {
    const lines: string[] = [];
    if (this.id) lines.push(`Plate ID: ${this.id}`);
    lines.push(`Well: ${this.size}`);
    // The row is the first character of a well id and the column the next two, as a 96-well plate has it.
    lines.push(`Rows: ${new Set([...this].map((w) => w.id[0] ?? "")).size}`);
    lines.push(`Columns: ${new Set([...this].map((w) => w.id.slice(1, 3))).size}`);
    lines.push(this.toRepr());
    return lines.join("\n");
  }

  /**
   * Whether two plates hold equal wells.
   *
   * @param other - The other plate, or anything else, which is never equal.
   * @returns Whether they are equal.
   */
  equals(other: unknown): boolean {
    if (!(other instanceof PlateRecord)) return false;
    if (this.wells.size !== other.wells.size) return false;
    for (const [id, well] of this.wells) {
      const mate = other.wells.get(id);
      if (mate === undefined || !well.equals(mate)) return false;
    }
    return true;
  }
}

/**
 * Check that a value is a well, as upstream's `_is_well` does.
 *
 * @param obj - The value.
 * @throws {@link ValueError} naming the type that was given instead.
 */
function isWell(obj: unknown): asserts obj is WellRecord {
  if (!(obj instanceof WellRecord)) {
    throw new ValueError(`A WellRecord type object is needed as value (got ${typeRepr(obj)})`);
  }
}

/** Python's `type(x)` as `repr` writes it, for the message above. */
const typeRepr = (x: unknown): string => `<class '${typeName(x)}'>`;

/** The Python name of a value's type, for the two messages that report one. */
function typeName(x: unknown): string {
  if (x === null) return "NoneType";
  switch (typeof x) {
    case "string": return "str";
    case "number": return Number.isInteger(x) ? "int" : "float";
    case "boolean": return "bool";
    case "undefined": return "NoneType";
    default: return x instanceof WellRecord ? "WellRecord" : (x as object).constructor.name;
  }
}

// Let a plate-less well build its empty plate without a cycle at load time.
registerPlateClass(PlateRecord);
