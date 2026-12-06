/** Principal component analysis on top of the singular value decomposition (`pca`). */
import { sortIndex } from "./sort.js";
import { svd, type Rows } from "./svd.js";

/**
 * Principal components of a matrix whose column means have been subtracted.
 *
 * With `nrows >= ncolumns`, `u` (`nrows` x `ncolumns`) holds the data on entry and the coordinates on
 * return, and `v` (`ncolumns` x `ncolumns`) receives the components as rows. Otherwise `u`
 * (`nrows` x `ncolumns`) receives the components and `v` (`nrows` x `nrows`) the coordinates. Either way
 * coordinates times components gives the data back, and `w` holds the eigenvalues, largest first.
 *
 * @param nrows - Rows of `u`.
 * @param ncolumns - Columns of `u`.
 * @param u - The centred data; overwritten.
 * @param v - Receives the other factor.
 * @param w - Receives the min(nrows, ncolumns) eigenvalues.
 * @returns 0, or a positive number if the decomposition did not converge.
 */
export function pca(nrows: number, ncolumns: number, u: Rows, v: Rows, w: Float64Array): number {
  let i: number, j: number;
  const temp = new Float64Array(ncolumns);
  const error = svd(nrows, ncolumns, u, w, v);
  if (error === 0) {
    if (nrows >= ncolumns) {
      for (j = 0; j < ncolumns; j++) {
        const s = w[j]!;
        for (i = 0; i < nrows; i++) u[i]![j]! *= s;
      }
      const index = sortIndex(ncolumns, w);
      for (i = 0; i < Math.trunc(ncolumns / 2); i++) {
        j = index[i]!;
        index[i] = index[ncolumns - 1 - i]!;
        index[ncolumns - 1 - i] = j;
      }
      for (i = 0; i < nrows; i++) {
        for (j = 0; j < ncolumns; j++) temp[j] = u[i]![index[j]!]!;
        for (j = 0; j < ncolumns; j++) u[i]![j] = temp[j]!;
      }
      for (i = 0; i < ncolumns; i++) {
        for (j = 0; j < ncolumns; j++) temp[j] = v[index[j]!]![i]!;
        for (j = 0; j < ncolumns; j++) v[j]![i] = temp[j]!;
      }
      for (i = 0; i < ncolumns; i++) temp[i] = w[index[i]!]!;
      for (i = 0; i < ncolumns; i++) w[i] = temp[i]!;
    } else {
      for (j = 0; j < nrows; j++) {
        const s = w[j]!;
        for (i = 0; i < nrows; i++) v[i]![j]! *= s;
      }
      const index = sortIndex(nrows, w);
      for (i = 0; i < Math.trunc(nrows / 2); i++) {
        j = index[i]!;
        index[i] = index[nrows - 1 - i]!;
        index[nrows - 1 - i] = j;
      }
      for (j = 0; j < ncolumns; j++) {
        for (i = 0; i < nrows; i++) temp[i] = u[index[i]!]![j]!;
        for (i = 0; i < nrows; i++) u[i]![j] = temp[i]!;
      }
      for (j = 0; j < nrows; j++) {
        for (i = 0; i < nrows; i++) temp[i] = v[j]![index[i]!]!;
        for (i = 0; i < nrows; i++) v[j]![i] = temp[i]!;
      }
      for (i = 0; i < nrows; i++) temp[i] = w[index[i]!]!;
      for (i = 0; i < nrows; i++) w[i] = temp[i]!;
    }
  }
  return error;
}
