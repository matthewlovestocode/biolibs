/** Replays the golden cases of Bio.PDB's residue properties and structure comparison (reference/golden/gen_structprops_cases.py). */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { captureWarnings } from "@biolibs/core";
import { MultipleSeqAlignment, PairwiseAligner } from "@biolibs/align";
import { Seq } from "@biolibs/seq";
import { SeqRecord } from "@biolibs/seqrecord";
import { AbstractAtomPropertyMap, AbstractPropertyMap, AbstractResiduePropertyMap, ChainSelector, ExposureCN,
         HSExposureCA, HSExposureCB, PDBParser, PropertyDict, QCPSuperimposer, StructureAlignment, extract, qcp,
         type PropertyId } from "@biolibs/pdb";
import { excOk, type Exc } from "./encode.js";

/** A recorded call: either the value it gave or the exception it raised, and what it printed. */
interface Guarded { value?: unknown; exc?: Exc; stdout?: string }

interface PropCase { cls: string; dict: [PropertyId, unknown][]; key: PropertyId; contains: Guarded; getitem: Guarded;
                     len: number; keys: PropertyId[]; iter: [PropertyId, unknown][] }
interface HseCase { text: string; kind: string; radius: number; offset: number; warnings: string[]; exc?: Exc;
                    value?: unknown; result?: MapShape; xtra?: unknown; ca_cb?: number[][][]; pymol?: string | null }
interface MapShape { dict: [PropertyId, unknown][]; keys: PropertyId[]; list: [unknown, unknown][]; len: number;
                     iter: [unknown, unknown][] }
interface QcpCase { fn: string; a: number[][]; b: number[][]; value?: unknown; exc?: Exc; stdout?: string;
                    flow?: string[]; steps?: Guarded[]; text?: string; nmove?: number; set_atoms?: Guarded;
                    rms?: Guarded; apply?: Guarded }
interface DiceCase { text: string; chain: string; start: number; end: number; model: number;
                     answers: [string, unknown, number][]; accept_warnings: string[]; extract: Guarded;
                     extract_warnings: string[] }
interface SalignCase { text1: string; text2: string; how: string; given: { kind: string; rows: string[] } | null;
                       warnings: string[]; exc?: Exc; duos?: unknown[]; maps?: unknown[]; iter?: unknown[] }

const golden = JSON.parse(readFileSync(new URL("./golden/structprops.json", import.meta.url), "utf8")) as {
  biopython: string;
  cases: { propmap: PropCase[]; hse: HseCase[]; qcp: QcpCase[]; dice: DiceCase[]; salign: SalignCase[] };
};
const { biopython, cases } = golden;

/** NaN reads as null, which is how the generator writes it. */
const num = (x: unknown): unknown => (typeof x === "number" && Number.isNaN(x) ? null : x);

/** Compare as the generator wrote it: floats to 1e-9 relative, since the sums run in different orders. */
function same(want: unknown, got: unknown): boolean {
  const w = num(want), g = num(got === undefined ? null : got);
  if (typeof w === "number" && typeof g === "number") {
    return w === g || Math.abs(w - g) <= 1e-9 * Math.max(1, Math.abs(w), Math.abs(g));
  }
  if (Array.isArray(w)) return Array.isArray(g) && w.length === g.length && w.every((x, i) => same(x, (g as unknown[])[i]));
  if (w !== null && g !== null && typeof w === "object" && typeof g === "object") {
    const kw = Object.keys(w as object).sort(), kg = Object.keys(g as object).sort();
    return kw.length === kg.length && kw.every((k, i) => k === kg[i])
      && kw.every((k) => same((w as Record<string, unknown>)[k], (g as Record<string, unknown>)[k]));
  }
  return w === g;
}

/**
 * Compare an RMSD, which is the square root of a difference between two nearly equal sums.
 *
 * For two point sets that superimpose exactly the difference is all cancellation, so its square root is
 * noise of about 1e-6 whose size says nothing: Biopython gets 2.4e-7 where this gets 0 on the same input,
 * because NumPy sums a dot product in a different order. An RMSD that means anything is of order 1, so a
 * floor of 1e-5 leaves every real value compared to 1e-9 relative, as everything else is.
 */
function rmsOk(want: unknown, got: unknown): boolean {
  const w = num(want), g = num(got);
  if (typeof w !== "number" || typeof g !== "number") return same(w, g);
  return Math.abs(w - g) <= Math.max(1e-5, 1e-9 * Math.max(1, Math.abs(w)));
}

/** Run something that may throw, as the generator's `guard` records it. */
function run(fn: () => unknown): Guarded {
  try { const value = fn(); return { value: value === undefined ? null : value }; } catch (e) { return { exc: { type: (e as Error).name, msg: (e as Error).message } }; }
}

/** Run something once, keeping both its value and whatever it printed. */
function runWithStdout(fn: () => unknown): Guarded {
  const printed: string[] = [];
  const spy = vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => { printed.push(`${args.join(" ")}\n`); });
  try {
    const value = fn();
    return { value: value === undefined ? null : value, stdout: printed.join("") };
  } catch (e) {
    return { exc: { type: (e as Error).name, msg: (e as Error).message }, stdout: printed.join("") };
  } finally {
    spy.mockRestore();
  }
}

/** Whether a recorded call matches what happened, the printed line included. */
function guardOk(want: Guarded, got: Guarded): boolean {
  if (want.exc) return excOk(want.exc, got.exc);
  if (got.exc) return false;
  if (want.stdout !== undefined && want.stdout !== (got.stdout ?? "")) return false;
  return same(want.value, got.value);
}

const parse = (text: string): any => captureWarnings(() => new PDBParser({ permissive: true, quiet: true }).getStructure("x", text)).result;

/** A property map in the three shapes the generator records, plus `len` and iteration. */
function mapShape(pmap: AbstractPropertyMap<unknown, any>): MapShape {
  return {
    dict: pmap.propertyDict.entries() as [PropertyId, unknown][],
    keys: pmap.keys(),
    list: pmap.propertyList.map(([e, v]) => [e.getFullId(), v]),
    len: pmap.length,
    iter: [...pmap].map(([e, v]) => [e.getFullId(), v]),
  };
}

describe(`Bio.PDB residue properties and structure comparison: parity with Biopython ${biopython}`, () => {
  it(`AbstractPropertyMap and its subclasses (${cases.propmap.length} cases)`, () => {
    const bad: string[] = [];
    for (const c of cases.propmap) {
      const Cls = c.cls === "base" ? AbstractPropertyMap : c.cls === "residue" ? AbstractResiduePropertyMap : AbstractAtomPropertyMap;
      const dict = new PropertyDict<unknown>(c.dict);
      const pmap = new Cls<unknown, any>(dict, dict.keys(), dict.entries().map(([k, v]) => [k, v]) as [any, unknown][]);
      const got = {
        contains: run(() => pmap.contains(c.key)),
        getitem: run(() => pmap.get(c.key)),
        len: pmap.length,
        keys: pmap.keys(),
        iter: pmap.propertyDict.entries(),
      };
      if (!guardOk(c.contains, got.contains)) bad.push(`${c.cls} ${JSON.stringify(c.key)} in: want ${JSON.stringify(c.contains)} got ${JSON.stringify(got.contains)}`);
      if (!guardOk(c.getitem, got.getitem)) bad.push(`${c.cls} ${JSON.stringify(c.key)} []: want ${JSON.stringify(c.getitem)} got ${JSON.stringify(got.getitem)}`);
      if (c.len !== got.len) bad.push(`${c.cls} len: want ${c.len} got ${got.len}`);
      if (!same(c.keys, got.keys)) bad.push(`${c.cls} keys: want ${JSON.stringify(c.keys)} got ${JSON.stringify(got.keys)}`);
      if (!same(c.iter, got.iter)) bad.push(`${c.cls} iter: want ${JSON.stringify(c.iter)} got ${JSON.stringify(got.iter)}`);
    }
    expect(bad.length, `${bad.length} mismatches:\n${bad.slice(0, 5).join("\n")}`).toBe(0);
  });

  it(`HSExposureCA, HSExposureCB and ExposureCN (${cases.hse.length} cases)`, () => {
    const bad: string[] = [];
    for (const c of cases.hse) {
      const s = parse(c.text);
      const where = `${c.kind} radius=${c.radius} offset=${c.offset}`;
      const { result: got, error, warnings } = captureWarnings(() => {
        const hse = c.kind === "CA" ? new HSExposureCA(s.get(0), c.radius, c.offset)
          : c.kind === "CB" ? new HSExposureCB(s.get(0), c.radius, c.offset)
            : new ExposureCN(s.get(0), c.radius, c.offset);
        const out: { shape: MapShape; caCb?: number[][][]; pymol?: string } = { shape: mapShape(hse as never) };
        if (c.kind !== "CN") out.caCb = (hse as HSExposureCA).caCbList.map(([ca, cb]) => [ca.getArray(), cb.getArray()]);
        if (c.kind === "CA") out.pymol = (hse as HSExposureCA).pcbVectorsPymol();
        return out;
      });
      const exc = error === undefined ? undefined : { type: (error as Error).name, msg: (error as Error).message };
      // A case that records no map at all is one the calculation refused.
      const wantExc = c.exc;
      if (wantExc !== undefined || exc !== undefined) {
        if (!excOk(wantExc, exc)) bad.push(`${where}: want ${JSON.stringify(wantExc)} got ${JSON.stringify(exc)}`);
        if (!same(c.warnings, warnings.map((w) => w.message))) bad.push(`${where} warnings: want ${JSON.stringify(c.warnings)} got ${JSON.stringify(warnings.map((w) => w.message))}`);
        continue;
      }
      const want = c.result ?? (c.value as MapShape | undefined);
      if (want && !same(want, got!.shape)) bad.push(`${where} map: want ${JSON.stringify(want).slice(0, 240)} got ${JSON.stringify(got!.shape).slice(0, 240)}`);
      if (c.xtra !== undefined) {
        const xtra: unknown[] = [];
        for (const m of s.childList) for (const ch of m.childList) for (const r of ch.childList) {
          const keys = Object.keys(r.xtra as Record<string, unknown>);
          if (keys.length) xtra.push([r.getFullId(), keys.sort().map((k) => [k, num((r.xtra as Record<string, unknown>)[k])])]);
        }
        if (!same(c.xtra, xtra)) bad.push(`${where} xtra: want ${JSON.stringify(c.xtra).slice(0, 200)} got ${JSON.stringify(xtra).slice(0, 200)}`);
      }
      if (c.ca_cb !== undefined && !same(c.ca_cb, got!.caCb)) bad.push(`${where} ca_cb: want ${JSON.stringify(c.ca_cb).slice(0, 200)} got ${JSON.stringify(got!.caCb).slice(0, 200)}`);
      if (c.pymol !== undefined) {
        const wantText = c.pymol === null ? "" : c.pymol;
        if (wantText !== got!.pymol) bad.push(`${where} pymol: want ${JSON.stringify(wantText).slice(0, 200)} got ${JSON.stringify(got!.pymol).slice(0, 200)}`);
      }
      const names = warnings.map((w) => w.message);
      if (!same(c.warnings, names)) bad.push(`${where} warnings: want ${JSON.stringify(c.warnings)} got ${JSON.stringify(names)}`);
    }
    expect(bad.length, `${bad.length} mismatches:\n${bad.slice(0, 5).join("\n")}`).toBe(0);
  });

  it(`qcp and QCPSuperimposer (${cases.qcp.length} cases)`, () => {
    const bad: string[] = [];
    const centred = (rows: number[][]): number[][] => {
      const com = [0, 1, 2].map((k) => rows.reduce((t, r) => t + (r[k] ?? 0), 0) / rows.length);
      return rows.map((r) => r.map((v, k) => v - com[k]!));
    };
    for (const c of cases.qcp) {
      if (c.fn === "qcp") {
        const got = runWithStdout(() => {
          const [rmsd, rot, q] = qcp(centred(c.a), centred(c.b), c.a.length);
          return [rmsd, rot, q];
        });
        const ok = c.exc ? excOk(c.exc, got.exc)
          : got.exc === undefined && (c.stdout ?? "") === (got.stdout ?? "")
            && rmsOk((c.value as unknown[])[0], (got.value as unknown[])[0])
            && same((c.value as unknown[]).slice(1), (got.value as unknown[]).slice(1));
        if (!ok) bad.push(`qcp n=${c.a.length}: want ${JSON.stringify({ value: c.value, exc: c.exc, stdout: c.stdout }).slice(0, 240)} got ${JSON.stringify(got).slice(0, 240)}`);
        continue;
      }
      if (c.fn === "flow") {
        const sup = new QCPSuperimposer();
        c.flow!.forEach((step, i) => {
          const want = c.steps![i]!;
          const act = (): unknown => {
            switch (step) {
              case "set": return sup.set(c.a, c.b);
              case "run": return sup.run();
              case "apply": return sup.apply([...parse("ATOM      1  CA  ALA A   1       0.000   0.000   0.000  1.00 10.00           C\n").getAtoms()]);
              case "get_rms": return sup.getRms();
              case "get_rotran": return sup.getRotran();
              case "get_transformed": return sup.getTransformed();
              default: return sup.getInitRms();
            }
          };
          const got = want.stdout === undefined ? run(act) : runWithStdout(act);
          const ok = step === "get_rms" && want.value !== undefined && got.value !== undefined
            ? rmsOk(want.value, got.value) : guardOk(want, got);
          if (!ok) bad.push(`flow ${c.flow!.join(",")} step ${step}: want ${JSON.stringify(want).slice(0, 200)} got ${JSON.stringify(got).slice(0, 200)}`);
        });
        continue;
      }
      // Driven through atoms.
      const s1 = parse(c.text!), s2 = parse(c.text!);
      const fixed = [...s1.getAtoms()];
      const moving = [...s2.getAtoms()].slice(0, c.nmove!);
      const sup = new QCPSuperimposer();
      const gotSet = runWithStdout(() => sup.setAtoms(fixed, moving));
      if (!guardOk(c.set_atoms!, gotSet)) bad.push(`set_atoms: want ${JSON.stringify(c.set_atoms).slice(0, 200)} got ${JSON.stringify(gotSet).slice(0, 200)}`);
      const gotRms = run(() => sup.rms);
      if (!(c.rms!.value !== undefined && gotRms.value !== undefined ? rmsOk(c.rms!.value, gotRms.value) : guardOk(c.rms!, gotRms))) bad.push(`rms: want ${JSON.stringify(c.rms).slice(0, 160)} got ${JSON.stringify(gotRms).slice(0, 160)}`);
      const gotApply = run(() => { sup.apply(moving); return moving.map((a: any) => [...a.coord]); });
      if (!guardOk(c.apply!, gotApply)) bad.push(`apply: want ${JSON.stringify(c.apply).slice(0, 200)} got ${JSON.stringify(gotApply).slice(0, 200)}`);
    }
    expect(bad.length, `${bad.length} mismatches:\n${bad.slice(0, 5).join("\n")}`).toBe(0);
  });

  it(`Dice: ChainSelector and extract (${cases.dice.length} cases)`, () => {
    const bad: string[] = [];
    for (const c of cases.dice) {
      const s = parse(c.text);
      const sel = new ChainSelector(c.chain, c.start, c.end, c.model);
      const { result: answers = [], warnings } = captureWarnings(() => {
        const out: [string, unknown, number][] = [];
        for (const m of s.childList) {
          out.push(["M", m.getFullId(), sel.acceptModel(m)]);
          for (const ch of m.childList) {
            out.push(["C", ch.getFullId(), sel.acceptChain(ch)]);
            for (const r of ch.childList) {
              out.push(["R", r.getFullId(), sel.acceptResidue(r)]);
              for (const at of r as Iterable<any>) out.push(["A", at.getFullId(), sel.acceptAtom(at)]);
            }
          }
        }
        return out;
      });
      const where = `chain=${c.chain} ${c.start}-${c.end} model=${c.model}`;
      if (!same(c.answers, answers)) {
        const i = c.answers.findIndex((a, k) => !same(a, answers[k]));
        bad.push(`${where} answers[${i}]: want ${JSON.stringify(c.answers[i])} got ${JSON.stringify(answers[i])}`);
      }
      if (!same(c.accept_warnings, warnings.map((w) => w.message))) {
        bad.push(`${where} accept warnings: want ${JSON.stringify(c.accept_warnings)} got ${JSON.stringify(warnings.map((w) => w.message))}`);
      }
      const { result: text = {}, warnings: w2 } = captureWarnings(() => run(() => extract(s, c.chain, c.start, c.end)));
      if (!guardOk(c.extract, text)) bad.push(`${where} extract: want ${JSON.stringify(c.extract).slice(0, 200)} got ${JSON.stringify(text).slice(0, 200)}`);
      if (!same(c.extract_warnings, w2.map((w) => w.message))) {
        bad.push(`${where} extract warnings: want ${JSON.stringify(c.extract_warnings)} got ${JSON.stringify(w2.map((w) => w.message))}`);
      }
    }
    expect(bad.length, `${bad.length} mismatches:\n${bad.slice(0, 5).join("\n")}`).toBe(0);
  });

  it(`StructureAlignment (${cases.salign.length} cases)`, () => {
    const bad: string[] = [];
    for (const c of cases.salign) {
      const m1 = c.how === "no-models" ? null : parse(c.text1).get(0);
      const m2 = parse(c.text2).get(0);
      const given = c.given === null ? null
        : c.given.kind === "msa" ? new MultipleSeqAlignment(c.given.rows.map((row, i) => new SeqRecord(new Seq(row), i === 0 ? "one" : "two")))
          : c.given.kind === "pairwise" ? new PairwiseAligner({ scoring: "blastp" }).align(new Seq(c.given.rows[0]!), new Seq(c.given.rows[1]!)).get(0)
            : (c.given.rows[0] as unknown);
      const aligner = c.how === "both" || c.how === "aligner" ? new PairwiseAligner({ scoring: "blastp" })
        : c.how === "bad-aligner" ? ("blastp" as unknown) : null;
      const { result: got = {}, warnings } = captureWarnings(() => run(() => {
        const sa = new StructureAlignment(given as never, m1, m2, 0, 1, aligner as never);
        return {
          duos: sa.duos.map((duo) => duo.map((r) => (r === null ? null : r.getFullId()))),
          maps: sa.getMaps().map((m) => [...m].map(([k, v]) => [k.getFullId(), v === null ? null : v.getFullId()])
            .sort((x, y) => (JSON.stringify(x) < JSON.stringify(y) ? -1 : 1))),
          iter: [...sa.getIterator()].map((duo) => duo.map((r) => (r === null ? null : r.getFullId()))),
        };
      }));
      const where = `how=${c.how}`;
      if (c.exc) {
        if (!excOk(c.exc, got.exc)) bad.push(`${where}: want ${JSON.stringify(c.exc)} got ${JSON.stringify(got.exc ?? got.value)}`);
      } else if (got.exc) {
        bad.push(`${where}: want a result, got ${JSON.stringify(got.exc)}`);
      } else {
        const value = got.value as { duos: unknown[]; maps: unknown[]; iter: unknown[] };
        if (!same(c.duos, value.duos)) bad.push(`${where} duos: want ${JSON.stringify(c.duos).slice(0, 200)} got ${JSON.stringify(value.duos).slice(0, 200)}`);
        if (!same(c.maps, value.maps)) bad.push(`${where} maps: want ${JSON.stringify(c.maps).slice(0, 200)} got ${JSON.stringify(value.maps).slice(0, 200)}`);
        if (!same(c.iter, value.iter)) bad.push(`${where} iter: want ${JSON.stringify(c.iter).slice(0, 200)} got ${JSON.stringify(value.iter).slice(0, 200)}`);
      }
      if (!same(c.warnings, warnings.map((w) => w.message))) {
        bad.push(`${where} warnings: want ${JSON.stringify(c.warnings)} got ${JSON.stringify(warnings.map((w) => w.message))}`);
      }
    }
    expect(bad.length, `${bad.length} mismatches:\n${bad.slice(0, 5).join("\n")}`).toBe(0);
  });
});
