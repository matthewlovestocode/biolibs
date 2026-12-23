/**
 * `scipy.optimize.curve_fit` and the `leastsq` layer under it, as far as `Bio.phenotype` uses them.
 *
 * `pm_fitting.fit` calls `curve_fit(function, x, y, p0=p0)` with no bounds, no weights and no derivative,
 * which is the Levenberg-Marquardt path: the residuals are `f(x, *p) - y`, the Jacobian is built by
 * forward differences, and the covariance is read off the factorization the optimizer leaves behind.
 */
import { RuntimeError, pyFormatFixed, warn } from "@biolibs/core";
import { lmdif, type LmdifOptions } from "./minpack/lmdif.js";

/** A model: the value of `f(x)` for one point and a set of parameters. */
export type Model = (x: number, params: readonly number[]) => number;

/** What `curve_fit` gives back. */
export interface CurveFitResult {
  /** The fitted parameters. */
  popt: number[];
  /** Their covariance, row by row; every entry is infinite where it could not be estimated. */
  pcov: number[][];
  /** The residuals at the solution. */
  fvec: number[];
  /** Why the optimizer stopped. */
  info: number;
  /** How many times the model was evaluated. */
  nfev: number;
  /** The factored Jacobian the optimizer stopped with, column-major. */
  fjac: number[];
  /** `Q^T` times the residuals there. */
  qtf: number[];
  /** The factorization's column permutation, zero-based as SciPy passes it on. */
  ipvt: number[];
}

/**
 * Fit a model to points by least squares.
 *
 * @param f - The model. @param xdata - The points. @param ydata - The values at them.
 * @param p0 - The starting parameters. @param options - Tolerances to pass to the optimizer.
 * @returns The parameters, their covariance and the optimizer's own report.
 * @throws {@link RuntimeError} with SciPy's own message if the optimizer reports failure, which is what
 * makes `WellRecord.fit` move on to the next sigmoid.
 */
export function curveFit(
  f: Model, xdata: readonly number[], ydata: readonly number[], p0: readonly number[],
  options: LmdifOptions = {},
): CurveFitResult {
  const m = xdata.length;
  const n = p0.length;
  if (m < n) throw new TypeError(`The number of func parameters=${n} must not exceed the number of data points=${m}`);

  const residuals = (params: readonly number[]): number[] =>
    xdata.map((xi, i) => f(xi, params) - ydata[i]!);

  const result = lmdif(residuals, p0, m, options);
  if (result.info < 1 || result.info > 4) {
    throw new RuntimeError(`Optimal parameters not found: ${errorMessage(result.info, {
      ftol: options.ftol ?? 1.49012e-8,
      xtol: options.xtol ?? 1.49012e-8,
      gtol: options.gtol ?? 0,
      maxfev: options.maxfev ?? 200 * (n + 1),
    })}`);
  }

  // The covariance, as SciPy computes it: the triangle R of the factorization is inverted, its rows are
  // put back in the parameters' order, and the inverse is multiplied by its own transpose. SciPy used to
  // form `inv(R^T R)` and stopped, because that was not always symmetric positive definite (gh-4555).
  const cost = result.fvec.reduce((total, v) => total + v * v, 0);
  const invR = invertTriangle(result.fjac, m, n);
  let pcov: number[][];
  if (invR === null) {
    pcov = fill(n, Number.POSITIVE_INFINITY);
    warn("Covariance of the parameters could not be estimated", "OptimizeWarning");
  } else {
    const permuted: number[][] = new Array<number[]>(n);
    for (let i = 0; i < n; i++) permuted[result.ipvt[i]!] = invR[i]!;
    const covX: number[][] = Array.from({ length: n }, (_, i) =>
      Array.from({ length: n }, (_, j) => {
        let sum = 0;
        for (let k = 0; k < n; k++) sum += permuted[i]![k]! * permuted[j]![k]!;
        return sum;
      }));
    if (covX.some((row) => row.some(Number.isNaN))) {
      pcov = fill(n, Number.POSITIVE_INFINITY);
      warn("Covariance of the parameters could not be estimated", "OptimizeWarning");
    } else if (m > n) {
      const sSq = cost / (m - n);
      pcov = covX.map((row) => row.map((v) => v * sSq));
    } else {
      pcov = fill(n, Number.POSITIVE_INFINITY);
      warn("Covariance of the parameters could not be estimated", "OptimizeWarning");
    }
  }

  return { popt: result.x, pcov, fvec: result.fvec, info: result.info, nfev: result.nfev,
    fjac: result.fjac, qtf: result.qtf, ipvt: result.ipvt };
}

/**
 * SciPy's wording for each way the optimizer can stop, with the tolerances written in as `%f` writes
 * them — six decimal places — and the evaluation budget as the integer it is.
 *
 * Only the failures reach a caller, as the text of a `RuntimeError`; the four that mean convergence are
 * here because SciPy builds the whole table either way.
 *
 * @param info - MINPACK's status. @param options - The tolerances the run used.
 * @returns The message.
 */
function errorMessage(info: number, options: Required<Pick<LmdifOptions, "ftol" | "xtol" | "gtol" | "maxfev">>): string {
  const { ftol, xtol, gtol, maxfev } = options;
  const f = (x: number): string => pyFormatFixed(x, 6);
  switch (info) {
    case 0: return "Improper input parameters.";
    case 1: return `Both actual and predicted relative reductions in the sum of squares\n  are at most ${f(ftol)}`;
    case 2: return `The relative error between two consecutive iterates is at most ${f(xtol)}`;
    case 3: return `Both actual and predicted relative reductions in the sum of squares\n  are at most ${f(ftol)} and the relative error between two consecutive iterates is at \n  most ${f(xtol)}`;
    case 4: return `The cosine of the angle between func(x) and any column of the\n  Jacobian is at most ${f(gtol)} in absolute value`;
    case 5: return `Number of calls to function has reached maxfev = ${maxfev}.`;
    case 6: return `ftol=${f(ftol)} is too small, no further reduction in the sum of squares\n  is possible.`;
    case 7: return `xtol=${f(xtol)} is too small, no further improvement in the approximate\n  solution is possible.`;
    default: return `gtol=${f(gtol)} is too small, func(x) is orthogonal to the columns of\n  the Jacobian to machine precision.`;
  }
}

/**
 * The inverse of the factorization's triangle R.
 *
 * SciPy reads R out of the transposed Jacobian — its upper `n` by `n` triangle — and inverts it with
 * LAPACK's `trtri`, which is the back substitution below.
 *
 * @param fjac - The factored Jacobian, column-major. @param m - Its rows. @param n - Its columns.
 * @returns The inverse, upper triangular, or null where a diagonal entry is zero — which is what
 * `trtri` refuses and `curve_fit` turns into an infinite covariance.
 */
function invertTriangle(fjac: readonly number[], m: number, n: number): number[][] | null {
  const r: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (j >= i ? fjac[i + j * m]! : 0)));
  for (let i = 0; i < n; i++) if (r[i]![i] === 0) return null;

  const inv: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let j = 0; j < n; j++) {
    inv[j]![j] = 1 / r[j]![j]!;
    for (let i = j - 1; i >= 0; i--) {
      let sum = 0;
      for (let k = i + 1; k <= j; k++) sum += r[i]![k]! * inv[k]![j]!;
      inv[i]![j] = -sum / r[i]![i]!;
    }
  }
  return inv;
}

/**
 * A square matrix of one value.
 *
 * @param n - Its size. @param value - The value. @returns The matrix.
 */
const fill = (n: number, value: number): number[][] =>
  Array.from({ length: n }, () => new Array<number>(n).fill(value));
