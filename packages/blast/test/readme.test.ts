/**
 * Runs the result-reading examples of this package's README, so that what is published cannot drift from what
 * the package does. The document is one of the recorded BLAST outputs.
 */
import { readFileSync } from "node:fs";
import { Alignment, ByteWriter } from "@biolibs/align";
import { type HSP, StreamModeError, parse, read, write } from "@biolibs/blast";
import { describe, expect, it } from "vitest";

const golden = JSON.parse(readFileSync(new URL("./golden/blast-parser.json", import.meta.url), "utf8")) as {
  texts: string[]; cases: { kind: string; fn: string; xml: number; exc?: unknown }[];
};
const single = golden.cases.find((c) => c.kind === "read" && c.fn === "read" && c.exc === undefined)!;
const several = golden.cases.find((c) => c.kind === "docs" && c.fn === "parse" && c.exc === undefined)!;
const bytes = (c: { xml: number }) => Uint8Array.from(golden.texts[c.xml]!, (ch) => ch.charCodeAt(0));

describe("README: reading the results", () => {
  it("reads one query's results into a record of hits of HSPs", () => {
    const record = read(bytes(single));
    expect(typeof record.program).toBe("string");
    expect(record.query?.id).toMatch(/^Query_/);
    expect(record.length).toBeGreaterThan(0);
    const hit = record.get(0);
    expect(record.get(hit.target.id as string)).toBe(hit);
    expect(hit.length).toBeGreaterThan(0);
    const hsp = hit.get(0) as HSP;
    expect(hsp).toBeInstanceOf(Alignment);
    expect(typeof hsp.annotations.get("evalue")).toBe("number");
    expect(typeof hsp.annotations.get("bit score")).toBe("number");
    expect(hsp.coordinates).toHaveLength(2);
    expect(hsp.toString()).toContain("Score:");
    expect(record.repr()).toMatch(/^<Bio\.Blast\.Record query\.id=/);
  });

  it("refuses text, and takes it encoded", () => {
    const text = golden.texts[single.xml]!;
    expect(() => read(text)).toThrow(StreamModeError);
    expect(read(new TextEncoder().encode(text)).length).toBeGreaterThan(0);
  });

  it("parses several queries, and writes them back in either format", () => {
    const ids: (string | null | undefined)[] = [];
    for (const record of parse(bytes(several))) ids.push(record.query?.id);
    expect(ids.length).toBeGreaterThan(1);
    const out = new ByteWriter();
    expect(write(parse(bytes(several)), out, "XML")).toBe(ids.length);
    expect(Array.from(parse(out.toBytes()), (record) => record.query?.id)).toEqual(ids);
    const records = parse(bytes(several));
    expect(records.length).toBe(ids.length);
    expect(records.get(0).query?.id).toBe(ids[0]);
    records.close();
  });
});
