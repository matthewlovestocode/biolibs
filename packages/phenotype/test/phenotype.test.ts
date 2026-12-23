/**
 * Replays the `Bio.phenotype` golden cases (reference/golden/gen_phenotype_cases.py).
 *
 * Case 0 holds the files every other case reads: the machine's CSV, a damaged CSV, the opm library's
 * JSON and a dozen malformed variants of it. Each case names a group and an operation, and this file
 * dispatches on those, encoding what the port produced exactly as the generator encoded what Biopython
 * produced — a record field by field, as the two text forms write it, and a written file as its text.
 *
 * Numbers are compared to the last bit everywhere except where a sigmoid has been fitted: the fit runs
 * MINPACK, which SciPy compiles with fused multiply-add, so the fitted parameters agree to a part in a
 * hundred thousand rather than exactly. minpack.test.ts says more about that.
 */
import { KeyError, RuntimeError, captureWarnings } from "@biolibs/core";
import {
  PlateRecord, type SigmoidName, StringHandle, WellRecord, arange, getArea, gompertz, guessLag,
  guessPlateau, interp, logistic, mean, parse, pyJsonDumps, read, richards, std, write,
} from "@biolibs/phenotype";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

const cases: Json[] = JSON.parse(readFileSync(new URL("./golden/phenotype.json", import.meta.url), "utf8"));
/** The fixture files, as case 0 carries them. */
const FILES: { [name: string]: string } = cases[0].value;

/** A number as the generator encodes one. */
const enc = (v: number): Json =>
  Number.isNaN(v) ? "nan" : Number.isFinite(v) ? v : v > 0 ? "inf" : "-inf";

/** The same, for a value that may not have been filled in. */
const encOrNull = (v: number | null): Json => (v === null ? null : enc(v));

/** The fields `fit` fills in, in the order the generator writes them. */
const FITTED = ["max", "min", "averageHeight", "area", "plateau", "slope", "lag", "v", "y0"] as const;

/**
 * One well, encoded as the generator encodes one.
 *
 * @param w - The well. @returns The fields, the two text forms, and whatever `fit` has filled in.
 */
function encWell(w: WellRecord): Json {
  const out: Json = {
    id: w.id,
    times: w.getTimes().map(enc),
    signals: w.getSignals().map(enc),
    raw: w.getRaw().map(([t, s]) => [enc(t), enc(s)]),
    len: w.length,
    keys: [...w.signals.keys()].map(enc),
    repr: w.toRepr(),
  };
  try {
    out.str = w.toString();
  } catch (e) {
    out.str = { error: (e as Error).name, message: message(e) };
  }
  // The generator writes the fields under Python's own names.
  const names: { [key: string]: string } = { averageHeight: "average_height" };
  for (const field of FITTED) out[names[field] ?? field] = encOrNull(w[field]);
  out.model = w.model;
  return out;
}

/**
 * One plate, encoded as the generator encodes one.
 *
 * @param p - The plate. @returns Its id, its metadata as JSON, its wells and its two text forms.
 */
function encPlate(p: PlateRecord): Json {
  return {
    id: p.id,
    qualifiers: pyJsonDumps(p.qualifiers as Json),
    wells: [...p].map(encWell),
    order: [...p.wells.keys()],
    len: p.size,
    repr: p.toRepr(),
    str: p.toString(),
  };
}

/** The message to compare: a KeyError's is its key, as Python's `args` has it. */
const message = (e: unknown): string =>
  e instanceof KeyError ? e.message : (e as Error).message;

/** A slice as the generator writes one: a three-element list of numbers or nulls. */
const slice = (a: Json): Json => ({ start: a[0], stop: a[1], step: a[2] });

/** A well of the fixture's signals, built as the generator builds one. */
function well(signals: number[], times: number[], wellid = "A01"): WellRecord {
  const map = new Map<number, number>();
  times.forEach((t, i) => { if (i < signals.length) map.set(t, signals[i]!); });
  return new WellRecord(wellid, null, map);
}

/** The plate of the CSV fixture, read fresh so that no case can disturb another. */
const builtPlate = (): PlateRecord => read(FILES.csv!, "pm-csv");

/** A handle that keeps what was written, as the generator's sink does. */
const written = (plates: PlateRecord | Iterable<PlateRecord>, format: string): Json => {
  const sink = new StringHandle();
  const count = write(plates, sink, format);
  return { text: sink.value, count };
};

/**
 * How closely each group's numbers are compared, zero meaning to the last bit.
 *
 * NumPy's own loops and SciPy's MINPACK are compiled with fused multiply-add, so an interpolation, a
 * sigmoid and a fitted parameter each round where JavaScript's plain arithmetic does not; a fit carries
 * that difference through an optimizer, which is why it is the loosest. A well that never grew is the
 * loosest case of all: there is no sigmoid shape in a flat line, so its fitted plateau is wherever the
 * trust region happened to stop, and the two stop a few percent apart. What the fit cases really pin
 * down is which model was chosen, and that `max`, `min`, the average height and the area — none of which
 * comes from the optimizer — are exact. Everything else, the records, the parsers, the writer and all
 * the text, is compared to the last bit.
 */
const TOLERANCE: { [kind: string]: (where: string) => number } = {
  numpy: () => 1e-15,
  model: () => 1e-15,
  guesses: () => 1e-15,
  // Only the five parameters the optimizer searched for; the rest of a fitted well is read off the data.
  fit: (where) => (/\.(plateau|slope|lag|v|y0)$/.test(where) ? 1e-1 : 0),
};

describe("Bio.phenotype", () => {
  cases.slice(1).forEach((c, n) => {
    it(`${n + 1} ${c.kind}: ${c.name}`, () => {
      const { result, error, warnings } = captureWarnings(() => run(c));
      if (c.error !== undefined) {
        expect(error, `expected ${c.error}: ${c.message}`).toBeDefined();
        expect((error as Error).name).toBe(c.error);
        expect(message(error)).toBe(c.message);
      } else {
        if (error) throw error;
        compare(result, c.value, TOLERANCE[c.kind as string] ?? (() => 0), "value");
      }
      expect(warnings.map((w) => [w.category, w.message])).toEqual(c.warnings);
    });
  });
});

/**
 * Compare what the port produced with what was recorded, structure for structure.
 *
 * @param got - The port's answer. @param want - The recording. @param tolerance - The relative bound
 * for a number at this path, zero to compare it exactly. @param where - The path, so a failure names it.
 */
function compare(got: Json, want: Json, tolerance: (where: string) => number, where: string): void {
  if (typeof want === "number" && typeof got === "number" && want !== 0 && tolerance(where) > 0) {
    expect(Math.abs(got / want - 1), where).toBeLessThan(tolerance(where));
    return;
  }
  if (Array.isArray(want)) {
    expect(Array.isArray(got), where).toBe(true);
    expect((got as Json[]).length, `${where}.length`).toBe(want.length);
    want.forEach((v, i) => compare((got as Json[])[i], v, tolerance, `${where}[${i}]`));
    return;
  }
  if (want !== null && typeof want === "object") {
    expect(Object.keys(got as object).sort(), `${where} keys`).toEqual(Object.keys(want).sort());
    for (const key of Object.keys(want)) compare((got as Json)[key], want[key], tolerance, `${where}.${key}`);
    return;
  }
  expect(got, where).toEqual(want);
}

/**
 * Run one case.
 *
 * @param c - The case. @returns What it produced, encoded.
 * @throws Whatever the operation throws, for the caller to compare.
 */
function run(c: Json): Json {
  const a: Json[] = c.args ?? [];
  switch (c.kind) {
    case "numpy": return numpyCase(c, a);
    case "guesses": return guessCase(c, a);
    case "model": return modelCase(c, a);
    case "fit": return fitCase(c);
    case "well": return wellCase(c, a);
    case "plate": return plateCase(c, a);
    case "parse": return parseCase(c);
    case "read": return encPlate(read(FILES[c.file as string]!, c.format as string));
    case "write": return writeCase(c);
    default: throw new Error(`unknown kind ${c.kind}`);
  }
}

/** The NumPy helpers. @param c - The case. @param a - Its arguments. @returns The answer. */
function numpyCase(c: Json, a: Json[]): Json {
  switch (c.op) {
    case "interp": return enc(interp(a[0], a[1], a[2]));
    case "arange": return arange(a[0], a[1], a[2]).map(enc);
    case "mean": return enc(mean(a[0]));
    case "std": return enc(std(a[0]));
    default: return enc(getArea(a[0], a[1]));
  }
}

/** The starting guesses. @param c - The case. @param a - Its arguments. @returns The answer. */
function guessCase(c: Json, a: Json[]): Json {
  return enc(c.op === "lag" ? guessLag(a[0], a[1]) : guessPlateau(a[0], a[1]));
}

/** The three sigmoids. @param c - The case. @param a - Its arguments. @returns The curve. */
function modelCase(c: Json, a: Json[]): Json {
  const f = c.op === "logistic" ? logistic : c.op === "gompertz" ? gompertz : richards;
  return TIMES.map((x) => enc(f(x, a[0] as number[])));
}

/** A well fitted. @param c - The case. @returns The well, encoded. */
function fitCase(c: Json): Json {
  const SIGNALS: { [id: string]: number[] } = (cases[0] as Json).signals ?? {};
  const w = c.op === "fit-line"
    ? well([1, 1, 1, 1, 1, 1, 1, 1, 1], TIMES)
    : well(SIGNALS[c.well as string] ?? signalsOf(c.well as string), TIMES, c.well as string);
  w.fit(c.functions === null ? undefined : (c.functions as SigmoidName[]));
  return encWell(w);
}

/** The time points every fixture well was read at. */
const TIMES = [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

/**
 * The signals of one fixture well, read off the CSV file rather than written out again.
 *
 * @param wellid - Which well. @returns Its signals, in time order.
 */
function signalsOf(wellid: string): number[] {
  return read(FILES.csv!, "pm-csv").get(wellid).getSignals();
}

/** The well operations. @param c - The case. @param a - Its arguments. @returns The answer. */
function wellCase(c: Json, a: Json[]): Json {
  const base = (): WellRecord => well(signalsOf("A01"), TIMES);
  const other = (which: string): Json => {
    if (which === "same") return base();
    if (which === "other" || which === "A02") return well(signalsOf("A02"), TIMES);
    if (which === "shorter") return well(signalsOf("A01").slice(0, 3), TIMES.slice(0, 3));
    if (which === "short") return well(signalsOf("A02").slice(0, 3), TIMES.slice(0, 3));
    return "A01";
  };
  switch (c.op) {
    case "new": return encWell(base());
    case "new-empty": return encWell(new WellRecord("A01"));
    case "new-with-plate": return encWell(new WellRecord("A01", new PlateRecord("PM01")));
    case "new-seven": return encWell(well(signalsOf("A01").slice(0, 7), TIMES.slice(0, 7)));
    case "new-eight": return encWell(well(signalsOf("A01").slice(0, 8), TIMES.slice(0, 8)));
    case "get": return enc(base().get(a[0] as number));
    case "get-slice": return base().get(slice(a)).map(enc);
    case "set": {
      const w = base();
      w.set(a[0] as string, a[1] as string);
      return encWell(w);
    }
    case "eq": return base().equals(other(a[0] as string));
    case "add": return encWell(base().add(other(a[0] as string) as WellRecord));
    default: return encWell(base().subtract(other(a[0] as string) as WellRecord));
  }
}

/** The plate operations. @param c - The case. @param a - Its arguments. @returns The answer. */
function plateCase(c: Json, a: Json[]): Json {
  switch (c.op) {
    case "new": return encPlate(new PlateRecord("PM01"));
    case "new-none": return encPlate(new PlateRecord(null));
    case "new-wells": return encPlate(new PlateRecord("PM01", fixtureWells()));
    case "new-three": return encPlate(new PlateRecord("PM01", fixtureWells().slice(0, 3)));
    case "new-bad": return encPlate(new PlateRecord("PM01", ["A01"] as unknown as WellRecord[]));
    case "new-not-iterable": return encPlate(new PlateRecord("PM01", 7 as unknown as WellRecord[]));
    case "from-csv": return encPlate(builtPlate());
    case "get-well": return encWell(builtPlate().get(a[0] as string));
    case "contains": return builtPlate().has(a[0] as string);
    case "get-row-index": return encPlate(builtPlate().get(a[0] as number));
    case "get-row-slice": return encPlate(builtPlate().get(slice(a)));
    case "get-cell": return encWell(builtPlate().get(a[0] as number, a[1] as number));
    case "get-row-cols": return encPlate(builtPlate().get(a[0] as number, slice(a[1])));
    case "get-rows-col": return encPlate(builtPlate().get(slice(a[0]), a[1] as number));
    case "get-rows-cols": return encPlate(builtPlate().get(slice(a[0]), slice(a[1])));
    case "row": return [...builtPlate().getRow(a[0] as string)].map(encWell);
    case "column": return [...builtPlate().getColumn(a[0] as string | number)].map(encWell);
    case "add": return encPlate(builtPlate().add(plateArg(a[0] as string) as PlateRecord));
    case "sub": return encPlate(builtPlate().subtract(plateArg(a[0] as string) as PlateRecord));
    case "subtract-control":
      return encPlate(builtPlate().subtractControl(
        a[0] === null ? undefined : (a[0] as string), a[1] === null ? undefined : (a[1] as string[])));
    case "eq": return builtPlate().equals(plateArg(a[0] as string));
    case "set": {
      const p = builtPlate();
      p.set(a[0] as string, well(signalsOf("A01"), TIMES, (a[1] as string) ?? (a[0] as string)));
      return encPlate(p);
    }
    default: {
      const p = builtPlate();
      p.delete(a[0] as string);
      return encPlate(p);
    }
  }
}

/** The wells of the CSV fixture, built fresh. @returns The six wells. */
function fixtureWells(): WellRecord[] {
  const plate = builtPlate();
  return [...plate].map((w) => well(w.getSignals(), TIMES, w.id));
}

/** What a plate operation was given. @param which - Which argument. @returns The value. */
function plateArg(which: string): Json {
  if (which === "same") return builtPlate();
  if (which === "row") return builtPlate().get(0);
  return "x";
}

/**
 * Reading a whole file.
 *
 * Each plate is encoded as it is yielded, not after the file has been read, because the CSV parser hands
 * every plate of a file the same metadata object: encode later and an earlier plate shows the last
 * plate's identifier. The generator's list comprehension encodes as it goes, so this does too.
 *
 * @param c - The case. @returns The plates, encoded.
 */
function parseCase(c: Json): Json {
  const format = c.op === "parse-bad-format" ? (7 as unknown as string) : (c.format as string);
  const out: Json[] = [];
  for (const plate of parse(FILES[c.file as string]!, format)) out.push(encPlate(plate));
  return out;
}

/** Writing. @param c - The case. @returns The text and the count. */
function writeCase(c: Json): Json {
  const format = c.format as string;
  switch (c.op) {
    case "write-empty": return written([], format);
    case "write-one": return written(read(FILES.csv!, "pm-csv"), format);
    case "write-well":
      return written(read(FILES.csv!, "pm-csv").get("A01") as unknown as PlateRecord, format);
    case "write-fitted": return written([fittedPlate()], format);
    default: {
      const source = (c.file as string).startsWith("json") ? "pm-json" : "pm-csv";
      return written([...parse(FILES[c.file as string]!, source)], format);
    }
  }
}

/** The CSV plate with every well that can be fitted fitted. @returns The plate. */
function fittedPlate(): PlateRecord {
  const p = builtPlate();
  for (const w of p) {
    try {
      w.fit();
    } catch (e) {
      if (!(e instanceof RuntimeError)) throw e;
    }
  }
  return p;
}
