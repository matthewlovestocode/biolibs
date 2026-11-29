/**
 * Replays the golden cases for Bio.SearchIO's Infernal formats — its table of hits in each of its three layouts, and
 * its report (reference/golden/gen_searchio_infernal_cases.py), through the replay every format shares.
 */
import { parse } from "@biolibs/searchio";
import { describe, expect, it } from "vitest";
import { replay, textOf } from "./replay.js";

const golden = replay("infernal", "Bio.SearchIO Infernal formats (golden)");

describe("Bio.SearchIO Infernal reports that stop short", () => {
  it("are an error where Biopython reads the end of the file for ever", () => {
    const hanging = golden.cases.filter((c) => c.kind === "parse" && c.hang === true);
    expect(hanging.length).toBeGreaterThan(0);
    for (const c of hanging) expect(() => [...parse(textOf(c.src, golden), c.fmt)], JSON.stringify(c.src)).toThrow("Unexpected end of file");
  });
});
