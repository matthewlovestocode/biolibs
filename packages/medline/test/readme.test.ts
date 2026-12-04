/**
 * Runs every code block in this package's README, so the published examples cannot drift.
 *
 * Each `it` mirrors one section; the assertions are the outputs the README prints as comments.
 */
import { parse, read } from "@biolibs/medline";
import { describe, expect, it } from "vitest";

describe("the README's examples", () => {
  it("Reading", () => {
    const text = [
      "PMID- 12230038",
      "TI  - The Bio* toolkits--a brief",
      "      overview.",
      "AU  - Mangalam H",
      "AU  - Stajich J",
      "MH  - Computational",
      "      Biology",
      "",
      "PMID- 16403221",
      "TI  - A high level interface to SCOP and ASTRAL.",
      "",
    ].join("\n");

    const record = read(text);
    expect(record.get("PMID")).toBe("12230038");
    expect(record.get("TI")).toBe("The Bio* toolkits--a brief overview.");
    expect(record.get("AU")).toEqual(["Mangalam H", "Stajich J"]);
    expect(record.get("MH")).toEqual(["Computational Biology"]);
    expect([...record.keys()]).toEqual(["PMID", "TI", "AU", "MH"]);
    expect([...parse(text)].map((r) => r.get("PMID"))).toEqual(["12230038", "16403221"]);
  });
});
