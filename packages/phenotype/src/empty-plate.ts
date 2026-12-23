/**
 * The empty plate a {@link WellRecord} gets when it was built without one.
 *
 * A well holds a plate and a plate holds its wells, so one of the two directions has to be resolved
 * after load rather than during it. This is that direction: `plate-record.ts` registers its class here
 * as it loads, and `well-record.ts` reads it only when a well is actually asked for its plate, which
 * keeps the import graph acyclic at load time as the repository requires.
 */
import type { PlateRecord } from "./plate-record.js";

/** The registered class, set by `plate-record.ts`. */
let plateClass: (new (id: string | null) => PlateRecord) | null = null;

/**
 * Register the plate class.
 *
 * @param cls - The {@link PlateRecord} class.
 */
export function registerPlateClass(cls: new (id: string | null) => PlateRecord): void {
  plateClass = cls;
}

/**
 * Build the empty plate, `PlateRecord(None)`, that a plate-less well reports.
 *
 * @returns A new empty plate.
 * @throws {@link Error} if `plate-record.ts` has not been loaded, which importing this package does.
 */
export function makeEmptyPlate(): PlateRecord {
  if (plateClass === null) {
    throw new Error("PlateRecord has not been loaded: import @biolibs/phenotype, not this file alone");
  }
  return new plateClass(null);
}
