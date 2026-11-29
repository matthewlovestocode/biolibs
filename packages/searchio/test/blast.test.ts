/**
 * Replays the golden cases for Bio.SearchIO's functions and its BLAST formats
 * (reference/golden/gen_searchio_blast_cases.py), through the replay every format shares, and adds what is asked
 * of the functions themselves: what each says of a format that is not one.
 */
import { HSP, HSPFragment, Hit, QueryResult, TextSink, convert, parse, read, write } from "@biolibs/searchio";
import { describe, expect, it } from "vitest";
import { type Exc, normal, outcome, replay } from "./replay.js";

const golden = replay("blast", "Bio.SearchIO BLAST formats (golden)");

describe("Bio.SearchIO functions", () => {
  it("formats that are not formats", () => {
    const tab = "q\th\t1\t1\t0\t0\t1\t1\t1\t1\t1\t1\n";
    for (const [n, c] of golden.cases.map((c, n) => [n, c] as const).filter(([, c]) => c.kind === "format")) {
      const format = c.format as string | null;
      const got = outcome(() => {
        if (c.fn === "parse") return [...parse(tab, format)];
        if (c.fn === "read") return read(tab, format);
        if (c.fn === "write") return write([], new TextSink(), format);
        if (c.fn === "convert_in") return convert(tab, format, new TextSink(), "blast-tab");
        return convert(tab, "blast-tab", new TextSink(), format);
      });
      expect(got.exc, `case ${n}: ${String(c.fn)} ${JSON.stringify(format)}`).toEqual(normal(c.exc as Exc | undefined));
    }
  });

  it("the model classes are the ones the readers make", () => {
    const qresult = read("q1\th1\t100.00\t4\t0\t0\t1\t4\t10\t13\t1e-5\t20.0\n", "blast-tab");
    expect(qresult).toBeInstanceOf(QueryResult);
    expect(qresult.get(0)).toBeInstanceOf(Hit);
    expect(qresult.get(0).get(0)).toBeInstanceOf(HSP);
    expect(qresult.get(0).get(0).get(0)).toBeInstanceOf(HSPFragment);
  });
});
