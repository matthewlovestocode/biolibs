/** Runs the example in this package's README, so that what is published cannot drift from what the package does. */
import { HSP, HSPFragment, Hit, QueryResult } from "@biolibs/searchio";
import { describe, expect, it } from "vitest";

describe("README: the model", () => {
  it("builds a query result from a fragment up, and reads it back down", () => {
    const fragment = new HSPFragment("gi|123|", "query1", "ACGT-ACGT", "ACGTTACGT");
    fragment.hitStart = 10;
    fragment.hitEnd = 18;
    const hsp = new HSP([fragment]);
    hsp.evalue = 1.5e-22;
    hsp.bitscore = 98.4;
    const qresult = new QueryResult([new Hit([hsp])]);
    expect(qresult.id).toBe("query1");
    expect(qresult.get(0).id).toBe("gi|123|");
    expect(qresult.get("gi|123|").get(0).alnSpan).toBe(9);
    expect(qresult.toString()).toContain("gi|123|");
    expect(qresult.get({ start: 0, stop: 1 }).length).toBe(1);
    expect(qresult.has("gi|123|")).toBe(true);
    expect(new HSP([new HSPFragment()]).evalue).toBeUndefined();
    qresult.id = "renamed";
    expect(fragment.query?.id).toBe("renamed");
  });
});
