/**
 * Replays Bio.codonalign golden cases (reference/golden/gen_codonalign_cases.py).
 *
 * The numbers are compared to 1e-12 relative, except the maximum-likelihood ones, which come out of an
 * L-BFGS-B fit that stops where the likelihood has stopped changing and whose last bits follow scipy's BLAS
 * rather than the arithmetic (see `packages/align/test/lbfgsb.test.ts`); those are compared to 1e-4
 * relative, and agree to about 5e-5.
 *
 * Reading-frame tables carry Python's int-or-float distinction, which is what `tag` encodes and what
 * `rfText` compares: a float prints as `12.0` where the int prints as `12`, and the difference is the
 * difference between a gap and a codon.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { MultipleSeqAlignment } from "@biolibs/align";
import { captureWarnings, PyFloat, type BioWarning } from "@biolibs/core";
import { CodonTable, Seq } from "@biolibs/seq";
import { SeqRecord } from "@biolibs/seqrecord";
import {
  build,
  calDnDs,
  CodonAlignment,
  codons2re,
  CodonSeq,
  getAaRegex,
  getCodonList,
  mktest,
  type RfPos,
} from "@biolibs/codonalign";

type Json = any;
const cases: Json[] = JSON.parse(readFileSync(new URL("./golden/codonalign.json", import.meta.url), "utf8"));

/** A genetic code by id, or null. */
const table = (id: number | null | undefined): CodonTable.CodonTable | null =>
  id === undefined || id === null ? null : (CodonTable.genericById.get(id) as CodonTable.CodonTable);

/** One reading-frame entry as Python prints it, which is how the golden file records it. */
const rfText = (v: RfPos): string => (v instanceof PyFloat ? v.toString() : String(v));
/** The golden encoding of one entry, the same way. */
const tagText = (t: [string, Json]): string => (t[0] === "f" ? new PyFloat(t[1] as number).toString() : String(t[1]));

/** A `CodonSeq` from a case's spec. */
const seqOf = (spec: Json): CodonSeq =>
  spec.rf === undefined || spec.rf === null
    ? new CodonSeq(spec.data, spec.gap ?? "-")
    : new CodonSeq(spec.data, spec.gap ?? "-", spec.rf);

/** A `CodonAlignment` from a list of row specs. */
const alnOf = (rows: Json[]): CodonAlignment => new CodonAlignment(rows.map((s) => new SeqRecord(seqOf(s) as never, s.id)));
/** A plain alignment from a list of row specs. */
const msaOf = (rows: Json[]): MultipleSeqAlignment => new MultipleSeqAlignment(rows.map((s) => new SeqRecord(new Seq(s.data), s.id)));
/** Plain nucleotide records. */
const recsOf = (rows: Json[]): SeqRecord[] => rows.map((s) => new SeqRecord(new Seq(s.data), s.id));

/** A Python index spec: a number, or a slice as an object. */
const indexOf = (i: Json): Json => (i !== null && typeof i === "object" ? { start: i.start ?? null, stop: i.stop ?? null, step: i.step ?? null } : i);

/** Compare one number to the golden one. */
const close = (got: number, want: number, tol: number): void => {
  if (want === null) expect(got).toBeNaN();
  else if (!Number.isFinite(want)) expect(got).toBe(want);
  else expect(Math.abs(got - want)).toBeLessThanOrEqual(tol * Math.max(1, Math.abs(want)));
};

/** A tagged number from the golden file compared to what the port gives. */
const closeTagged = (got: number, want: [string, Json], tol: number): void => close(got, want[1] as number, tol);

describe("Bio.codonalign", () => {
  cases.forEach((c, n) => {
    it(`${n} ${c.kind} ${c.op ?? c.method ?? ""}`, () => {
      const printed: string[] = [];
      const spy = vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => void printed.push(args.join(" ") + "\n"));
      let out: { result?: unknown; error?: unknown; warnings: BioWarning[] };
      try {
        out = captureWarnings(() => runCase(c));
      } finally {
        spy.mockRestore();
      }
      if (c.exc) {
        expect(out.error, "expected an exception").toBeDefined();
        const err = out.error as { name: string; message: string };
        expect(err.name).toBe(c.exc.type);
        if (c.exc.msg !== null) expect(err.message).toBe(c.exc.msg);
      } else {
        if (out.error) throw out.error;
        checkValue(c, out.result);
      }
      expect(out.warnings.map((w) => `${w.category}: ${w.message}`)).toEqual(
        ((c.warnings ?? []) as Json[]).map((w) => `${w.category}: ${w.message}`),
      );
      expect(printed.join("")).toBe(c.stdout ?? "");
    });
  });
});

/** Run one case, giving back whatever shape its kind produces. */
function runCase(c: Json): unknown {
  if (c.kind === "seq") return runSeq(c);
  if (c.kind === "codonlist") return getCodonList(seqOf(c.seq));
  if (c.kind === "dnds") return runDnDs(c);
  if (c.kind === "aln") return runAln(c);
  if (c.kind === "matrix") return runMatrix(c);
  if (c.kind === "build") return runBuild(c);
  if (c.kind === "mk") return mktest((c.alns as Json[]).map(alnOf), table(c.table), c.alpha ?? 0.05);
  if (c.kind === "regex") {
    if (c.op === "codons2re") return codons2re(c.codons as string[]);
    return getAaRegex(table(c.table) ?? (CodonTable.genericById.get(1) as CodonTable.CodonTable), c.stop ?? "*", c.unknown ?? "X");
  }
  throw new Error(`unknown kind ${c.kind}`);
}

/** The `CodonSeq` cases. */
function runSeq(c: Json): unknown {
  const seq = seqOf(c.seq);
  if (c.op === "new") return seq;
  if (c.op === "get_codon") return seq.getCodon(indexOf(c.index));
  if (c.op === "codon_num") return seq.getCodonNum();
  if (c.op === "translate") return seq.translateCodons(table(c.table), c.stop ?? "*", (c.rf_table ?? null) as RfPos[] | null, c.ungap ?? true);
  if (c.op === "full_translate") return seq.fullTranslate(table(c.table), c.stop ?? "*");
  if (c.op === "full_rf_table") return seq.getFullRfTable();
  if (c.op === "to_seq") return seq.toSeq().toString();
  if (c.op === "ungap") return seq.ungap(c.gap ?? "-");
  if (c.op === "from_seq") return CodonSeq.fromSeq(new Seq(c.seq.data), (c.rf_table ?? null) as RfPos[] | null);
  throw new Error(`unknown op ${c.op}`);
}

/** The `calDnDs` cases. */
function runDnDs(c: Json): [number, number] {
  let a: unknown = seqOf(c.a);
  let b: unknown = seqOf(c.b);
  if (c.records) {
    a = new SeqRecord(a as never, "a");
    b = new SeqRecord(b as never, "b");
  } else if (c.plain) {
    a = new Seq((a as CodonSeq).toString());
    b = new Seq((b as CodonSeq).toString());
  }
  return calDnDs(a as CodonSeq, b as CodonSeq, c.method, table(c.table), c.k ?? 1, "cfreq" in c ? c.cfreq : null);
}

/** The `CodonAlignment` cases. */
function runAln(c: Json): unknown {
  if (c.op === "new") return alnOf(c.rows);
  if (c.op === "from_msa") return CodonAlignment.fromMsa(msaOf(c.rows));
  if (c.op === "to_msa") return [...alnOf(c.rows).toMultipleSeqAlignment()].map((r) => ({ id: r.id, str: r.seq!.toString() }));
  if (c.op === "getitem") {
    const aln = alnOf(c.rows);
    const idx = c.index;
    const got = Array.isArray(idx) ? aln.get(indexOf(idx[0]) as never, indexOf(idx[1]) as never) : aln.get(indexOf(idx) as never);
    if (got instanceof CodonAlignment) return { aln: got };
    if (got instanceof MultipleSeqAlignment) return { msa: [...got].map((r) => ({ id: r.id, str: r.seq!.toString() })) };
    if (got instanceof SeqRecord) return { rec: got };
    return { str: got };
  }
  if (c.op === "add") {
    const got = alnOf(c.rows).add((c.other_codon ?? true) ? alnOf(c.other) : msaOf(c.other));
    return { codon: got instanceof CodonAlignment, rows: [...got].map((r) => ({ id: r.id, str: r.seq!.toString() })) };
  }
  if (c.op === "add_bad") return alnOf(c.rows).add(c.other as never).toString();
  throw new Error(`unknown op ${c.op}`);
}

/** The matrix and tree cases. */
function runMatrix(c: Json): unknown {
  const aln = alnOf(c.rows);
  if (c.op === "matrix") return aln.getDnDsMatrix(c.method, table(c.table));
  const [dn, ds] = aln.getDnDsTree(c.method, c.tree, table(c.table));
  return [dn.format("newick").trim(), ds.format("newick").trim()];
}

/** The `build` cases. */
function runBuild(c: Json): CodonAlignment {
  const pro = msaOf(c.pro);
  let nucl: unknown;
  if (c.nucl_map) nucl = new Map(recsOf(c.nucl).map((r) => [r.id!, r]));
  else if (c.nucl_iter) nucl = recsOf(c.nucl)[Symbol.iterator]();
  else if (c.nucl_bad !== undefined) nucl = c.nucl_bad;
  else nucl = recsOf(c.nucl);
  const corr = c.corr_bad !== undefined ? c.corr_bad : c.corr_dict ? new Map(Object.entries(c.corr_dict as Record<string, string>)) : null;
  return build(
    pro,
    nucl as never,
    corr as never,
    c.gap_char ?? "-",
    c.unknown ?? "X",
    table(c.table),
    c.complete_protein ?? false,
    c.anchor_len ?? 10,
    c.max_score ?? 10,
  );
}

/** Compare a case's answer to the golden value, by kind. */
function checkValue(c: Json, got: unknown): void {
  const want = c.value;
  const tol = c.method === "ML" ? 1e-4 : 1e-12;
  if (c.kind === "seq") {
    if (c.op === "new" || c.op === "ungap" || c.op === "from_seq") return expectSeq(got as CodonSeq, want);
    if (c.op === "full_rf_table") return void expect((got as RfPos[]).map(rfText)).toEqual((want as [string, Json][]).map(tagText));
    if (c.op === "get_codon") {
      const str = got instanceof CodonSeq ? got.toString() : (got as string);
      expect(str).toBe(want.str);
      return void expect(got instanceof CodonSeq).toBe(want.codonseq);
    }
    return void expect(got).toEqual(want);
  }
  if (c.kind === "codonlist" || c.kind === "regex") {
    if (c.kind === "regex" && c.op !== "codons2re") {
      // The patterns themselves come out of Python sets in no fixed order, so the letters are sorted.
      const sorted = Object.fromEntries([...(got as Map<string, string>)].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([aa, re]) => [aa, positionClasses(re)]));
      return void expect(sorted).toEqual(want);
    }
    if (c.kind === "regex") return void expect(positionClasses(got as string)).toEqual(want);
    return void expect(got).toEqual(want);
  }
  if (c.kind === "dnds") {
    const pair = got as [number, number];
    closeTagged(pair[0], ["f", (want as Json[])[0]] as [string, Json], tol);
    return void closeTagged(pair[1], ["f", (want as Json[])[1]] as [string, Json], tol);
  }
  if (c.kind === "mk") return close(got as number, want as number, tol);
  if (c.kind === "aln") {
    if (c.op === "new" || c.op === "from_msa") return expectAln(got as CodonAlignment, want);
    if (c.op === "getitem") {
      const g = got as Json;
      if (g.aln !== undefined) return expectAln(g.aln as CodonAlignment, want.aln);
      if (g.rec !== undefined) return expectRec(g.rec as SeqRecord, want.rec);
      return void expect(g.msa ?? g.str).toEqual(want.msa ?? want.str);
    }
    return void expect(got).toEqual(want);
  }
  if (c.kind === "matrix") {
    if (c.op !== "matrix") return void expect(got).toEqual(want);
    const [dn, ds] = got as [{ names: string[]; matrix: number[][] }, { names: string[]; matrix: number[][] }];
    [dn, ds].forEach((m, i) => {
      expect(m.names).toEqual((want as Json[])[i].names);
      m.matrix.forEach((row, r) => row.forEach((v, k) => closeTagged(v, (want as Json[])[i].matrix[r][k], tol)));
    });
    return;
  }
  if (c.kind === "build") return expectAln(got as CodonAlignment, want);
  throw new Error(`unknown kind ${c.kind}`);
}

/** A codon sequence against its recorded text, table and gap character. */
function expectSeq(got: CodonSeq, want: Json): void {
  expect(got.toString()).toBe(want.str);
  expect(got.rfTable.map(rfText)).toEqual((want.rf as [string, Json][]).map(tagText));
  expect(got.gapChar).toBe(want.gap);
}

/** One row of an alignment. */
function expectRec(got: SeqRecord, want: Json): void {
  expect(got.id).toBe(want.id);
  expectSeq(got.seq as unknown as CodonSeq, want.seq);
}

/** A whole codon alignment: its text, its shape and every row. */
function expectAln(got: CodonAlignment, want: Json): void {
  expect(got.toString()).toBe(want.str);
  expect(got.getAlignmentLength()).toBe(want.len);
  expect(got.getAlnLength()).toBe(want.codons);
  const rows = [...got];
  expect(rows.length).toBe((want.rows as Json[]).length);
  rows.forEach((rec, i) => expectRec(rec, (want.rows as Json[])[i]));
}

/** A pattern as one sorted string of letters per position, as the generator records it. */
function positionClasses(pattern: string): string[] {
  const out: string[] = [];
  let inClass = false;
  for (const ch of pattern) {
    if (ch === "[") {
      inClass = true;
      out.push("");
    } else if (ch === "]") inClass = false;
    else if (inClass) out[out.length - 1] += ch;
    else out.push(ch);
  }
  return out.map((p) => [...p].sort().join(""));
}
