/**
 * Runs every code block in this package's README, so the published examples cannot drift.
 *
 * Each `it` mirrors one section; the assertions are the outputs the README prints as comments.
 */
import { Enzyme } from "@biolibs/kegg";
import { describe, expect, it } from "vitest";

describe("the README's examples", () => {
  it("Reading and writing", () => {
    const text = [
      "ENTRY       EC 1.1.1.1                  Enzyme",
      "NAME        alcohol dehydrogenase;",
      "            ADH",
      "CLASS       Oxidoreductases",
      "GENES       HSA: 124(ADH1A) 125(ADH1B)",
      "///",
      "",
    ].join("\n");
    const record = Enzyme.read(text);
    expect(record.entry).toBe("1.1.1.1");
    expect(record.name).toEqual(["alcohol dehydrogenase", "ADH"]);
    expect(record.classname).toEqual(["Oxidoreductases"]);
    expect(record.genes).toEqual([["HSA", ["124", "125"]]]);
    expect(record.toString()).toBe(
      [
        "ENTRY       EC 1.1.1.1",
        "NAME        alcohol dehydrogenase",
        "            ADH",
        "CLASS       Oxidoreductases",
        "GENES       HSA: 124 125",
        "///",
      ].join("\n"),
    );
    expect([...Enzyme.parse(text + text)].length).toBe(2);
  });
});
