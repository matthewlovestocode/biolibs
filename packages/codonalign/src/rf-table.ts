/** Reading-frame tables: a codon's position in a sequence, and the int/float distinction Python draws in one. */

import { PyFloat } from "@biolibs/core";

/**
 * One entry of a reading-frame table.
 *
 * Biopython stores two kinds of position in the same list. An `int` is a real codon, at that offset in the
 * sequence; a `float` of the same whole value is a gap standing where a codon would be, which
 * {@link CodonSeq.translate} renders as `-` instead of an amino acid. JavaScript has one number type, so the
 * float is carried as a {@link PyFloat} wrapper, the marker `@biolibs/core` keeps for exactly this.
 */
export type RfPos = number | PyFloat;

/**
 * The number an entry stands for, whichever kind it is.
 *
 * @param p - The entry. @returns Its value.
 */
export const rfNumber = (p: RfPos): number => (p instanceof PyFloat ? p.value : p);

/**
 * Whether an entry is one of Biopython's floats, i.e. a gap rather than a codon.
 *
 * @param p - The entry. @returns True for a float.
 */
export const isRfFloat = (p: RfPos): boolean => p instanceof PyFloat;

/**
 * An entry's value, for a caller that needs an integer position and has already decided that gaps count.
 *
 * Python writes `int(k)` for this, which truncates; the values here are whole, so it only drops the marker.
 *
 * @param p - The entry. @returns Its value as an integer.
 */
export const rfInt = (p: RfPos): number => Math.trunc(rfNumber(p));
