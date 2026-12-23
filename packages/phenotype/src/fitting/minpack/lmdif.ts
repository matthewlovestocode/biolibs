/**
 * MINPACK's `lmdif`: Levenberg-Marquardt least squares with a forward-difference Jacobian.
 *
 * This is the driver `scipy.optimize.leastsq` calls, and through it `curve_fit`, and through that
 * `Bio.phenotype`'s sigmoid fitting. Which parameters come out depends on exactly which points the
 * optimizer visits, so the loop below follows the Fortran step for step: the same trust region, the same
 * scaling, the same four convergence tests and the same order of evaluation.
 */
import { EPSMCH, enorm } from "./dpmpar.js";
import { fdjac2 } from "./fdjac2.js";
import { lmpar } from "./lmpar.js";
import { qrfac } from "./qrfac.js";

/** What the optimizer reports back. */
export interface LmdifResult {
  /** The parameters it stopped at. */
  x: number[];
  /** The residuals there. */
  fvec: number[];
  /** The factored Jacobian, column-major: its upper triangle is R. */
  fjac: number[];
  /** The column permutation of that factorization, as Fortran's one-based `ipvt`. */
  ipvt: number[];
  /** Why it stopped, in MINPACK's numbering: 1 to 4 are convergence, 5 to 8 are not. */
  info: number;
  /** How many times the residual function was called. */
  nfev: number;
  /** The scaling it settled on. */
  diag: number[];
  /** `Q^T` times the residuals. */
  qtf: number[];
}

/** The options `leastsq` passes through, with its own defaults. */
export interface LmdifOptions {
  /** Relative error wanted in the sum of squares. */
  ftol?: number;
  /** Relative error wanted in the solution. */
  xtol?: number;
  /** Orthogonality wanted between the residuals and the Jacobian's columns. */
  gtol?: number;
  /** The most residual evaluations; `200 * (n + 1)` where the caller gives none. */
  maxfev?: number;
  /** The relative step of the difference quotients. */
  epsfcn?: number;
  /** The initial trust region, as a multiple of the scaled starting point. */
  factor?: number;
}

/**
 * Minimize the sum of squares of `fcn`.
 *
 * @param fcn - The residuals at a point. @param xIn - The starting point. @param m - How many residuals.
 * @param options - The tolerances and limits.
 * @returns Where it stopped and everything the caller needs to read off a covariance.
 */
export function lmdif(
  fcn: (x: readonly number[]) => number[], xIn: readonly number[], m: number, options: LmdifOptions = {},
): LmdifResult {
  const n = xIn.length;
  const ftol = options.ftol ?? 1.49012e-8;
  const xtol = options.xtol ?? 1.49012e-8;
  const gtol = options.gtol ?? 0;
  const maxfev = options.maxfev ?? 200 * (n + 1);
  const epsfcn = options.epsfcn ?? 0;
  const factor = options.factor ?? 100;
  const ldfjac = m;

  const x = [...xIn];
  const diag: number[] = new Array<number>(n).fill(0);
  const qtf: number[] = new Array<number>(n).fill(0);
  let info = 0;

  let fvec = fcn(x);
  let nfev = 1;
  let fnorm = enorm(fvec, m);
  let par = 0;
  let iter = 1;
  let delta = 0;
  let xnorm = 0;
  let fjac: number[] = [];
  let ipvt: number[] = [];

  outer: for (;;) {
    // The Jacobian, and its pivoted QR factorization.
    fjac = fdjac2(fcn, m, n, x, fvec, ldfjac, epsfcn);
    nfev += n;
    const factored = qrfac(m, n, fjac, ldfjac, true);
    ipvt = factored.ipvt;
    const { rdiag, acnorm } = factored;
    const wa1 = [...rdiag];
    const wa2 = [...acnorm];
    const wa3: number[] = new Array<number>(n).fill(0);

    if (iter === 1) {
      // The scaling comes from the column norms, and the first trust region from it.
      for (let j = 0; j < n; j++) diag[j] = wa2[j] === 0 ? 1 : wa2[j]!;
      for (let j = 0; j < n; j++) wa3[j] = diag[j]! * x[j]!;
      xnorm = enorm(wa3, n);
      delta = factor * xnorm;
      if (delta === 0) delta = factor;
    }

    // Q^T times the residuals, and the largest scaled gradient component.
    const wa4 = [...fvec];
    for (let j = 0; j < n; j++) {
      if (fjac[j + j * ldfjac] !== 0) {
        let sum = 0;
        for (let i = j; i < m; i++) sum += fjac[i + j * ldfjac]! * wa4[i]!;
        const temp = -sum / fjac[j + j * ldfjac]!;
        for (let i = j; i < m; i++) wa4[i] = wa4[i]! + fjac[i + j * ldfjac]! * temp;
      }
      fjac[j + j * ldfjac] = wa1[j]!;
      qtf[j] = wa4[j]!;
    }

    let gnorm = 0;
    if (fnorm !== 0) {
      for (let j = 0; j < n; j++) {
        const l = ipvt[j]!;
        if (wa2[l] === 0) continue;
        let sum = 0;
        for (let i = 0; i <= j; i++) sum += fjac[i + j * ldfjac]! * (qtf[i]! / fnorm);
        gnorm = Math.max(gnorm, Math.abs(sum / wa2[l]!));
      }
    }
    if (gnorm <= gtol) info = 4;
    if (info !== 0) break;

    // Keep the scaling from shrinking.
    for (let j = 0; j < n; j++) diag[j] = Math.max(diag[j]!, wa2[j]!);

    // The inner loop: try steps until one is accepted.
    for (;;) {
      const step = lmpar(n, fjac, ldfjac, ipvt, diag, qtf, delta, par);
      par = step.par;
      const wa1Step = step.x.map((v) => -v);
      const wa2Scaled: number[] = new Array<number>(n).fill(0);
      const xNew: number[] = new Array<number>(n).fill(0);
      for (let j = 0; j < n; j++) {
        xNew[j] = x[j]! + wa1Step[j]!;
        wa2Scaled[j] = diag[j]! * wa1Step[j]!;
      }
      const pnorm = enorm(wa2Scaled, n);

      // On the first iteration the region is bounded by the step itself.
      if (iter === 1) delta = Math.min(delta, pnorm);

      const fvecNew = fcn(xNew);
      nfev += 1;
      const fnorm1 = enorm(fvecNew, m);

      // How much the sum of squares actually fell, against what the model predicted.
      let actred = -1;
      if (0.1 * fnorm1 < fnorm) actred = 1 - (fnorm1 / fnorm) * (fnorm1 / fnorm);

      const wa3Model: number[] = new Array<number>(n).fill(0);
      for (let j = 0; j < n; j++) {
        wa3Model[j] = 0;
        const l = ipvt[j]!;
        const temp = wa1Step[l]!;
        for (let i = 0; i <= j; i++) wa3Model[i] = wa3Model[i]! + fjac[i + j * ldfjac]! * temp;
      }
      const temp1 = enorm(wa3Model, n) / fnorm;
      const temp2 = (Math.sqrt(par) * pnorm) / fnorm;
      const prered = temp1 * temp1 + (temp2 * temp2) / 0.5;
      const dirder = -(temp1 * temp1 + temp2 * temp2);
      const ratio = prered === 0 ? 0 : actred / prered;

      // Resize the trust region.
      if (ratio <= 0.25) {
        let temp: number;
        if (actred >= 0) temp = 0.5;
        else temp = (0.5 * dirder) / (dirder + 0.5 * actred);
        if (0.1 * fnorm1 >= fnorm || temp < 0.1) temp = 0.1;
        delta = temp * Math.min(delta, pnorm / 0.1);
        par /= temp;
      } else if (par === 0 || ratio >= 0.75) {
        delta = pnorm / 0.5;
        par = 0.5 * par;
      }

      if (ratio >= 0.0001) {
        // A successful step: move there.
        for (let j = 0; j < n; j++) {
          x[j] = xNew[j]!;
          wa2Scaled[j] = diag[j]! * x[j]!;
        }
        fvec = fvecNew;
        xnorm = enorm(wa2Scaled, n);
        fnorm = fnorm1;
        iter += 1;
      }

      // The convergence tests, in the Fortran's order.
      if (Math.abs(actred) <= ftol && prered <= ftol && 0.5 * ratio <= 1) info = 1;
      if (delta <= xtol * xnorm) info = 2;
      if (Math.abs(actred) <= ftol && prered <= ftol && 0.5 * ratio <= 1 && info === 2) info = 3;
      if (info !== 0) break outer;

      // And the tests that mean it has given up.
      if (nfev >= maxfev) info = 5;
      if (Math.abs(actred) <= EPSMCH && prered <= EPSMCH && 0.5 * ratio <= 1) info = 6;
      if (delta <= EPSMCH * xnorm) info = 7;
      if (gnorm <= EPSMCH) info = 8;
      if (info !== 0) break outer;

      if (ratio >= 0.0001) break;
    }
  }

  return { x, fvec, fjac, ipvt, info, nfev, diag, qtf };
}
