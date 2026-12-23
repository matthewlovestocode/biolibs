/**
 * MINPACK's `fdjac2`: the Jacobian by forward differences.
 *
 * `curve_fit` is called without a derivative, so the optimizer builds one by nudging each parameter in
 * turn by `sqrt(eps) * |x|` and taking the difference in the residuals. The step size, and the fact that
 * it is applied to the parameter rather than around it, are part of the path the optimizer takes.
 */
import { EPSMCH } from "./dpmpar.js";

/**
 * Build the Jacobian at a point.
 *
 * @param fcn - The residual function. @param m - The number of residuals. @param n - Of parameters.
 * @param x - The point, which is restored before returning. @param fvec - The residuals there.
 * @param ldfjac - The leading dimension of the result. @param epsfcn - The relative step; machine
 * epsilon where the caller gave none, as `leastsq` does.
 * @returns The Jacobian, column-major.
 */
export function fdjac2(
  fcn: (x: readonly number[]) => number[], m: number, n: number, x: number[],
  fvec: readonly number[], ldfjac: number, epsfcn: number,
): number[] {
  const eps = Math.sqrt(Math.max(epsfcn, EPSMCH));
  const fjac: number[] = new Array<number>(ldfjac * n).fill(0);
  for (let j = 0; j < n; j++) {
    const temp = x[j]!;
    let h = eps * Math.abs(temp);
    if (h === 0) h = eps;
    x[j] = temp + h;
    const wa = fcn(x);
    x[j] = temp;
    for (let i = 0; i < m; i++) fjac[i + j * ldfjac] = (wa[i]! - fvec[i]!) / h;
  }
  return fjac;
}
