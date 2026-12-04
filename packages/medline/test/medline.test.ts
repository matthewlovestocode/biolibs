/**
 * Replays the Bio.Medline golden cases (reference/golden/gen_medline_cases.py): every record `parse` gave
 * before it finished or failed, and what `read` gave, must be what Biopython 1.88 gave for the same input.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse, read, type Record } from "../src/index.js";
import { apply, call, canon, collect, want, type Edit, type Exc } from "./replay.js";

interface Result { out?: unknown[]; v?: unknown; exc?: Exc }
interface Case { src: [string, ...(Edit | string)[]]; lines?: string[]; parse: Result; read: Result }
interface Golden { files: { [name: string]: string }; cases: Case[] }

const golden = JSON.parse(readFileSync(new URL("./golden/medline.json", import.meta.url), "utf8")) as Golden;

/** A record as the generator records it: its keys and values in order. */
const enc = (r: Record): unknown => [...r.entries()];

describe("Bio.Medline golden cases", () => {
  it(`parse and read agree with Biopython on ${golden.cases.length} inputs`, () => {
    const bad: string[] = [];
    for (const c of golden.cases) {
      const source = c.lines ?? apply(golden.files[c.src[0]]!, c.src.slice(1).filter((e) => typeof e !== "string") as Edit[]);
      const got = { parse: collect(() => parse(source), enc), read: call(() => read(source), enc) };
      const wanted = { parse: want(c.parse), read: want(c.read) };
      if (canon(got) !== canon(wanted)) bad.push(`${JSON.stringify(c.src)}\n  want ${JSON.stringify(wanted).slice(0, 300)}\n  got  ${JSON.stringify(got).slice(0, 300)}`);
    }
    expect(bad.slice(0, 5)).toEqual([]);
    expect(bad.length).toBe(0);
  });
});
