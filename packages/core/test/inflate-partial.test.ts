/**
 * Replays the cut-short and corrupted DEFLATE cases (reference/golden/gen_inflate_cases.py): Python's
 * `zlib.decompressobj(-15)` says what each stream gives, and the port must give the same bytes or the same error.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { crc32, inflateRawPartial } from "../src/index.js";

interface Case { in: string; out?: string; eof?: boolean; consumed?: number; error?: string }

/** Bytes from the hex the generator writes. */
const bytes = (hex: string): Uint8Array =>
  Uint8Array.from({ length: hex.length / 2 }, (_, i) => Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16));

/** Hex, to compare with what Python recorded. */
const hex = (b: Uint8Array): string => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");

/**
 * The zlib Apple ships has its own fast path, which reports a code that stands for nothing as "invalid
 * literal/length/distance code" without saying which of the two it was. Stock zlib says which, and so does the
 * port; where the cases were recorded on a Mac, either of stock zlib's two messages answers Apple's one.
 */
const APPLE = "Error -3 while decompressing data: invalid literal/length/distance code";
const STOCK = ["Error -3 while decompressing data: invalid literal/length code", "Error -3 while decompressing data: invalid distance code"];

/** What the port makes of a stream, in the generator's own shape. */
function ask(c: Case): Case {
  try {
    const r = inflateRawPartial(bytes(c.in));
    return { in: c.in, out: hex(r.data), eof: r.finished, consumed: r.consumed };
  } catch (e) {
    return { in: c.in, error: (e as Error).message };
  }
}

describe("zlib inflate of streams that stop early or are wrong", () => {
  const { cases } = JSON.parse(readFileSync(new URL("./golden/inflate-partial.json", import.meta.url), "utf8")) as { cases: Case[] };

  it(`gives the bytes or the error Python's decompressobj gives (${cases.length} cases)`, () => {
    const bad: string[] = [];
    for (const c of cases) {
      const got = ask(c);
      if (c.error === APPLE && got.error !== undefined && STOCK.includes(got.error)) continue;
      if (JSON.stringify(got) !== JSON.stringify({ in: c.in, ...(c.error === undefined ? { out: c.out, eof: c.eof, consumed: c.consumed } : { error: c.error }) })) {
        bad.push(`${c.in.slice(0, 80)}\n  want ${JSON.stringify(c).slice(0, 300)}\n  got  ${JSON.stringify(got).slice(0, 300)}`);
      }
    }
    expect(bad.length, `${bad.length} differ\n` + bad.slice(0, 12).join("\n")).toBe(0);
  });

  it("sums bytes as zlib.crc32 does", () => {
    expect(crc32(new Uint8Array(0))).toBe(0);
    expect(crc32(new TextEncoder().encode("hello"))).toBe(907060870);
    expect(crc32(Uint8Array.from({ length: 256 }, (_, i) => i))).toBe(0x29058c73);
  });
});
