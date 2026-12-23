/**
 * MINPACK's `lmpar`: the Levenberg-Marquardt parameter.
 *
 * It finds the damping that makes the step's scaled length match the trust-region radius, by Newton
 * iteration on the scalar equation, and returns that step.
 */
import { DWARF, enorm } from "./dpmpar.js";
import { qrsolv } from "./qrsolv.js";

/**
 * Determine the damping parameter and the step it gives.
 *
 * @param n - The number of unknowns. @param r - The factorization's triangle, column-major, overwritten.
 * @param ldr - Its leading dimension. @param ipvt - The pivot from `qrfac`. @param diag - The scaling.
 * @param qtb - `Q^T b`. @param delta - The trust-region radius. @param parIn - The previous parameter.
 * @returns The parameter, the step `x` and the diagonal `sdiag` of the last solve.
 */
export function lmpar(
  n: number, r: number[], ldr: number, ipvt: readonly number[], diag: readonly number[],
  qtb: readonly number[], delta: number, parIn: number,
): { par: number; x: number[]; sdiag: number[] } {
  let par = parIn;
  const wa1: number[] = new Array<number>(n).fill(0);
  const wa2: number[] = new Array<number>(n).fill(0);

  // The Gauss-Newton direction, with the singular part zeroed.
  let nsing = n;
  for (let j = 0; j < n; j++) {
    wa1[j] = qtb[j]!;
    if (r[j + j * ldr] === 0 && nsing === n) nsing = j;
    if (nsing < n) wa1[j] = 0;
  }
  for (let k = 0; k < nsing; k++) {
    const j = nsing - 1 - k;
    wa1[j] = wa1[j]! / r[j + j * ldr]!;
    const temp = wa1[j]!;
    for (let i = 0; i < j; i++) wa1[i] = wa1[i]! - r[i + j * ldr]! * temp;
  }
  let x: number[] = new Array<number>(n).fill(0);
  for (let j = 0; j < n; j++) x[ipvt[j]!] = wa1[j]!;

  // Is the Gauss-Newton step inside the region? Then the parameter is zero.
  let iter = 0;
  for (let j = 0; j < n; j++) wa2[j] = diag[j]! * x[j]!;
  let dxnorm = enorm(wa2, n);
  let fp = dxnorm - delta;
  if (fp <= 0.1 * delta) return { par: 0, x, sdiag: new Array<number>(n).fill(0) };

  // The Newton iteration needs a starting lower bound, which needs the derivative at zero.
  let parl = 0;
  if (nsing >= n) {
    for (let j = 0; j < n; j++) {
      const l = ipvt[j]!;
      wa1[j] = diag[l]! * (wa2[l]! / dxnorm);
    }
    for (let j = 0; j < n; j++) {
      let sum = 0;
      for (let i = 0; i < j; i++) sum += r[i + j * ldr]! * wa1[i]!;
      wa1[j] = (wa1[j]! - sum) / r[j + j * ldr]!;
    }
    const temp = enorm(wa1, n);
    parl = fp / delta / temp / temp;
  }

  // And an upper bound, from the gradient.
  for (let j = 0; j < n; j++) {
    let sum = 0;
    for (let i = 0; i <= j; i++) sum += r[i + j * ldr]! * qtb[i]!;
    wa1[j] = sum / diag[ipvt[j]!]!;
  }
  const gnorm = enorm(wa1, n);
  let paru = gnorm / delta;
  if (paru === 0) paru = DWARF / Math.min(delta, 0.1);

  // Keep the first guess inside those bounds.
  par = Math.max(par, parl);
  par = Math.min(par, paru);
  if (par === 0) par = gnorm / dxnorm;

  let sdiag: number[] = new Array<number>(n).fill(0);
  for (;;) {
    iter += 1;
    if (par === 0) par = Math.max(DWARF, 0.001 * paru);
    const temp = Math.sqrt(par);
    for (let j = 0; j < n; j++) wa1[j] = temp * diag[j]!;
    const solved = qrsolv(n, r, ldr, ipvt, wa1, qtb);
    x = solved.x;
    sdiag = solved.sdiag;
    for (let j = 0; j < n; j++) wa2[j] = diag[j]! * x[j]!;
    dxnorm = enorm(wa2, n);
    const oldfp = fp;
    fp = dxnorm - delta;

    // Stop when the step's length is close enough, or the bounds have closed, or it has gone on too long.
    if (Math.abs(fp) <= 0.1 * delta || (parl === 0 && fp <= oldfp && oldfp < 0) || iter === 10) {
      return { par, x, sdiag };
    }

    // Newton's correction to the parameter.
    for (let j = 0; j < n; j++) {
      const l = ipvt[j]!;
      wa1[j] = diag[l]! * (wa2[l]! / dxnorm);
    }
    for (let j = 0; j < n; j++) {
      wa1[j] = wa1[j]! / sdiag[j]!;
      const t = wa1[j]!;
      for (let i = j + 1; i < n; i++) wa1[i] = wa1[i]! - r[i + j * ldr]! * t;
    }
    const tnorm = enorm(wa1, n);
    const parc = fp / delta / tnorm / tnorm;

    // Tighten the bound the sign of fp points at.
    if (fp > 0) parl = Math.max(parl, par);
    if (fp < 0) paru = Math.min(paru, par);
    par = Math.max(parl, par + parc);
  }
}
