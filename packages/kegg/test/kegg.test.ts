/**
 * Replays the Bio.KEGG golden cases (reference/golden/gen_kegg_cases.py). For each of the three parsers,
 * every record `parse` gave before it finished or failed must be what Biopython 1.88 gave, field by field and
 * as the text `str()` writes; and records built directly must be written as Biopython writes them. Where
 * Biopython's line wrapping never returns, the port has to raise.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Compound, Enzyme, Gene } from "../src/index.js";
import { apply, call, canon, collect, excOf, want, type Edit, type Exc } from "./replay.js";

interface Text { v?: string; exc?: Exc; hang?: true }
interface Rec { fields?: { [k: string]: unknown }; str: Text }
interface Result { out?: Rec[]; v?: Rec; exc?: Exc }
interface Case { src: [string, ...Edit[]]; parse: Result; read?: Result }
interface Golden { files: { [name: string]: string }; cases: Case[]; records: (Rec & { set: [string, unknown][] })[] }

type AnyRecord = Compound.Record | Enzyme.Record | Gene.Record;

/** A record's text, or that Biopython would not have finished writing it. */
function textOf(record: AnyRecord): Text {
  try {
    return { v: record.toString() };
  } catch (e) {
    const exc = excOf(e);
    return exc[0] === "RuntimeError" ? { hang: true } : { exc };
  }
}

/** A record as the generator records it. */
const enc = (record: AnyRecord): Rec => ({ fields: { ...record }, str: textOf(record) });

interface Mod { parse(text: string): Iterable<AnyRecord>; read?(text: string): AnyRecord; Record: new () => AnyRecord }
const MODULES: [string, Mod][] = [["compound", Compound], ["enzyme", Enzyme], ["gene", Gene]];

describe("Bio.KEGG golden cases", () => {
  for (const [name, mod] of MODULES) {
    const golden = JSON.parse(readFileSync(new URL(`./golden/${name}.json`, import.meta.url), "utf8")) as Golden;

    it(`${name}: parse agrees with Biopython on ${golden.cases.length} files`, () => {
      const bad: string[] = [];
      for (const c of golden.cases) {
        const text = apply(golden.files[c.src[0]]!, c.src.slice(1) as Edit[]);
        const got: { parse: unknown; read?: unknown } = { parse: collect(() => mod.parse(text), enc) };
        const wanted: { parse: unknown; read?: unknown } = { parse: want(c.parse) };
        if (c.read !== undefined) {
          got.read = call(() => mod.read!(text), enc);
          wanted.read = want(c.read);
        }
        if (canon(got) !== canon(wanted)) {
          const [g, w] = [canon(got), canon(wanted)];
          let i = 0;
          while (g[i] === w[i]) i += 1;
          bad.push(`${JSON.stringify(c.src)}\n  want …${w.slice(Math.max(0, i - 80), i + 160)}\n  got  …${g.slice(Math.max(0, i - 80), i + 160)}`);
        }
      }
      expect(bad.slice(0, 4)).toEqual([]);
      expect(bad.length).toBe(0);
    });

    it(`${name}: ${golden.records.length} records built directly are written as Biopython writes them`, () => {
      const bad: string[] = [];
      for (const r of golden.records) {
        const record = new mod.Record();
        for (const [field, value] of r.set) (record as unknown as { [k: string]: unknown })[field] = value;
        const got = textOf(record);
        if (canon(got) !== canon(r.str)) bad.push(`${JSON.stringify(r.set).slice(0, 300)}\n  want ${canon(r.str).slice(0, 300)}\n  got  ${canon(got).slice(0, 300)}`);
        if (r.fields !== undefined && canon({ ...record }) !== canon(r.fields)) bad.push(`a new record: want ${canon(r.fields)} got ${canon({ ...record })}`);
      }
      expect(bad.slice(0, 4)).toEqual([]);
      expect(bad.length).toBe(0);
    });
  }
});
