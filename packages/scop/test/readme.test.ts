/**
 * Runs every code block in this package's README, so the published examples cannot drift.
 *
 * Each `it` mirrors one section; the assertions are the outputs the README prints as comments. The
 * FASTA and the PDB entry the last sections need are the golden file's own fixtures, which is where the
 * README's `fasta` and `pdbText` stand for.
 */
import { readFileSync } from "node:fs";
import { Astral, Cla, Domain, Raf, Residues, Scop, StringHandle, cmpSccs, parseDomain } from "@biolibs/scop";
import { describe, expect, it } from "vitest";

/* eslint-disable @typescript-eslint/no-explicit-any */
const fixtures: any = JSON.parse(
  readFileSync(new URL("./golden/scop.json", import.meta.url), "utf8"),
)[0].value;

const cla =
  "d1dlwa_\t1dlw\tA:\ta.1.1.1\t14982\tcl=46456,cf=46457,sf=46458,fa=46459,dm=46460,sp=46461,px=14982\n";
const des = [
  "46456\tcl\ta\t-\tAll alpha proteins",
  "46457\tcf\ta.1\t-\tGlobin-like",
  "46458\tsf\ta.1.1\t-\tGlobin-like",
  "46459\tfa\ta.1.1.1\t-\tTruncated hemoglobin",
  "46460\tdm\ta.1.1.1\t-\tProtozoan/bacterial hemoglobin",
  "46461\tsp\ta.1.1.1\t-\tParamecium caudatum",
  "14982\tpx\ta.1.1.1\td1dlwa_\t1dlw A:",
].join("\n") + "\n";
const hie = [
  "0\t-\t46456", "46456\t0\t46457", "46457\t46456\t46458", "46458\t46457\t46459",
  "46459\t46458\t46460", "46460\t46459\t46461", "46461\t46460\t14982", "14982\t46461\t-",
].join("\n") + "\n";

describe("the README's examples", () => {
  it("The hierarchy", () => {
    const scop = new Scop({ cla, des, hie });
    const domain = scop.getDomainBySid("d1dlwa_")!;

    expect(String(domain)).toBe(
      "d1dlwa_ a.1.1.1 (1dlw A:) Protozoan/bacterial hemoglobin {Paramecium caudatum}",
    );
    expect(domain.getAscendent("superfamily")!.description).toBe("Globin-like");
    expect(domain.getAscendent("class")!.description).toBe("All alpha proteins");
    expect(scop.getRoot().getChildren().map((n) => n.description)).toEqual(["All alpha proteins"]);
    expect(scop.getDomains().map((d) => d.sid)).toEqual(["d1dlwa_"]);
  });

  it("Writing the files back", () => {
    const scop = new Scop({ cla, des, hie });
    const handle = new StringHandle();
    scop.writeCla(handle);
    expect(handle.value).toBe(
      "d1dlwa_\t1dlw\tA:\ta.1.1.1\t14982\tpx=14982,sp=46461,dm=46460,fa=46459,sf=46458,cf=46457,cl=46456\n",
    );
  });

  it("Records, residues and the files on their own", () => {
    const [record] = [...Cla.parse(cla)];
    expect(record!.sunid).toBe(14982);
    expect(record!.hierarchy["sf"]).toBe(46458);
    expect(String(record!.residues)).toBe("1dlw A:");

    const residues = new Residues("1dan T:,U:91-106");
    expect(residues.pdbid).toBe("1dan");
    expect(residues.fragments.map((f) => [...f])).toEqual([["T", "", ""], ["U", "91", "106"]]);
    expect(String(residues)).toBe("1dan T:,U:91-106");

    const index = new Cla.Index(cla);
    expect(index.get("d1dlwa_").sccs).toBe("a.1.1.1");
  });

  it("ASTRAL", () => {
    const scop = new Scop({ cla, des, hie });
    const domain = scop.getDomainBySid("d1dlwa_")! as Domain;
    const astral = new Astral({ scop, astralFile: fixtures.fasta as string });
    expect(String(astral.getSeqBySid("d1dlwa_")).slice(0, 20)).toBe("SLFEQLGGQAAVQAVTAQFY");
    expect(String(astral.getSeq(domain)).length).toBe(116);
  });

  it("RAF sequence maps", () => {
    const map = new Raf.SeqMap("1dlwA 0.01    010101 000000               1ss    2ll    3ff");
    expect(map.pdbid).toBe("1dlw");
    expect(map.index("2", "A")).toBe(1);
    expect(map.res[1]!.seqres).toBe("L");

    const atoms = new StringHandle();
    map.getAtoms(fixtures.pdb as string, atoms);
    expect(atoms.value.split("\n")[0]).toBe(
      "ATOM      1  N   SER A   1      10.000  10.000  10.000  1.00 20.00           N",
    );
  });

  it("SCOP's shorthand", () => {
    expect(cmpSccs("a.1.1.1", "b.1.2.1")).toBe(-1);
    expect(cmpSccs("b.1.2.1", "a.1.1.1")).toBe(1);

    const parsed = parseDomain(
      ">d1dlwa_ a.1.1.1 (A:) Protozoan/bacterial hemoglobin {Paramecium caudatum [TaxId: 5885]}",
    );
    expect(parsed.sid).toBe("d1dlwa_");
    expect(parsed.sccs).toBe("a.1.1.1");
    expect(String(parsed.residues)).toBe("1dlw A:");
  });
});
