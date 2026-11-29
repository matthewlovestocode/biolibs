/**
 * Replays the golden cases for Bio.SearchIO's Exonerate formats — its printed alignments and its vulgar and cigar
 * lines (reference/golden/gen_searchio_exonerate_cases.py), through the replay every format shares.
 */
import { parse } from "@biolibs/searchio";
import { describe, expect, it } from "vitest";
import { replay, textOf } from "./replay.js";

const golden = replay("exonerate", "Bio.SearchIO Exonerate formats (golden)");

describe("Bio.SearchIO Exonerate files with nothing in them for a reader", () => {
  it("yield nothing where Biopython goes on looking for ever", () => {
    const hanging = golden.cases.filter((c) => c.kind === "parse" && c.hang === true);
    expect(hanging.length).toBeGreaterThan(0);
    for (const c of hanging) expect([...parse(textOf(c.src, golden), c.fmt)], JSON.stringify(c.src)).toEqual([]);
  });
});
