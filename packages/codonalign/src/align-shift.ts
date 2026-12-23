/** `alignShiftRecs`: padding frameshifted rows with gaps until their codons line up again. */

import { IndexError, PyFloat, RuntimeError, ValueError } from "@biolibs/core";
import type { SeqRecord } from "@biolibs/seqrecord";
import { CodonSeq } from "./codon-seq.js";
import { isRfFloat, rfInt, rfNumber, type RfPos } from "./rf-table.js";

/** `list.index(k)` over reading-frame positions, where Python's `3 == 3.0` makes the kinds interchangeable. */
const indexOfRf = (table: readonly RfPos[], k: RfPos): number => {
  const want = rfNumber(k);
  const at = table.findIndex((v) => rfNumber(v) === want);
  if (at === -1) throw new ValueError(`${want} is not in list`);
  return at;
};

/** A position moved along by a whole number of letters, keeping Python's int-or-float distinction. */
const shiftBy = (v: RfPos, by: number): RfPos => (isRfFloat(v) ? new PyFloat(rfNumber(v) + by) : rfNumber(v) + by);

/**
 * The next real codon at or after a position, and how many entries along it is.
 *
 * @param k - Where to start. @param table - The gap-aware reading-frame table.
 * @returns The position and the offset. @throws {@link IndexError} if no codon follows.
 */
function findNextInt(k: RfPos, table: readonly RfPos[]): [RfPos, number] {
  const idx = indexOfRf(table, k);
  for (let p = 0; ; p++) {
    if (idx + p >= table.length) throw new IndexError("list index out of range");
    if (!isRfFloat(table[idx + p]!)) return [table[idx + p]!, p];
  }
}

/**
 * Make the rows of a frameshifted alignment the same shape.
 *
 * {@link getCodonRec} gives each row its own reading frame, which is the point of the exercise but leaves the
 * rows out of step: where one row carries a shift the others do not, its codons sit a letter or two along
 * from theirs. This walks the rows together, column by column, and inserts gaps wherever a row needs them
 * to bring its next codon back under the others.
 *
 * The records are edited in place, as Biopython edits them.
 *
 * @param recs - The rows, each holding a `CodonSeq`.
 * @returns The same records.
 * @throws {@link RuntimeError} if the rows do not hold the same number of alignable codons.
 */
export function alignShiftRecs(recs: SeqRecord[]): SeqRecord[] {
  const seqOf = (rec: SeqRecord): CodonSeq => rec.seq as unknown as CodonSeq;
  const fullRfTableLst: RfPos[][] = recs.map((rec) => seqOf(rec).getFullRfTable());
  const rfNum = recs.map((rec) => {
    let n = 0;
    for (const i of seqOf(rec).getFullRfTable()) {
      if (!isRfFloat(i)) n += 1;
      else if (seqOf(rec).get({ start: rfInt(i), stop: rfInt(i) + 3 }).toString() === "---") n += 1;
    }
    return n;
  });
  if (new Set(rfNum).size !== 1) throw new RuntimeError("Number of alignable codons unequal in given records");

  let i = 0;
  const recNum = recs.length;
  // `gapNum` is carried between the two loops below, and between rounds, exactly as Biopython carries it.
  let gapNum = 0;
  for (;;) {
    const addLst: [number, number][] = [];
    if (fullRfTableLst.some((table) => i >= table.length)) break;
    const colRfLst = fullRfTableLst.map((table) => table[i]!);
    for (let j = 0; j < colRfLst.length; j++) {
      const k = colRfLst[j]!;
      addLst.push([j, rfInt(k)]);
      if (isRfFloat(k) && seqOf(recs[j]!).get({ start: rfInt(k), stop: rfInt(k) + 3 }).toString() !== "---") {
        // This row has a shift here rather than a gap: find its next real codon and pad up to it.
        const [m, p] = findNextInt(k, fullRfTableLst[j]!);
        const over = pyMod(rfNumber(m) - rfNumber(k), 3);
        gapNum = over !== 0 ? 3 - over : 0;
        if (gapNum !== 0) {
          const gaps = "-".repeat(Math.trunc(gapNum));
          const text = seqOf(recs[j]!).toString();
          const seq = new CodonSeq().add(text.slice(0, rfInt(k)) + gaps + text.slice(rfInt(k)));
          const table = fullRfTableLst[j]!;
          const bp = indexOfRf(table, k);
          fullRfTableLst[j] = [...table.slice(0, bp), ...table.slice(bp + 1).map((v) => shiftBy(v, Math.trunc(gapNum)))];
          recs[j]!.seq = seq as never;
        }
        addLst.pop();
        gapNum += rfNumber(m) - rfNumber(k);
        i += p - 1;
      }
    }
    if (addLst.length !== recNum) {
      // At least one row was padded, so every other row takes the same number of gaps at this column.
      for (const [j, k] of addLst) {
        const gaps = "-".repeat(Math.trunc(gapNum));
        const text = seqOf(recs[j]!).toString();
        const seq = new CodonSeq().add(text.slice(0, k) + gaps + text.slice(k));
        const table = fullRfTableLst[j]!;
        const bp = indexOfRf(table, k);
        const interRf: RfPos[] = [];
        for (let t = 0; t < gaps.length; t += 3) interRf.push(new PyFloat(k + t + 3));
        fullRfTableLst[j] = [...table.slice(0, bp), ...interRf, ...table.slice(bp).map((v) => shiftBy(v, Math.trunc(gapNum)))];
        recs[j]!.seq = seq as never;
      }
    }
    i += 1;
  }
  return recs;
}

/** Python's `%`, whose result takes the sign of the divisor. */
const pyMod = (a: number, b: number): number => ((a % b) + b) % b;
