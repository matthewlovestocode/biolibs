/**
 * Replays the Bio.bgzf golden cases (reference/golden/gen_bgzf_cases.py). Each reader and writer case is a
 * list of steps run against one object; what every step returned or raised, and what `tell()` said after it,
 * must be what Biopython 1.88 gave.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sha1 } from "@biolibs/core";
import { BgzfReader, BgzfWriter, BytesIO, bgzfBlocks, latin1Encode, makeVirtualOffset, open, splitVirtualOffset } from "../src/index.js";

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type Exc = [type: string, msg: string];
interface Res { v?: Json; exc?: Exc; tell?: Res }
type Edit = ["cut", number] | ["sub", number, number] | ["del", number];
type Src = [string, ...Edit[]];
type Step = [string, ...Json[]];
interface ReaderCase { src: Src; mode: string; max_cache: number; at: number; via: string; steps: Step[]; results?: Res[]; exc?: Exc; cls?: string }
interface WriterCase { mode: string; level: number; via: string; steps: Step[]; initial?: string; at?: number; results?: Res[]; exc?: Exc; final?: Json; cls?: string }
interface Golden {
  files: { [name: string]: string };
  blobs: { [key: string]: { b?: string; s?: string } };
  offsets: ({ fn: "make" | "split"; args: number[] } & Res)[];
  blocks: { src: Src; at: number; out: number[][]; exc?: Exc }[];
  readers: ReaderCase[];
  writers: WriterCase[];
  trips: { data: string; level: number; chunk: number | null; file: Json }[];
}

const golden = JSON.parse(readFileSync(new URL("./golden/bgzf.json", import.meta.url), "utf8")) as Golden;

/** Bytes from the hex the generator writes. */
const bytes = (hex: string): Uint8Array =>
  Uint8Array.from({ length: hex.length / 2 }, (_, i) => Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16));

/** Hex, to compare with what Python recorded. */
const hex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

/** Values longer than this are recorded as a length and a digest. */
const LONG = 400;

const files = new Map(Object.entries(golden.files).map(([k, v]) => [k, bytes(v)]));

/** The bytes a file reference stands for: a name, then edits. */
function contents(src: Src): Uint8Array {
  let data = files.get(src[0])!;
  for (const e of src.slice(1) as Edit[]) {
    if (e[0] === "cut") data = data.slice(0, e[1]);
    else if (e[0] === "sub") { data = data.slice(); data[e[1]] = e[2]; }
    else data = Uint8Array.from([...data.subarray(0, e[1]), ...data.subarray(e[1] + 1)]);
  }
  return data;
}

/** A returned value in the shape the generator's `enc` gives it. */
function enc(v: unknown): Json {
  if (v instanceof Uint8Array) return v.length <= LONG ? { b: hex(v) } : { "b#": [v.length, hex(sha1(v))] };
  if (typeof v === "string") return v.length <= LONG ? { s: v } : { "s#": [v.length, hex(sha1(latin1Encode(v)))] };
  if (Array.isArray(v)) return v.map(enc);
  if (v === undefined) return null;
  return v as Json;
}

/** An error as the generator records one. A missing attribute and a wrong type are one thing here. */
function excOf(e: unknown): Exc {
  const err = e as Error;
  return err.name === "TypeError" || err.name === "AttributeError" ? ["TypeError", ""] : [err.name, err.message];
}

/** What Biopython recorded, with the same allowance. */
const wantExc = (e: Exc): Exc => (e[0] === "TypeError" || e[0] === "AttributeError" ? ["TypeError", ""] : e);

/**
 * Apple's zlib words one error in a way stock zlib does not (see core's inflate-partial test); the port says
 * which kind of code was wrong, as stock zlib does.
 */
const APPLE = "Error -3 while decompressing data: invalid literal/length/distance code";
const STOCK = ["Error -3 while decompressing data: invalid literal/length code", "Error -3 while decompressing data: invalid distance code"];

/** Run something and record what came of it. */
function attempt(f: () => unknown): Res {
  try {
    return { v: enc(f()) };
  } catch (e) {
    return { exc: excOf(e) };
  }
}

/** A recorded outcome, made comparable with one of the port's. */
function wanted(r: Res, got: Res): Res {
  const out: Res = r.exc !== undefined ? { exc: wantExc(r.exc) } : { v: r.v as Json };
  if (out.exc !== undefined && out.exc[1] === APPLE && got.exc !== undefined && STOCK.includes(got.exc[1])) out.exc = got.exc;
  if (r.tell !== undefined) out.tell = wanted(r.tell, got.tell ?? {});
  return out;
}

describe("Bio.bgzf", () => {
  it(`makes and splits virtual offsets (${golden.offsets.length} cases)`, () => {
    for (const c of golden.offsets) {
      const got = attempt(() => (c.fn === "make" ? makeVirtualOffset(c.args[0]!, c.args[1]!) : splitVirtualOffset(c.args[0]!)));
      expect(got, `${c.fn}(${c.args.join(", ")})`).toEqual(wanted(c, got));
    }
  });

  it("refuses a virtual offset a JavaScript number cannot hold", () => {
    expect(makeVirtualOffset(2 ** 37 - 1, 65535)).toBe(2 ** 53 - 1);
    expect(() => makeVirtualOffset(2 ** 37, 0)).toThrow(/too large for a JavaScript number/);
    expect(() => makeVirtualOffset(2 ** 48, 0)).toThrow("Require 0 <= block_start_offset < 2**48, got 281474976710656");
  });

  it(`lists a file's blocks (${golden.blocks.length} cases)`, () => {
    const bad: string[] = [];
    for (const c of golden.blocks) {
      const out: number[][] = [];
      let exc: Exc | undefined;
      try {
        const handle = new BytesIO(contents(c.src));
        handle.seek(c.at);
        for (const row of bgzfBlocks(handle)) out.push(row);
      } catch (e) {
        exc = excOf(e);
      }
      let want = c.exc === undefined ? undefined : wantExc(c.exc);
      if (want !== undefined && want[1] === APPLE && exc !== undefined && STOCK.includes(exc[1])) want = exc;
      if (JSON.stringify([out, exc]) !== JSON.stringify([c.out, want])) bad.push(`${JSON.stringify(c.src)} at ${c.at}: want ${JSON.stringify([c.out, want]).slice(0, 200)} got ${JSON.stringify([out, exc]).slice(0, 200)}`);
    }
    expect(bad.length, `${bad.length} differ\n${bad.slice(0, 10).join("\n")}`).toBe(0);
  });

  it("lists the blocks of plain bytes, and refuses a reader", () => {
    expect([...bgzfBlocks(files.get("hand")!)].map((r) => r[3])).toEqual([4, 0, 9, 6]);
    const reader = new BgzfReader(files.get("text")!);
    expect(() => [...bgzfBlocks(reader as unknown as Uint8Array)]).toThrow(new TypeError("Function BgzfBlocks expects a binary handle"));
  });

  /** One reader step, by the name the generator gave it. */
  function readerStep(r: BgzfReader, text: boolean, [op, ...args]: Step): unknown {
    switch (op) {
      case "read": return r.read(...(args as [number]));
      case "readline": return r.readline();
      case "next": return r.nextLine();
      case "seek": return r.seek(args[0] as number);
      case "tell": return r.tell();
      case "close": return r.close();
      case "seekable": return r.seekable();
      case "isatty": return r.isatty();
      case "fileno": return r.fileno();
      case "with": r.close(); return true;
      case "lines": {
        const out: (Uint8Array | string)[] = [];
        for (const line of r) {
          out.push(line);
          if (out.length >= (args[0] as number)) break;
        }
        return [out.length, text ? out.join("") : Uint8Array.from(out.flatMap((l) => [...(l as Uint8Array)]))];
      }
      default: throw new Error(`unknown step ${op}`);
    }
  }

  it(`reads as Biopython reads (${golden.readers.length} readers, ${golden.readers.reduce((n, c) => n + (c.results?.length ?? 0), 0)} steps)`, () => {
    const bad: string[] = [];
    golden.readers.forEach((c, n) => {
      const label = `reader ${n}: ${JSON.stringify(c.src)} mode ${JSON.stringify(c.mode)} cache ${c.max_cache} at ${c.at} via ${c.via}`;
      let reader: BgzfReader;
      try {
        if (c.via === "open") reader = open(contents(c.src), c.mode) as BgzfReader;
        else {
          const handle = new BytesIO(contents(c.src));
          handle.seek(c.at);
          reader = new BgzfReader(handle, { mode: c.mode, maxCache: c.max_cache });
        }
      } catch (e) {
        let want = c.exc === undefined ? undefined : wantExc(c.exc);
        const got = excOf(e);
        if (want !== undefined && want[1] === APPLE && STOCK.includes(got[1])) want = got;
        if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(`${label}\n  want ${JSON.stringify(c.exc ?? "a reader")}\n  got  ${JSON.stringify(got)}`);
        return;
      }
      if (c.cls !== undefined || !(reader instanceof BgzfReader)) {
        // `open` with a write mode gives a writer; the steps are not for it.
        if ((reader as object).constructor.name !== c.cls) bad.push(`${label}: want a ${c.cls}, got a ${(reader as object).constructor.name}`);
        return;
      }
      if (c.exc !== undefined) { bad.push(`${label}\n  want ${JSON.stringify(c.exc)}\n  got a reader`); return; }
      const text = !c.mode.toLowerCase().includes("b");
      for (let i = 0; i < c.steps.length; i++) {
        const got = attempt(() => readerStep(reader, text, c.steps[i]!));
        got.tell = attempt(() => reader.tell());
        const want = wanted(c.results![i]!, got);
        if (JSON.stringify(got) !== JSON.stringify(want)) {
          bad.push(`${label}, step ${i} ${JSON.stringify(c.steps[i])}\n  want ${JSON.stringify(want).slice(0, 300)}\n  got  ${JSON.stringify(got).slice(0, 300)}`);
          break;
        }
      }
    });
    expect(bad.length, `${bad.length} differ\n${bad.slice(0, 10).join("\n")}`).toBe(0);
  });

  /** What a write step writes. */
  const blob = (key: string): Uint8Array | string => {
    const v = golden.blobs[key]!;
    return v.b !== undefined ? bytes(v.b) : v.s!;
  };

  it(`writes as Biopython writes (${golden.writers.length} writers, ${golden.writers.reduce((n, c) => n + (c.results?.length ?? 0), 0)} steps)`, () => {
    const bad: string[] = [];
    golden.writers.forEach((c, n) => {
      const label = `writer ${n}: mode ${JSON.stringify(c.mode)} level ${c.level} via ${c.via}`;
      const initial = c.initial === undefined ? undefined : bytes(c.initial);
      let writer: BgzfWriter;
      try {
        if (c.via === "fileobj") {
          const handle = new BytesIO(initial);
          if (c.at !== undefined) handle.seek(c.at);
          writer = new BgzfWriter(handle, { mode: c.mode, compresslevel: c.level });
        } else if (c.via === "open") writer = open(initial, c.mode) as BgzfWriter;
        else writer = new BgzfWriter(initial, { mode: c.mode, compresslevel: c.level });
      } catch (e) {
        const got = excOf(e);
        if (JSON.stringify(got) !== JSON.stringify(c.exc === undefined ? undefined : wantExc(c.exc))) bad.push(`${label}\n  want ${JSON.stringify(c.exc ?? "a writer")}\n  got  ${JSON.stringify(got)}`);
        return;
      }
      if (c.cls !== undefined || !(writer instanceof BgzfWriter)) {
        if ((writer as object).constructor.name !== c.cls) bad.push(`${label}: want a ${c.cls}, got a ${(writer as object).constructor.name}`);
        return;
      }
      if (c.exc !== undefined) { bad.push(`${label}\n  want ${JSON.stringify(c.exc)}\n  got ${writer.constructor.name}`); return; }
      for (let i = 0; i < c.steps.length; i++) {
        const [op, ...args] = c.steps[i]!;
        const got = attempt(() => {
          switch (op) {
            case "write": return writer.write(blob(args[0] as string));
            case "flush": return writer.flush();
            case "tell": return writer.tell();
            case "close": return writer.close();
            case "seekable": return writer.seekable();
            case "isatty": return writer.isatty();
            case "fileno": return writer.fileno();
            case "with": writer.close(); return true;
            default: throw new Error(`unknown step ${op}`);
          }
        });
        if (c.via === "fileobj") got.tell = attempt(() => writer.tell());
        const want = wanted(c.results![i]!, got);
        if (JSON.stringify(got) !== JSON.stringify(want)) {
          bad.push(`${label}, step ${i} ${JSON.stringify(c.steps[i])}\n  want ${JSON.stringify(want).slice(0, 300)}\n  got  ${JSON.stringify(got).slice(0, 300)}`);
          return;
        }
      }
      const final = enc(writer.getvalue());
      if (JSON.stringify(final) !== JSON.stringify(c.final)) bad.push(`${label}: the file differs\n  want ${JSON.stringify(c.final).slice(0, 200)}\n  got  ${JSON.stringify(final).slice(0, 200)}`);
    });
    expect(bad.length, `${bad.length} differ\n${bad.slice(0, 10).join("\n")}`).toBe(0);
  });

  it(`reads back what it writes, which is what Biopython writes (${golden.trips.length} round trips)`, () => {
    for (const c of golden.trips) {
      const data = blob(c.data) as Uint8Array;
      const writer = new BgzfWriter(undefined, { compresslevel: c.level });
      if (c.chunk === null) writer.write(data);
      else for (let i = 0; i < data.length; i += c.chunk) writer.write(data.subarray(i, i + c.chunk));
      writer.close();
      const file = writer.getvalue();
      expect(enc(file)).toEqual(c.file);
      const reader = new BgzfReader(file, { mode: "rb" });
      const back: number[] = [];
      for (;;) {
        const part = reader.read(50000) as Uint8Array;
        if (part.length === 0) break;
        back.push(...part);
      }
      expect(hex(sha1(Uint8Array.from(back)))).toBe(hex(sha1(data)));
    }
  });
});
