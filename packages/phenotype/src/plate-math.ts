/**
 * Adding and subtracting plates, and taking a control well off the rest, as `PlateRecord`'s operators do.
 */
import { ValueError } from "@biolibs/core";
import { PlateRecord } from "./plate-record.js";
import type { WellRecord } from "./well-record.js";

/**
 * Combine two plates well by well.
 *
 * @param left - The plate whose id the result takes. @param right - The other plate.
 * @param op - What to do with two wells of the same name.
 * @returns The new plate.
 * @throws {@link TypeError} if `right` is not a plate, {@link ValueError} if the two hold different
 * wells — both with upstream's wording.
 */
export function combinePlates(
  left: PlateRecord, right: PlateRecord, op: (a: WellRecord, b: WellRecord) => WellRecord,
): PlateRecord {
  if (!(right instanceof PlateRecord)) throw new TypeError("Expecting a PlateRecord object");
  const mine = new Set([...left].map((w) => w.id));
  const theirs = new Set([...right].map((w) => w.id));
  if (mine.size !== theirs.size || [...mine].some((id) => !theirs.has(id))) {
    throw new ValueError("The two plates have different wells");
  }
  return new PlateRecord(left.id, [...left].map((w) => op(w, right.get(w.id))));
}

/**
 * Subtract one well from the others.
 *
 * Many plates have a negative control, and the signal worth looking at is what a well shows above it.
 *
 * @param plate - The plate. @param control - The control well's identifier.
 * @param wells - Which wells to subtract it from; all of them where none are named.
 * @returns The new plate, with the wells that were left out copied across unchanged.
 * @throws {@link ValueError} if the control, or any named well, is not on the plate.
 */
export function subtractControlWell(
  plate: PlateRecord, control: string, wells?: Iterable<string>,
): PlateRecord {
  if (!plate.has(control)) throw new ValueError("Control well not present in plate");
  const wcontrol = plate.get(control);
  const chosen = new Set(wells ?? plate.wells.keys());
  if ([...chosen].some((w) => !plate.has(w))) {
    throw new ValueError("Some wells to be subtracted are not present");
  }
  return new PlateRecord(plate.id, [...plate].map((w) => (chosen.has(w.id) ? w.subtract(wcontrol) : w)));
}
