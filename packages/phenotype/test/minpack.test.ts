/**
 * Replays the `curve_fit` golden cases (reference/golden/gen_minpack_cases.py).
 *
 * Every model here is arithmetic the two languages agree on to the last bit, so what is under test is the
 * optimizer itself: the trace of every point it asked about, in order, then where it stopped and what it
 * found. A difference of path — a step accepted where the Fortran rejected it, a column pivoted the other
 * way — moves a trace point by an order of one and changes how many times the model was called, and both
 * of those are compared.
 *
 * What is **not** compared to the last bit is the arithmetic inside MINPACK. SciPy's copy is compiled with
 * fused multiply-add, so its dot products round where a plain `a * b + c` does not: running this port's
 * own algorithm in Python, which rounds as JavaScript does, reproduces this port's answers rather than the
 * Fortran's, two units in the last place apart at the first step. That difference drifts along a
 * trajectory, which is why the tolerances below are what they are — and why the structural things, which
 * no amount of drift should change, are compared exactly:
 *
 * - **exactly**: how many times the model was called, the column permutation, the first three evaluation
 *   points, whether the run succeeded, the error message and the warnings;
 * - **to a part in a hundred thousand**: the parameters it found;
 * - **to a part in a thousand million**: the sum of squares there, which is flat at the optimum and so
 *   agrees far better than the parameters do.
 *
 * `ier` says which convergence test fired; where several hold at once the last bits decide, so it is
 * compared exactly only when it reports something other than ordinary convergence.
 */
import { readFileSync } from "node:fs";
import { captureWarnings } from "@biolibs/core";
import { type Model, curveFit } from "@biolibs/phenotype";
import { describe, expect, it } from "vitest";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

const cases: Json[] = JSON.parse(readFileSync(new URL("./golden/minpack.json", import.meta.url), "utf8"));

/** A number as the generator encodes one: the three non-finite values arrive as their Python names. */
const num = (v: Json): number =>
  typeof v === "number" ? v : v === "nan" ? Number.NaN : v === "inf" ? Number.POSITIVE_INFINITY
    : Number.NEGATIVE_INFINITY;

/** The same encoding, applied to what the port computed. */
const enc = (v: number): Json => (Number.isNaN(v) ? "nan" : Number.isFinite(v) ? v : v > 0 ? "inf" : "-inf");

/** The models, written as the generator writes them, operation for operation. */
const MODELS: { [name: string]: Model } = {
  line: (x, p) => p[0]! * x + p[1]!,
  quad: (x, p) => p[0]! * x * x + p[1]! * x + p[2]!,
  cubic: (x, p) => p[0]! * x * x * x + p[1]! * x * x + p[2]! * x + p[3]!,
  ratio: (x, p) => (p[0]! * x + p[1]!) / (p[2]! * x + 1),
  quintic: (x, p) => p[0]! * x * x * x * x + p[1]! * x * x * x + p[2]! * x * x + p[3]! * x + p[4]!,
};

/**
 * Compare one number with the recording.
 *
 * The non-finite values, and a recorded zero, are compared exactly; everything else is compared
 * relatively.
 *
 * @param got - What the port computed. @param want - What was recorded, encoded.
 * @param where - Which entry this is, so that a failure names it. @param tolerance - The relative bound.
 */
function closeEnough(got: number, want: Json, where: string, tolerance: number): void {
  const b = num(want);
  if (!Number.isFinite(b) || b === 0 || tolerance === 0) {
    expect(enc(got), where).toBe(enc(b));
    return;
  }
  expect(Math.abs(got / b - 1), where).toBeLessThan(tolerance);
}

describe("scipy.optimize.curve_fit", () => {
  cases.forEach((c, n) => {
    it(`${n} ${c.model} with ${c.x.length} points`, () => {
      const x = (c.x as Json[]).map(num);
      const y = (c.y as Json[]).map(num);
      const p0 = (c.p0 as Json[]).map(num);
      const trace: number[][] = [];
      // The port evaluates the model once per point, in order, so every `x.length`-th call starts a new
      // evaluation of the whole residual vector — which is what the generator records, since SciPy hands
      // the model all the points at once.
      let seen = 0;
      const model: Model = (xi, params) => {
        if (seen % x.length === 0) trace.push([...params]);
        seen += 1;
        return MODELS[c.model as string]!(xi, params);
      };

      const { result, error, warnings } = captureWarnings(() =>
        curveFit(model, x, y, p0, c.options as Json));

      // The path: as many evaluations as the Fortran made, starting from the same three points — the
      // starting guess and the two difference quotients around it, which nothing has drifted yet.
      const recorded = c.trace as Json[][];
      expect(trace.length, "evaluations").toBe(recorded.length);
      trace.forEach((point, i) => point.forEach((value, j) => {
        closeEnough(value, recorded[i]![j], `trace[${i}][${j}]`, i < 3 ? 0 : 1e-2);
      }));
      expect([...new Set(warnings.map((w) => w.category))].sort()).toEqual(c.warnings);

      if (c.error !== undefined) {
        expect(error, "expected an exception").toBeDefined();
        const err = error as { name: string; message: string };
        expect(err.name).toBe(c.error);
        expect(err.message).toBe(c.message);
        return;
      }
      if (error) throw error;

      const fit = result!;
      expect(fit.nfev, "nfev").toBe(c.nfev);
      expect(fit.ipvt, "ipvt").toEqual(c.ipvt);
      // 1, 2 and 3 all mean converged, and which of them fires is decided by the last bits.
      if ((c.ier as number) <= 3) expect([1, 2, 3], "ier").toContain(fit.info);
      else expect(fit.info, "ier").toBe(c.ier);

      fit.popt.forEach((v, i) => closeEnough(v, (c.popt as Json[])[i], `popt[${i}]`, 1e-5));

      const cost = fit.fvec.reduce((total, v) => total + v * v, 0);
      const recordedCost = (c.fvec as Json[]).map(num).reduce((total, v) => total + v * v, 0);
      closeEnough(cost, recordedCost === 0 ? 0 : recordedCost, "cost", 1e-9);

      // The covariance is read off the factorization at the point the run stopped at, so it carries that
      // point's drift; what is checked is that it is finite where SciPy's is and of the same size.
      const pcov = c.pcov as Json[][];
      expect(fit.pcov.length).toBe(pcov.length);
      fit.pcov.forEach((row, i) => row.forEach((value, j) => {
        const want = num(pcov[i]![j]);
        if (!Number.isFinite(want)) expect(enc(value), `pcov[${i}][${j}]`).toBe(enc(want));
        else closeEnough(value, want, `pcov[${i}][${j}]`, 1e-3);
      }));
    });
  });
});
