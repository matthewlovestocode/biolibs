/**
 * MINPACK's `qrsolv`: the least-squares solve with a diagonal matrix appended.
 *
 * Given the QR factorization of A and a diagonal D, it solves `min ||A x - b||` subject to the extra
 * rows `D x = 0` — which is the Levenberg-Marquardt step for one value of the damping — by eliminating
 * the appended rows with Givens rotations.
 */

/**
 * Solve the damped least-squares system.
 *
 * @param n - The number of unknowns.
 * @param r - The factorization's upper triangle, column-major, overwritten with its transpose's
 * strict lower triangle as the Fortran leaves it.
 * @param ldr - The leading dimension of `r`.
 * @param ipvt - The pivot from `qrfac`. @param diag - The diagonal D. @param qtb - `Q^T b`.
 * @returns The solution `x` and the diagonal of the eliminated triangle, `sdiag`.
 */
export function qrsolv(
  n: number, r: number[], ldr: number, ipvt: readonly number[], diag: readonly number[],
  qtb: readonly number[],
): { x: number[]; sdiag: number[] } {
  const sdiag: number[] = new Array<number>(n).fill(0);
  const wa: number[] = new Array<number>(n).fill(0);
  const x: number[] = new Array<number>(n).fill(0);

  // Copy R and Q^T b, keeping the full upper triangle in the strict lower triangle.
  for (let j = 0; j < n; j++) {
    for (let i = j; i < n; i++) r[i + j * ldr] = r[j + i * ldr]!;
    x[j] = r[j + j * ldr]!;
    wa[j] = qtb[j]!;
  }

  // Eliminate the diagonal matrix D with Givens rotations.
  for (let j = 0; j < n; j++) {
    const l = ipvt[j]!;
    if (diag[l] !== 0) {
      for (let k = j; k < n; k++) sdiag[k] = 0;
      sdiag[j] = diag[l]!;

      // The transformations that eliminate the rows of D change qtb, so it is carried along in qtbpj.
      let qtbpj = 0;
      for (let k = j; k < n; k++) {
        if (sdiag[k] === 0) continue;
        let sin: number;
        let cos: number;
        if (Math.abs(r[k + k * ldr]!) < Math.abs(sdiag[k]!)) {
          const cotan = r[k + k * ldr]! / sdiag[k]!;
          sin = 0.5 / Math.sqrt(0.25 + 0.25 * cotan * cotan);
          cos = sin * cotan;
        } else {
          const tan = sdiag[k]! / r[k + k * ldr]!;
          cos = 0.5 / Math.sqrt(0.25 + 0.25 * tan * tan);
          sin = cos * tan;
        }
        r[k + k * ldr] = cos * r[k + k * ldr]! + sin * sdiag[k]!;
        const temp = cos * wa[k]! + sin * qtbpj;
        qtbpj = -sin * wa[k]! + cos * qtbpj;
        wa[k] = temp;
        for (let i = k + 1; i < n; i++) {
          const t = cos * r[i + k * ldr]! + sin * sdiag[i]!;
          sdiag[i] = -sin * r[i + k * ldr]! + cos * sdiag[i]!;
          r[i + k * ldr] = t;
        }
      }
    }
    // Store the diagonal of the eliminated triangle and restore R's own.
    sdiag[j] = r[j + j * ldr]!;
    r[j + j * ldr] = x[j]!;
  }

  // Solve the triangular system, zeroing the part that is singular.
  let nsing = n;
  for (let j = 0; j < n; j++) {
    if (sdiag[j] === 0 && nsing === n) nsing = j;
    if (nsing < n) wa[j] = 0;
  }
  for (let k = 0; k < nsing; k++) {
    const j = nsing - 1 - k;
    let sum = 0;
    for (let i = j + 1; i < nsing; i++) sum += r[i + j * ldr]! * wa[i]!;
    wa[j] = (wa[j]! - sum) / sdiag[j]!;
  }

  // Undo the permutation.
  for (let j = 0; j < n; j++) x[ipvt[j]!] = wa[j]!;
  return { x, sdiag };
}
