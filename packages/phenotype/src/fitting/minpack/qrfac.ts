/**
 * MINPACK's `qrfac`: the QR factorization with column pivoting that the Levenberg-Marquardt step is
 * built on.
 *
 * The matrix is held column by column in one array, as the Fortran holds it, and is overwritten: the
 * strict upper triangle ends up holding R and the lower part the Householder vectors.
 */
import { EPSMCH, enorm } from "./dpmpar.js";

/** What `qrfac` leaves behind besides the overwritten matrix. */
export interface QrfacResult {
  /** The permutation: column `ipvt[j]` of the original matrix is column `j` of the factorization. */
  ipvt: number[];
  /** The diagonal of R. */
  rdiag: number[];
  /** The norms of the permuted columns. */
  acnorm: number[];
}

/**
 * Factor a matrix as `Q * R` with the columns reordered by decreasing norm.
 *
 * @param m - Rows. @param n - Columns. @param a - The matrix, column-major, overwritten.
 * @param lda - The leading dimension, which is `m` here.
 * @param pivot - Whether to pivot; the callers here always do.
 * @returns The permutation, the diagonal of R and the original column norms.
 */
export function qrfac(m: number, n: number, a: number[], lda: number, pivot: boolean): QrfacResult {
  const ipvt: number[] = [];
  const rdiag: number[] = new Array<number>(n).fill(0);
  const acnorm: number[] = new Array<number>(n).fill(0);
  const wa: number[] = new Array<number>(n).fill(0);

  // Column norms, and the initial ordering.
  for (let j = 0; j < n; j++) {
    acnorm[j] = enorm(a.slice(j * lda, j * lda + m), m);
    rdiag[j] = acnorm[j]!;
    wa[j] = rdiag[j]!;
    if (pivot) ipvt[j] = j;
  }

  const minmn = Math.min(m, n);
  for (let j = 0; j < minmn; j++) {
    if (pivot) {
      // Bring the column of largest remaining norm to the front.
      let kmax = j;
      for (let k = j; k < n; k++) if (rdiag[k]! > rdiag[kmax]!) kmax = k;
      if (kmax !== j) {
        for (let i = 0; i < m; i++) {
          const temp = a[i + j * lda]!;
          a[i + j * lda] = a[i + kmax * lda]!;
          a[i + kmax * lda] = temp;
        }
        rdiag[kmax] = rdiag[j]!;
        wa[kmax] = wa[j]!;
        const k = ipvt[j]!;
        ipvt[j] = ipvt[kmax]!;
        ipvt[kmax] = k;
      }
    }

    // The Householder transformation that zeroes column j below the diagonal.
    let ajnorm = enorm(a.slice(j + j * lda, j * lda + m), m - j);
    if (ajnorm !== 0) {
      if (a[j + j * lda]! < 0) ajnorm = -ajnorm;
      for (let i = j; i < m; i++) a[i + j * lda] = a[i + j * lda]! / ajnorm;
      a[j + j * lda] = a[j + j * lda]! + 1;

      // Apply it to the remaining columns and update their norms.
      for (let k = j + 1; k < n; k++) {
        let sum = 0;
        for (let i = j; i < m; i++) sum += a[i + j * lda]! * a[i + k * lda]!;
        const temp = sum / a[j + j * lda]!;
        for (let i = j; i < m; i++) a[i + k * lda] = a[i + k * lda]! - temp * a[i + j * lda]!;
        if (pivot && rdiag[k] !== 0) {
          const t = a[j + k * lda]! / rdiag[k]!;
          rdiag[k] = rdiag[k]! * Math.sqrt(Math.max(0, 1 - t * t));
          // Recompute the norm when the cheap update has lost too much of it.
          if (0.05 * (rdiag[k]! / wa[k]!) * (rdiag[k]! / wa[k]!) <= EPSMCH) {
            rdiag[k] = enorm(a.slice(j + 1 + k * lda, k * lda + m), m - j - 1);
            wa[k] = rdiag[k]!;
          }
        }
      }
    }
    rdiag[j] = -ajnorm;
  }

  return { ipvt, rdiag, acnorm };
}
