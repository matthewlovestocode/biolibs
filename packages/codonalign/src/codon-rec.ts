/** `getCodonRec`: cutting the nucleotides into the codons a protein alignment's columns ask for. */

import { RuntimeError, UnboundLocalError, ValueError, warn } from "@biolibs/core";
import { CodonTable, Seq } from "@biolibs/seq";
import { SeqRecord } from "@biolibs/seqrecord";
import { codons2re } from "./aa-regex.js";
import type { CorrSpan } from "./check-corr.js";
import { CodonSeq } from "./codon-seq.js";

/**
 * One row of a codon alignment: the nucleotides cut up to follow the protein, gaps and all.
 *
 * Every amino acid of the protein takes three nucleotides, and every gap in the protein takes `---`, so the
 * row comes out as long as the protein alignment is wide. Where a codon does not in fact translate to the
 * amino acid above it, a warning is given and a tolerance counts down; running the tolerance out is an
 * error, so that a pairing that is wrong throughout does not quietly produce an alignment.
 *
 * For a frameshifted match the reading frame is worked out from where the pattern's shift groups landed,
 * and codons that lost bases are padded with gaps so that the row still lines up.
 *
 * @param pro - The protein record, as it appears in the alignment.
 * @param nucl - The nucleotide record.
 * @param spanMode - What `checkCorr` found.
 * @param gapChar - The gap character.
 * @param codonTable - The genetic code.
 * @param completeProtein - Whether the first codon should be a start codon.
 * @param maxScore - How many mismatches to tolerate.
 * @returns A record holding the codon sequence, under the nucleotide record's id.
 * @throws {@link ValueError} if the protein's length and the span's do not agree.
 * @throws {@link RuntimeError} once the tolerance is used up.
 * @throws {@link UnboundLocalError} where a frameshifted row needs a backward shift's width that Biopython's
 *   own loop never set, because no backward shift was seen.
 */
export function getCodonRec(
  pro: SeqRecord,
  nucl: SeqRecord,
  spanMode: CorrSpan,
  gapChar: string,
  codonTable: CodonTable.CodonTable,
  completeProtein = false,
  maxScore = 10,
): SeqRecord {
  const nuclSeq = nucl.seq!.replace(gapChar, "") as Seq;
  const span = spanMode.span;
  const proText = pro.seq!.toString();
  let score = maxScore;

  if (spanMode.mode === 0 || spanMode.mode === 1) {
    if (proText.split(gapChar).join("").length * 3 !== span[1] - span[0]) {
      throw new ValueError(`Protein Record ${pro.id} and Nucleotide Record ${nucl.id} do not match!`);
    }
    let aaNum = 0;
    let codonSeq = new CodonSeq();
    for (const aa of proText) {
      if (aa === "-") {
        codonSeq = codonSeq.add("---");
      } else if (completeProtein && aaNum === 0) {
        const thisCodon = nuclSeq.get({ start: span[0], stop: span[0] + 3 });
        if (!new RegExp(codons2re(codonTable.startCodons)).exec(thisCodon.upper().toString())) {
          warn(`start codon of ${pro.id} (${aa} ${aaNum}) does not correspond to ${nucl.id} (${thisCodon})`, "BiopythonWarning");
          score -= 1;
        }
        if (score === 0) throw new RuntimeError(`max_score reached for ${nucl.id}! Please raise up the tolerance to get an alignment in anyway`);
        codonSeq = codonSeq.add(thisCodon);
        aaNum += 1;
      } else {
        const thisCodon = nuclSeq.get({ start: span[0] + 3 * aaNum, stop: span[0] + 3 * (aaNum + 1) });
        if (thisCodon.upper().translate(codonTable).toString() !== aa) {
          warn(`${pro.id}(${aa} ${aaNum}) does not correspond to ${nucl.id}(${thisCodon})`, "BiopythonWarning");
          score -= 1;
        }
        if (score === 0) throw new RuntimeError(`max_score reached for ${nucl.id}! Please raise up the tolerance to get an alignment in anyway`);
        codonSeq = codonSeq.add(thisCodon);
        aaNum += 1;
      }
    }
    return new SeqRecord(codonSeq, nucl.id);
  }

  // Mode 2: read the frame off the shift groups, then cut the codons along it.
  const match = spanMode.match;
  const shiftStart = match.groups.map((g: { start: number }) => g.start);
  const rfTable: number[] = [];
  let shiftVal: number | undefined;
  let i = match.start;
  for (;;) {
    rfTable.push(i);
    i += 3;
    const hit = shiftStart.indexOf(i);
    if (hit !== -1 && match.groups[hit]!.name === match.groups[hit]!.name.toUpperCase()) {
      // A backward shift: the two amino acids share bases, so two frame positions are written at once.
      shiftVal = 6 - (match.groups[hit]!.end - match.groups[hit]!.start);
      rfTable.push(i);
      rfTable.push(i + 3 - shiftVal);
      i = match.groups[hit]!.end;
    } else if (hit !== -1) {
      i = match.groups[hit]!.end;
    }
    if (i >= match.end) break;
  }

  let codonSeq = new CodonSeq();
  let aaNum = 0;
  const ungappedLen = proText.split("-").join("").length;
  for (const aa of proText) {
    if (aa === "-") {
      codonSeq = codonSeq.add("---");
    } else if (completeProtein && aaNum === 0) {
      const thisCodon = nuclSeq.get({ start: rfTable[0]!, stop: rfTable[0]! + 3 });
      // Biopython appends the codon inside this test rather than after it, so a first codon that *is* a
      // start codon is left out of the row altogether; that is upstream's behaviour and it is kept.
      if (!new RegExp(codons2re(codonTable.startCodons)).exec(thisCodon.upper().toString())) {
        warn(`start codon of ${pro.id}(${aa} ${aaNum}) does not correspond to ${nucl.id}(${thisCodon})`, "BiopythonWarning");
        score -= 1;
        codonSeq = codonSeq.add(thisCodon);
        aaNum += 1;
      }
    } else {
      let thisCodon: Seq | string;
      if (aaNum < ungappedLen - 1 && rfTable[aaNum + 1]! - rfTable[aaNum]! - 3 < 0) {
        score -= 1;
        if (shiftVal === undefined) throw new UnboundLocalError("cannot access local variable 'shift_val' where it is not associated with a value");
        const start = rfTable[aaNum]!;
        thisCodon = nuclSeq.get({ start, stop: start + (3 - shiftVal) }).toString() + "-".repeat(shiftVal);
      } else if (rfTable[aaNum]! - rfTable[aaNum - 1]! - 3 > 0) {
        score -= 1;
        const start = rfTable[aaNum - 1]! + 3;
        const end = rfTable[aaNum]!;
        const ngap = 3 - (rfTable[aaNum]! - rfTable[aaNum - 1]! - 3);
        thisCodon = nuclSeq.get({ start, stop: end }).toString() + "-".repeat(ngap) + nuclSeq.get({ start: rfTable[aaNum]!, stop: rfTable[aaNum]! + 3 }).toString();
      } else {
        const start = rfTable[aaNum]!;
        thisCodon = nuclSeq.get({ start, stop: start + 3 });
        if (thisCodon.upper().translate(codonTable).toString() !== aa) {
          warn(`Codon of ${pro.id}(${aa} ${aaNum}) does not correspond to ${nucl.id}(${thisCodon})`, "BiopythonWarning");
          score -= 1;
        }
      }
      if (score === 0) throw new RuntimeError(`max_score reached for ${nucl.id}! Please raise up the tolerance to get an alignment in anyway`);
      codonSeq = codonSeq.add(thisCodon as string | Seq);
      aaNum += 1;
    }
  }
  codonSeq.rfTable = rfTable;
  return new SeqRecord(codonSeq, nucl.id);
}
