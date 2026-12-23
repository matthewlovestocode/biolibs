/**
 * Runs the code block in this package's README, so the published example cannot drift.
 *
 * The CSV the example reads is the golden file's own fixture, which is what the README's `csvText`
 * stands for.
 */
import { StringHandle, read, write } from "@biolibs/phenotype";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/* eslint-disable @typescript-eslint/no-explicit-any */
const fixtures: any = JSON.parse(
  readFileSync(new URL("./golden/phenotype.json", import.meta.url), "utf8"),
)[0].value;
const csvText: string = fixtures.csv;

describe("the README's example", () => {
  it("reads a plate, fits a well and writes the plate back", () => {
    const plate = read(csvText, "pm-csv");
    expect(plate.id).toBe("PM01");
    expect(plate.size).toBe(6);

    const well = plate.get("A01");
    expect(well.getTimes().slice(0, 3)).toEqual([0, 0.25, 0.5]);
    expect(well.get(0.3)).toBeCloseTo(11.4, 10);

    well.fit();
    expect(well.model).toBe("gompertz");
    expect(Math.round(well.plateau!)).toBe(71);

    const corrected = plate.subtractControl("A01");
    const handle = new StringHandle();
    write(corrected, handle, "pm-json");
    expect(handle.value.startsWith("[{")).toBe(true);
  });
});
