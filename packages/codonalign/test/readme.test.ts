/**
 * Runs every code block in this package's README, so the published examples cannot drift.
 *
 * Each `it` mirrors one section; the assertions are the outputs the README prints as comments.
 */
import { describe, expect, it } from "vitest";
import { MultipleSeqAlignment } from "@biolibs/align";
import { Seq } from "@biolibs/seq";
import { SeqRecord } from "@biolibs/seqrecord";
import { build, calDnDs, CodonAlignment, CodonSeq, mktest } from "@biolibs/codonalign";

/** The three genes the build and matrix sections share. */
const GENES = {
  gene1: "ATGTCTCGTTTAGATAAAGGCCCTTGGCAT",
  gene2: "ATGAGCCGCCTGGATAAGGGTCCATGGCAT",
  gene3: "ATGTCTCGTTTAGATAAAGGCCCTTGGAAT",
};

/** The alignment both of those sections work from. */
const alignmentOfGenes = (): CodonAlignment => {
  const proteins = new MultipleSeqAlignment(
    Object.entries(GENES).map(([id, dna]) => new SeqRecord(new Seq(dna).translate(), id)),
  );
  return build(proteins, Object.entries(GENES).map(([id, dna]) => new SeqRecord(new Seq(dna), id)));
};

describe("README: a sequence that remembers where its codons start", () => {
  it("reads a table that is not evenly spaced", () => {
    const codonSeq = new CodonSeq("AAATTTGGGCCAAATTT", "-", [0, 3, 6, 8, 11, 14]);
    expect(codonSeq.translateCodons()).toBe("KFGAKF");
    expect(codonSeq.getCodonNum()).toBe(6);
    expect(new CodonSeq("AAATTT").rfTable).toEqual([0, 3]);
  });

  it("tells a gap from a codon in the full table", () => {
    const shifted = new CodonSeq("AAATTTCCCGGGAA-TTTTAA", "-", [0, 3, 6, 9, 14, 17]);
    expect(shifted.getFullRfTable().map(String)).toEqual(["0", "3", "6", "9", "12.0", "15", "18"]);
    expect(shifted.fullTranslate()).toBe("KFPG-F*");
    expect(shifted.translateCodons()).toBe("KFPGF*");
  });
});

describe("README: threading a protein alignment onto its gene", () => {
  it("builds the codon alignment", () => {
    const alignment = alignmentOfGenes();
    expect(alignment.getAlnLength()).toBe(10);
    expect(alignment.toString()).toBe(
      "CodonAlignment with 3 rows and 30 columns (10 codons)\n"
      + "ATGTCTCGTTTAGATAAAGGCCCTTGGCAT gene1\n"
      + "ATGAGCCGCCTGGATAAGGGTCCATGGCAT gene2\n"
      + "ATGTCTCGTTTAGATAAAGGCCCTTGGAAT gene3",
    );
  });
});

describe("README: dN and dS, four ways", () => {
  const alpha = new CodonSeq("GCTCAGGCGTTTGGCGGCAGGTCTGGTTCAGTCCCATACAGTGATATGATATACTCTTCC"
    + "ACGCTAGTACCGCACCCGTGTTCTCGCCGGTCAAGGAGCCATCCGCTGTTGCTAGTCATC");
  const beta = new CodonSeq("GCTCAGGCGTTTGGCGGCACGTCTGGTTCAGTGCCATACAGTGGTATGATATACTCTTCC"
    + "ACGCTAGTACCGCACCCGCGTTCTCGCCGGTCAAGGAGCCATCCGCTGTTGGTAGTCATC");
  const rounded = (method: string): number[] => calDnDs(alpha, beta, method).map((x) => Number(x.toFixed(4)));

  it("agrees with the four published pairs", () => {
    expect(rounded("NG86")).toEqual([0.0473, 0.0313]);
    expect(rounded("LWL85")).toEqual([0.0508, 0.0316]);
    expect(rounded("YN00")).toEqual([0.0486, 0.0294]);
    // The last pair comes out of an L-BFGS-B fit, so it is compared loosely enough to allow for the
    // optimizer's own last bits.
    const ml = calDnDs(alpha, beta, "ML");
    expect(ml[0]).toBeCloseTo(0.0497, 3);
    expect(ml[1]).toBeCloseTo(0.0229, 3);
  });
});

describe("README: every pair at once, and a tree", () => {
  it("gives the matrix and the tree the README prints", () => {
    const alignment = alignmentOfGenes();
    const [dn] = alignment.getDnDsMatrix("NG86");
    expect(dn.toString()).toBe(
      "gene1   0.000000\ngene2   0.087054    0.000000\ngene3   0.042265    0.134689    0.000000\n    gene1   gene2   gene3",
    );
    const [dnTree] = alignment.getDnDsTree("NG86", "UPGMA");
    expect(dnTree.format("newick").trim()).toBe(
      "(gene2:0.055435828,(gene3:0.021132351,gene1:0.021132351)Inner1:0.034303477)Inner2:0;",
    );
  });
});

describe("README: the McDonald-Kreitman test", () => {
  it("gives the published p-value", () => {
    const row = (id: string, dna: string) => new SeqRecord(new CodonSeq(dna) as never, id);
    const species1 = new CodonAlignment([
      row("a1", "CCCATCATATGTCATAGCTGCCCCCTGACCATTTATTTGATTGTACCCTATCACCTTGAA"),
      row("a2", "CCCATCACATGTCATACCTGCCCCCTGACCATTGAGTTGATTGTACCCTATCACCTTGTA"),
    ]);
    const species2 = new CodonAlignment([
      row("b1", "CCCATCCTACTCCATCCCTCCCCCTTGATCATTTATTTGATTGCACAGTATTGCATTGAA"),
      row("b2", "CCCATCCTACCCCATCCCTCCCCCTTGATCATTGATTTGATTGTACAGTATCACATTGAA"),
    ]);
    expect(mktest([species1, species2])).toBe(0.19448545186704264);
  });
});
