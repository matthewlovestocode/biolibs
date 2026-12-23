/**
 * The PM CSV parser: `Bio.phenotype.phen_micro.CsvIterator`.
 *
 * A PM CSV file is what the machine writes. It is a sequence of blocks, each introduced by a `Data File`
 * line, then a handful of metadata lines, then an `Hour` header naming the wells and one row per reading.
 * Each header is recognised by its text appearing anywhere in the first field, which is how upstream
 * recognises them, so a field that merely contains `Hour` is a header here too.
 */
import { AttributeError, KeyError, pyFloat } from "@biolibs/core";
import { csvRows } from "./csv-reader.js";
import { CSV_DATA, PLATE } from "./json-iterator.js";
import { normalizePlateId } from "./plate-id.js";
import { PlateRecord, type Qualifiers } from "./plate-record.js";
import { WellRecord } from "./well-record.js";

/** The line that starts a plate's block. */
const DATA_FILE = "Data File";

/** The metadata lines, each copied into the `csv_data` block under its own name. */
const METADATA = [
  "Strain Type", "Sample Number", "Strain Number", "Strain Name", "Other", "File", "Position",
  "Setup Time",
] as const;

/** The line that names the wells. */
const HOUR = "Hour";

/**
 * Read PM CSV text into plates.
 *
 * @param text - The file's text.
 * @returns The plates, one per `Data File` block that named a plate.
 * @throws {@link KeyError} if a reading row has more columns than the header named.
 */
export function* csvIterator(text: string): IterableIterator<PlateRecord> {
  let plate: PlateRecord | null = null;
  let data = false;
  // One metadata object for the whole file, as upstream keeps: every plate it yields is given this same
  // object, so a later block's metadata is visible on an earlier block's plate once parsing moves on.
  const qualifiers: Qualifiers = {};
  let idx = new Map<number, string>();
  let wells = new Map<string, Map<number, number>>();

  for (const line of csvRows(text)) {
    if (line.length < 2) continue;
    const head = (line[0] ?? "").trim();
    const value = (line[1] ?? "").trim();
    /**
     * The `csv_data` block, which only exists once a `Data File` line has started a plate: asking for it
     * before then raises, as upstream's dictionary lookup does.
     */
    const block = (): Record<string, unknown> => {
      const found = qualifiers[CSV_DATA];
      if (found === undefined) throw new KeyError(CSV_DATA);
      return found as Record<string, unknown>;
    };

    if (head.includes(DATA_FILE)) {
      if (plate !== null) {
        // The name on this line belongs to the block that is starting, but upstream files it under the
        // block that is ending, and then hands the shared metadata object to it.
        block()[DATA_FILE] = value;
        yield buildPlate(plate, wells, qualifiers);
      }
      plate = new PlateRecord(null);
      data = false;
      qualifiers[CSV_DATA] = {};
      idx = new Map();
      wells = new Map();
    } else if (head.includes(PLATE)) {
      // This branch has no guard upstream: a plate line before any data-file line reaches for a block
      // that is not there, and then for the id of a plate that is not there.
      block()[PLATE] = value;
      const plateID = normalizePlateId(value);
      if (plate === null) throw new AttributeError("'NoneType' object has no attribute 'id'");
      plate.id = plateID;
    } else if (METADATA.some((key) => head.includes(key))) {
      if (plate === null) continue;
      block()[METADATA.find((key) => head.includes(key))!] = value;
    } else if (head.includes(HOUR)) {
      if (plate === null) continue;
      data = true;
      for (let i = 1; i < line.length; i++) {
        const name = line[i] ?? "";
        if (name === "") continue;
        wells.set(name.trim(), new Map());
        idx.set(i, name.trim());
      }
    } else if (data) {
      if (plate === null) continue;
      // A row whose first field is not a number is skipped, which is how badly formatted files survive.
      let time: number;
      try {
        time = pyFloat(line[0] ?? "");
      } catch {
        continue;
      }
      for (let i = 1; i < line.length; i++) {
        let signal: number;
        try {
          signal = pyFloat(line[i] ?? "");
        } catch {
          continue;
        }
        const well = idx.get(i);
        if (well === undefined) throw new KeyError(String(i));
        wells.get(well)!.set(time, signal);
      }
    }
  }

  if (plate !== null && plate.id !== null) yield buildPlate(plate, wells, qualifiers);
}

/**
 * Turn the block that has just ended into a plate.
 *
 * Upstream builds a fresh plate from the id it collected, fills it with wells and attaches the metadata,
 * which is what this does; the plate it was accumulating into is thrown away.
 *
 * @param plate - The plate carrying the id. @param wells - The signals by well.
 * @param qualifiers - The file's metadata object.
 * @returns The plate to yield.
 */
function buildPlate(
  plate: PlateRecord, wells: Map<string, Map<number, number>>, qualifiers: Qualifiers,
): PlateRecord {
  const out = new PlateRecord(plate.id);
  for (const [k, signals] of wells) out.set(k, new WellRecord(k, out, signals));
  out.qualifiers = qualifiers;
  return out;
}
