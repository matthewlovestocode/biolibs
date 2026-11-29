/** Runs the example in this package's README, so that what is published cannot drift from what the package does. */
import { HSP, HSPFragment, Hit, QueryResult } from "@biolibs/searchio";
import { describe, expect, it } from "vitest";

describe("README: the model", () => {
  it("builds a query result from a fragment up, and reads it back down", () => {
    const fragment = new HSPFragment("gi|123|", "query1", "ACGT-ACGT", "ACGTTACGT");
    fragment.hitStart = 10;
    fragment.hitEnd = 18;
    const hsp = new HSP([fragment]);
    hsp.evalue = 1.5e-22;
    hsp.bitscore = 98.4;
    const qresult = new QueryResult([new Hit([hsp])]);
    expect(qresult.id).toBe("query1");
    expect(qresult.get(0).id).toBe("gi|123|");
    expect(qresult.get("gi|123|").get(0).alnSpan).toBe(9);
    expect(qresult.toString()).toContain("gi|123|");
    expect(qresult.get({ start: 0, stop: 1 }).length).toBe(1);
    expect(qresult.has("gi|123|")).toBe(true);
    expect(new HSP([new HSPFragment()]).evalue).toBeUndefined();
    qresult.id = "renamed";
    expect(fragment.query?.id).toBe("renamed");
  });
});

describe("README: reading and writing", () => {
  it("reads tabular BLAST output, files it by query, and writes it back", async () => {
    const { TextSink, convert, parse, read, toDict, write } = await import("@biolibs/searchio");
    const tab = "q1\th1\t95.00\t20\t1\t0\t1\t20\t101\t120\t1e-05\t38.2\n" + "q2\th1\t100.00\t12\t0\t0\t5\t16\t30\t19\t0.002\t24.3\n";
    const seen = [...parse(tab, "blast-tab")].map((qresult) => [qresult.id, qresult.get(0).get(0).evalue]);
    expect(seen).toEqual([["q1", 1e-5], ["q2", 0.002]]);
    const byId = toDict(parse(tab, "blast-tab"));
    expect(byId.get("q2")!.get(0).get(0).hitStrand).toBe(-1);
    const out = new TextSink();
    expect(write(byId.get("q1")!, out, "blast-tab", { comments: true })).toEqual([1, 1, 1, 1]);
    expect(out.getvalue().startsWith("# <UNKNOWN PROGRAM> ")).toBe(true);
    expect(out.getvalue()).toContain("\n# Query: q1 <unknown description>\n");
    expect(() => read(tab, "blast-tab")).toThrow("More than one query result found in handle");
    expect(() => [...parse(tab, "nope")]).toThrow("Unknown format 'nope'");
    // Tabular output has less in it than XML needs: the writer says what it could not find.
    expect(() => convert(tab, "blast-tab", new TextSink(), "blast-xml")).toThrow("blast_id");
    const plain = new TextSink();
    expect(convert(tab, "blast-tab", plain, "blast-tab")).toEqual([2, 2, 2, 2]);
    expect(plain.getvalue()).toBe(tab);
  });
});

describe("README: BLAT", () => {
  it("reads a PSL line into an HSP of blocks", async () => {
    const { TextSink, parse, write } = await import("@biolibs/searchio");
    const psl = "10\t1\t0\t0\t0\t0\t1\t5\t+\tq\t50\t2\t13\tt\t900\t100\t116\t2\t5,6,\t2,7,\t100,110,\n";
    const [qresult] = [...parse(psl, "blat-psl")];
    const hsp = qresult!.get(0).get(0);
    expect(qresult!.program).toBe("blat");
    expect(hsp.length).toBe(2);
    expect(hsp.queryRangeAll).toEqual([[2, 7], [7, 13]]);
    expect(hsp.hitSpanAll).toEqual([5, 6]);
    expect(hsp.score).toBe(8);
    const out = new TextSink();
    expect(write(qresult!, out, "blat-psl")).toEqual([1, 1, 1, 2]);
    expect(out.getvalue()).toBe(psl);
  });
});

describe("README: HMMER", () => {
  it("reads a domain table the way the program that wrote it meant it", async () => {
    const { parse } = await import("@biolibs/searchio");
    const row = "Globin               PF00042.17   108 seq1                 -            154     6e-21   74.6   0.3   1   1   6.7e-25   9.2e-21   74.0   0.2     1   107     7   112     7   113 0.97 Globin family\n";
    const scan = [...parse(row, "hmmscan3-domtab")][0]!.get(0).get(0);
    const search = [...parse(row, "hmmsearch3-domtab")][0]!.get(0).get(0);
    expect([scan.hitStart, scan.hitEnd, scan.queryStart, scan.queryEnd]).toEqual([0, 107, 6, 112]);
    expect([search.hitStart, search.hitEnd, search.queryStart, search.queryEnd]).toEqual([6, 112, 0, 107]);
    expect(() => [...parse("Query:  q  [L=5]\n", "hmmer3-text")]).toThrow("Unexpected end of file");
  });
});

describe("README: Exonerate", () => {
  it("reads an alignment across an intron as an HSP of two fragments", async () => {
    const { parse } = await import("@biolibs/searchio");
    const line = "vulgar: est1 0 9 + chr1 100 159 + 45 M 3 3 5 0 2 I 0 46 3 0 2 M 6 6\n";
    const hsp = [...parse(line, "exonerate-vulgar")][0]!.get(0).get(0);
    expect(hsp.length).toBe(2);
    expect(hsp.queryRangeAll).toEqual([[0, 3], [3, 9]]);
    expect(hsp.hitRangeAll).toEqual([[100, 103], [153, 159]]);
    expect(hsp.hitInterRanges).toEqual([[103, 153]]);
    expect(hsp.vulgarComp).toBe(" M 3 3 5 0 2 I 0 46 3 0 2 M 6 6");
    expect([...parse(line, "exonerate-cigar")]).toEqual([]);
  });
});

describe("README: access by query", () => {
  it("indexes a file and reads a query when it is asked for", async () => {
    const { index } = await import("@biolibs/searchio");
    const tab = "q1\th1\t95.00\t20\t1\t0\t1\t20\t101\t120\t1e-05\t38.2\n" + "q2\th1\t100.00\t12\t0\t0\t5\t16\t30\t19\t0.002\t24.3\n";
    const idx = index(tab, "blast-tab");
    expect([...idx.keys()]).toEqual(["q1", "q2"]);
    expect(idx.size).toBe(2);
    expect(idx.get("q2").get(0).get(0).evalue).toBe(0.002);
    expect(new TextDecoder().decode(idx.getRaw("q2"))).toBe(tab.split("\n")[1] + "\n");
    expect(idx.has("q9")).toBe(false);
    expect(idx.repr()).toBe("SearchIO.index('<memory>', 'blast-tab', key_function=None)");
    expect(() => index(tab, "blast-tab", { keyFunction: () => "same" })).toThrow("Duplicate key 'same'");
    expect(() => index(tab, "hhsuite2-text")).toThrow("Unknown format 'hhsuite2-text'");
  });
});
