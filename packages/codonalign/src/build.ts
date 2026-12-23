/** `build`: threading a protein alignment back onto the nucleotides that coded for it. */

import { MultipleSeqAlignment } from "@biolibs/align";
import { pyTypeName, RuntimeError, ValueError } from "@biolibs/core";
import { CodonTable } from "@biolibs/seq";
import type { SeqRecord } from "@biolibs/seqrecord";
import { alignShiftRecs } from "./align-shift.js";
import { checkCorr } from "./check-corr.js";
import { CodonAlignment } from "./codon-alignment.js";
import { getCodonRec } from "./codon-rec.js";

/** What `build` accepts as its nucleotides: records in the alignment's own order, or records by id. */
export type NucleotideSeqs = Iterable<SeqRecord> | Map<string, SeqRecord>;

/**
 * A codon alignment from a protein alignment and the nucleotide sequences behind it.
 *
 * Proteins align far better than their genes do, so the usual way to align coding DNA is to align the
 * protein and then put the nucleotides back under it three at a time — which is what this does. Each protein
 * record is paired with a nucleotide record, the nucleotides are searched for the codons that could have
 * produced that protein, and the result is cut into a row of codons with `---` wherever the protein
 * alignment has a gap. Where the search only succeeds once a frameshift is allowed for, the rows are padded
 * until they line up again.
 *
 * The pairing is by position when the nucleotides come as a list, by id when they come as a map, and by
 * `corrDict` when one is given.
 *
 * @param proAlign - The protein alignment.
 * @param nuclSeqs - The nucleotide records, as a list in the same order or a map from id to record.
 * @param corrDict - Protein id to nucleotide id, for when the two sets of ids differ.
 * @param gapChar - The gap character.
 * @param unknown - The symbol for an unknown amino acid; accepted and kept unused, as Biopython does.
 * @param codonTable - The genetic code; the standard one by default.
 * @param completeProtein - Whether the proteins begin at a start codon.
 * @param anchorLen - How many amino acids to search for at a time when the whole protein is not found.
 * @param maxScore - How many mismatching codons to tolerate per record.
 * @returns The codon alignment.
 * @throws TypeError if `proAlign` is not a `MultipleSeqAlignment`, if `corrDict` is not a map, or if the
 *   nucleotides are neither a list nor a map — the last reported as the failure to iterate that it is.
 * @throws {@link ValueError} if there are fewer nucleotide records than protein records, if a protein id has
 *   no nucleotide of the same id, or if two nucleotide records share an id.
 * @throws {@link RuntimeError} if `corrDict` does not cover every protein record.
 * @throws An error named `SystemExit` if a protein id is missing from `corrDict`: Biopython prints the id
 *   and calls `exit(1)`, so the line is printed here too and the exit is raised rather than taken.
 * @example
 * ```ts
 * const codonAln = build(
 *   new MultipleSeqAlignment([new SeqRecord(new Seq("MSR"), "pro1"), new SeqRecord(new Seq("M-R"), "pro2")]),
 *   [new SeqRecord(new Seq("ATGTCTCGT"), "pro1"), new SeqRecord(new Seq("ATGCGT"), "pro2")],
 * );
 * codonAln.toString();  // "CodonAlignment with 2 rows and 9 columns (3 codons)\nATGTCTCGT pro1\nATG---CGT pro2"
 * ```
 */
export function build(
  proAlign: MultipleSeqAlignment,
  nuclSeqs: NucleotideSeqs,
  corrDict: Map<string, string> | null = null,
  gapChar = "-",
  unknown = "X",
  codonTable: CodonTable.CodonTable | null = null,
  completeProtein = false,
  anchorLen = 10,
  maxScore = 10,
): CodonAlignment {
  if (!(proAlign instanceof MultipleSeqAlignment)) throw new TypeError("the first argument should be a MultipleSeqAlignment object");
  const proNum = proAlign.length;
  let byId: Map<string, SeqRecord> | null = nuclSeqs instanceof Map ? nuclSeqs : null;
  let inOrder: SeqRecord[] | null = null;
  let corrMethod: 0 | 1 | 2;

  if (corrDict === null) {
    if (byId === null) {
      // An iterator has no length of its own, so Biopython runs it out into a tuple first -- which is
      // where anything that is neither a mapping nor iterable fails, and with that message.
      if (!isIterable(nuclSeqs)) throw new TypeError(`'${pyTypeName(nuclSeqs)}' object is not iterable`);
      inOrder = [...nuclSeqs];
    }
    const nuclNum = byId === null ? inOrder!.length : byId.size;
    if (proNum > nuclNum) {
      throw new ValueError(`Higher Number of SeqRecords in Protein Alignment (${proNum}) than the Number of Nucleotide SeqRecords (${nuclNum}) are found!`);
    }
    corrMethod = byId === null ? 0 : 1;
  } else {
    if (!(corrDict instanceof Map)) throw new TypeError("corr_dict should be a dict that corresponds protein id to nucleotide id!");
    if (corrDict.size < proNum) {
      throw new RuntimeError(`Number of items in corr_dict (${corrDict.size}) is less than number of protein records (${proNum})`);
    }
    if (byId === null) {
      if (!isIterable(nuclSeqs)) throw new TypeError(`'${pyTypeName(nuclSeqs)}' object is not iterable`);
      byId = new Map();
      for (const record of nuclSeqs) {
        if (byId.has(record.id!)) throw new ValueError(`Duplicate key '${record.id}'`);
        byId.set(record.id!, record);
      }
    }
    corrMethod = 2;
  }

  const proNuclPair: [SeqRecord, SeqRecord][] = [];
  if (corrMethod === 0) {
    const rows = [...proAlign];
    for (let i = 0; i < Math.min(rows.length, inOrder!.length); i++) proNuclPair.push([rows[i]!, inOrder![i]!]);
  } else if (corrMethod === 1) {
    const missing = [...proAlign].map((rec) => rec.id!).filter((id) => !byId!.has(id));
    if (missing.length > 0) {
      throw new ValueError(`Protein Record ${missing.join(", ")} cannot find a nucleotide sequence match, please check the id`);
    }
    for (const proRec of proAlign) proNuclPair.push([proRec, byId!.get(proRec.id!)!]);
  } else {
    for (const proRec of proAlign) {
      const nuclId = corrDict!.get(proRec.id!);
      if (nuclId === undefined) {
        // Biopython prints this and calls exit(1), which a library raises rather than takes.
        console.log(`Protein record (${proRec.id}) is not in corr_dict!`);
        throw Object.assign(new Error("1"), { name: "SystemExit" });
      }
      proNuclPair.push([proRec, byId!.get(nuclId)!]);
    }
  }

  const table = codonTable ?? CodonTable.genericById.get(1)!;
  const codonAln: SeqRecord[] = [];
  let shift = false;
  for (const [pro, nucl] of proNuclPair) {
    // The span this gives counts along the ungapped nucleotides.
    const corrSpan = checkCorr(pro, nucl, gapChar, table, completeProtein, anchorLen);
    codonAln.push(getCodonRec(pro, nucl, corrSpan, gapChar, table, completeProtein, maxScore));
    if (corrSpan.mode === 2) shift = true;
  }
  return new CodonAlignment(shift ? alignShiftRecs(codonAln) : codonAln);
}

/** Whether a value can be iterated, which is how Biopython tells a list of records from anything else. */
const isIterable = (x: unknown): x is Iterable<SeqRecord> =>
  x !== null && x !== undefined && typeof (x as { [Symbol.iterator]?: unknown })[Symbol.iterator] === "function";
