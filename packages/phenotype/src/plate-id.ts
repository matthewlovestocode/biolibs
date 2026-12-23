/**
 * The plate identifier a PM file carries, normalized as `Bio.phenotype` normalizes it.
 *
 * Both parsers do the same thing with it, down to the warnings, so it is written once here.
 */
import { warn } from "@biolibs/core";

/** The prefix an ordinary plate identifier starts with. */
export const PLATES_PREFIX = "PM";

/** The prefix a mammalian plate identifier starts with. */
export const PLATES_PREFIX_MAMMALIAN = "PM-M";

/**
 * Normalize a plate identifier, warning where it is not one of the standard forms.
 *
 * A standard identifier is the prefix and a number, and is rewritten with the number in two digits, as
 * the opm library writes it: `PM1` becomes `PM01`. Anything else is passed through with a
 * `BiopythonParserWarning`, and a negative number is made positive — with a plain `UserWarning`, which
 * is upstream's own inconsistency and is kept.
 *
 * @param plateID - The identifier as the file gave it.
 * @returns The identifier to use.
 */
export function normalizePlateId(plateID: string): string {
  if (!plateID.startsWith(PLATES_PREFIX) && !plateID.startsWith(PLATES_PREFIX_MAMMALIAN)) {
    warn(`Non-standard plate ID found (${plateID})`, "BiopythonParserWarning");
    return plateID;
  }

  // Strip the prefix, then trailing characters until what is left is a number, as opm does.
  const mammalian = plateID.startsWith(PLATES_PREFIX_MAMMALIAN);
  let pID = plateID.slice((mammalian ? PLATES_PREFIX_MAMMALIAN : PLATES_PREFIX).length);
  while (pID.length > 0 && !isInteger(pID)) pID = pID.slice(0, -1);

  if (pID.length === 0) {
    warn(`Non-standard plate ID found (${plateID})`, "BiopythonParserWarning");
    return plateID;
  }
  const n = Number.parseInt(pID, 10);
  if (n < 0) {
    warn(`Non-standard plate ID found (${plateID}), using ${PLATES_PREFIX}${Math.abs(n)}`, "UserWarning");
    return PLATES_PREFIX + String(Math.abs(n));
  }
  const two = String(n).padStart(2, "0");
  return mammalian ? PLATES_PREFIX_MAMMALIAN + two : PLATES_PREFIX + two;
}

/**
 * Whether Python's `int()` would read this text as a whole number.
 *
 * @param text - The text. @returns Whether it is an integer literal, sign and all.
 */
function isInteger(text: string): boolean {
  return /^[+-]?\d+$/u.test(text.trim());
}
