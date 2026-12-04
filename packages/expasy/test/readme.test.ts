/**
 * Runs every code block in this package's README, so the published examples cannot drift.
 *
 * Each `it` mirrors one section; the assertions are the outputs the README prints as comments.
 */
import { cellosaurus, Enzyme, Prodoc, Prosite } from "@biolibs/expasy";
import { describe, expect, it } from "vitest";

describe("the README's examples", () => {
  it("ENZYME", () => {
    const text = [
      "ID   1.1.1.1",
      "DE   alcohol dehydrogenase.",
      "AN   aldehyde reductase.",
      "CA   an alcohol + NAD(+) = an aldehyde + NADH.",
      "PR   PROSITE; PDOC00058;",
      "DR   P07327, ADH1A_HUMAN;  P28469, ADH1A_MACMU;",
      "//",
      "",
    ].join("\n");
    const record = Enzyme.read(text)!;
    expect(record.get("ID")).toBe("1.1.1.1");
    expect(record.get("AN")).toEqual(["aldehyde reductase."]);
    expect(record.get("PR")).toEqual(["PDOC00058"]);
    expect(record.get("DR")).toEqual([["P07327", "ADH1A_HUMAN"], ["P28469", "ADH1A_MACMU"]]);
    expect(record.repr()).toBe("Record (1.1.1.1, alcohol dehydrogenase.)");
  });

  it("PROSITE", () => {
    const text = [
      "ID   ADH_ZINC; PATTERN.",
      "AC   PS00059;",
      "DT   01-APR-1990 CREATED; 01-DEC-2004 DATA UPDATE; 12-OCT-2022 INFO UPDATE.",
      "DE   Zinc-containing alcohol dehydrogenases signature.",
      "PA   G-H-E-x-{EL}-G-{AP}-x(4)-[GA]-x(2)-[IVSAC].",
      "NR   /RELEASE=49.3,212425;",
      "NR   /TOTAL=233(233); /POSITIVE=228(228); /FALSE_NEG=20;",
      "CC   /TAXO-RANGE=A?EP?; /MAX-REPEAT=1;",
      "DR   P07327, ADH1A_HUMAN, T; Q07288, ADH_FRAAN  , F;",
      "DO   PDOC00058;",
      "//",
      "",
    ].join("\n");
    const [record] = [...Prosite.parse(text)];
    expect(record!.name).toBe("ADH_ZINC");
    expect(record!.type).toBe("PATTERN");
    expect(record!.accession).toBe("PS00059");
    expect(record!.created).toBe("01-APR-1990");
    expect(record!.pattern).toBe("G-H-E-x-{EL}-G-{AP}-x(4)-[GA]-x(2)-[IVSAC].");
    expect(record!.nrSpSeqs).toBe(212425);
    expect(record!.nrTotal).toEqual([233, 233]);
    expect(record!.nrFalseNeg).toBe(20);
    expect(record!.ccTaxoRange).toBe("A?EP?");
    expect(record!.drPositive).toEqual([["P07327", "ADH1A_HUMAN"]]);
    expect(record!.drFalsePos).toEqual([["Q07288", "ADH_FRAAN"]]);
    expect(record!.pdoc).toBe("PDOC00058");
  });

  it("Prodoc", () => {
    const text = [
      "{PDOC00100}",
      "{PS00107; PROTEIN_KINASE_ATP}",
      "{BEGIN}",
      "Protein kinases signatures.",
      "",
      "[ 1] Hanks S.K., Hunter T.",
      '     "Protein kinases 6."',
      "     FASEB J. 9:576-596(1995).",
      "{END}",
      "",
    ].join("\n");
    const record = Prodoc.read(text)!;
    expect(record.accession).toBe("PDOC00100");
    expect(record.prositeRefs).toEqual([["PS00107", "PROTEIN_KINASE_ATP"]]);
    expect(record.text).toBe("Protein kinases signatures.\n\n");
    expect(record.references[0]!.number).toBe("1");
    expect(record.references[0]!.authors).toBe("Hanks S.K., Hunter T.");
    expect(record.references[0]!.citation).toBe('"Protein kinases 6."\nFASEB J. 9:576-596(1995).');
  });

  it("Cellosaurus", () => {
    const text = [
      "ID   HeLa",
      "AC   CVCL_0030",
      "DR   Wikidata; Q847482",
      "OX   NCBI_TaxID=9606; ! Homo sapiens",
      "CA   Cancer cell line",
      "//",
      "",
    ].join("\n");
    const record = cellosaurus.read(text)!;
    expect(record.get("ID")).toBe("HeLa");
    expect(record.get("DR")).toEqual([["Wikidata", "Q847482"]]);
    expect(record.get("OX")).toEqual(["NCBI_TaxID=9606; ! Homo sapiens"]);
    expect(record.repr()).toBe("Record (HeLa, CVCL_0030)");
  });
});
