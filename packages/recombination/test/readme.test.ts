/**
 * Runs every code block in this package's README, so the published examples cannot drift.
 *
 * Each `it` mirrors one section; the assertions are the outputs the README prints as comments.
 */
import { Dseqrecord } from "@biolibs/dseqrecord";
import { LOXP_SEQUENCE, Recombinase, cas9, casCutsites, creLoxPOverlap, findGatewaySites, findLoxPSites,
         gatewayOverlap, protospacer } from "@biolibs/recombination";
import { describe, expect, it } from "vitest";

/** The att sites the Gateway example uses, from pydna's own worked example. */
const ATTB1 = "ACAACTTTGTACAAAAAAGCAGAAG";
const ATTP1 = ("AAAATAATGATTTTATTTGACTGATAGTGACCTGTTCGTTGCAACAAATTGATGAGCAATGCTTTTTTATAATGCCAACTTTGTACAAAAAAGCTGAACGA"
  + "GAAGCGTAAAATGATATAAATATCAATATATTAAATTAGATTTTGCATAAAAAACAGACTACATAATACTGTAAAACACAACATATCCAGTCACTATGAATC"
  + "AACTACTTAGATGGTATTAGTGACCTGTA");

describe("README: any recombinase, from its two sites", () => {
  const integrase = new Recombinase("ATGCCCTAAaaTT", "AAaaTTTTTTTCCCT", "attB", "attP");
  const left = new Dseqrecord("aaaATGCCCTAAaaTTtt");
  const right = new Dseqrecord("tataAAaaTTTTTTTCCCTaaa");

  it("finds the core the two sites share", () => {
    expect(integrase.overlap(left, right).map((match) => [...match])).toEqual([[12, 6, 2]]);
  });

  it("gives the recombinase that undoes it, named as att sites are", () => {
    const reverse = integrase.getReverseRecombinase();
    expect(reverse.site1).toBe("ATGCCCTAAaaTTTTTTTCCCT");
    expect(reverse.site1Name).toBe("attR");
    expect(reverse.site2Name).toBe("attL");
  });

  it("writes the sites onto a copy of the molecule", () => {
    const annotated = integrase.annotate(left);
    expect(annotated.features.map((f) => [f.type, String(f.location), f.qualifiers.get("label")]))
      .toEqual([["protein_bind", "[3:16](+)", ["attB"]]]);
    expect(left.features).toEqual([]);
  });
});

describe("README: Cre and lox", () => {
  it("joins two loxP sites at their core", () => {
    const genome = new Dseqrecord(`cccccc${LOXP_SEQUENCE}aaaaa`);
    const plasmid = new Dseqrecord(`${LOXP_SEQUENCE}bbbbb`, true);

    expect(creLoxPOverlap(genome, plasmid).map((match) => [...match])).toEqual([[19, 13, 8], [19, 52, 8]]);
    expect([...findLoxPSites(genome).keys()]).toEqual(["loxP"]);
  });
});

describe("README: Gateway", () => {
  it("finds the att sites of a B\u00d7P reaction", () => {
    const entry = new Dseqrecord(`aaa${ATTB1}ccc`);
    const donor = new Dseqrecord(`aaa${ATTP1}ccc`);

    expect(gatewayOverlap(entry, donor, "BP", false).map((match) => [...match])).toEqual([[11, 85, 7]]);
    expect([...findGatewaySites(entry, false).keys()]).toEqual(["attB1"]);
  });
});

describe("README: Cas9", () => {
  it("cuts where the guide aims it", () => {
    const genome = new Dseqrecord("aaccggttcaatgcaaacagtaatgatggatgacattcaaagcac");
    const enzyme = new cas9("ttcaatgcaaacagtaatga");

    expect(enzyme.search(genome.dseq)).toEqual([24]);
    expect(casCutsites(genome.dseq, enzyme).map((cut) => cut.watson)).toEqual([23]);
    expect(protospacer(new Dseqrecord("acgt".repeat(5) + cas9.scaffold))).toEqual(["ACGTACGTACGTACGTACGT"]);
  });
});
