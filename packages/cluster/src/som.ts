/** Self-organising maps on a rectangular grid (`somcluster`). */
import { setmetric, type Mask, type Matrix } from "./metrics.js";
import { uniform } from "./random.js";

/** The grid's cells: `celldata[ix][iy]` is a cell's vector. */
export type CellData = Float64Array[][];

/** A cell's vector as the one-column matrix the transposed distance functions read. */
const column = (cell: Float64Array): number[][] => Array.from(cell, (v) => [v]);

/** Train the grid: random cells, then `niter` steps each pulling the cells near an item's best cell towards the item. */
function somworker(nrows: number, ncolumns: number, data: Matrix, mask: Mask, weights: ArrayLike<number>, transpose: number, nxgrid: number, nygrid: number, inittau: number, celldata: CellData, niter: number, dist: string): void {
  const nelements = transpose === 0 ? nrows : ncolumns;
  const ndata = transpose === 0 ? ncolumns : nrows;
  let i: number, j: number, ix: number, iy: number;
  const maxradius = Math.sqrt(nxgrid * nxgrid + nygrid * nygrid);
  const stddata = new Float64Array(nelements);
  const metric = setmetric(dist);
  for (i = 0; i < nelements; i++) {
    let n = 0;
    for (j = 0; j < ndata; j++) {
      if (transpose === 0 ? mask[i]![j]! : mask[j]![i]!) {
        let term = transpose === 0 ? data[i]![j]! : data[j]![i]!;
        term = term * term;
        stddata[i]! += term;
        n++;
      }
    }
    if (stddata[i]! > 0) stddata[i] = Math.sqrt(stddata[i]! / n);
    else stddata[i] = 1;
  }
  const dummymask: Int32Array[] = transpose === 0
    ? Array.from({ length: nygrid }, () => new Int32Array(ndata).fill(1))
    : Array.from({ length: ndata }, () => new Int32Array(1).fill(1));
  for (ix = 0; ix < nxgrid; ix++) {
    for (iy = 0; iy < nygrid; iy++) {
      let sum = 0;
      const cell = celldata[ix]![iy]!;
      for (i = 0; i < ndata; i++) {
        const term = -1.0 + 2.0 * uniform();
        cell[i] = term;
        sum += term * term;
      }
      sum = Math.sqrt(sum / ndata);
      for (i = 0; i < ndata; i++) cell[i]! /= sum;
    }
  }
  const index = new Int32Array(nelements);
  for (i = 0; i < nelements; i++) index[i] = i;
  for (i = 0; i < nelements; i++) {
    j = Math.trunc(i + (nelements - i) * uniform());
    ix = index[j]!;
    index[j] = index[i]!;
    index[i] = ix;
  }
  for (let iter = 0; iter < niter; iter++) {
    let ixbest = 0;
    let iybest = 0;
    const iobject = index[iter % nelements]!;
    const radius = maxradius * (1 - iter / niter);
    const tau = inittau * (1 - iter / niter);
    if (transpose === 0) {
      let closest = metric(ndata, data, celldata[ixbest]!, mask, dummymask, weights, iobject, iybest, transpose);
      for (ix = 0; ix < nxgrid; ix++) {
        for (iy = 0; iy < nygrid; iy++) {
          const distance = metric(ndata, data, celldata[ix]!, mask, dummymask, weights, iobject, iy, transpose);
          if (distance < closest) { ixbest = ix; iybest = iy; closest = distance; }
        }
      }
    } else {
      let closest = metric(ndata, data, column(celldata[ixbest]![iybest]!), mask, dummymask, weights, iobject, 0, transpose);
      for (ix = 0; ix < nxgrid; ix++) {
        for (iy = 0; iy < nygrid; iy++) {
          // As in C: the cell compared is always the best so far, never (ix, iy), so the best cell stays (0, 0).
          const distance = metric(ndata, data, column(celldata[ixbest]![iybest]!), mask, dummymask, weights, iobject, 0, transpose);
          if (distance < closest) { ixbest = ix; iybest = iy; closest = distance; }
        }
      }
    }
    for (ix = 0; ix < nxgrid; ix++) {
      for (iy = 0; iy < nygrid; iy++) {
        if (Math.sqrt((ix - ixbest) * (ix - ixbest) + (iy - iybest) * (iy - iybest)) < radius) {
          let sum = 0;
          const cell = celldata[ix]![iy]!;
          for (i = 0; i < ndata; i++) {
            if ((transpose === 0 ? mask[iobject]![i]! : mask[i]![iobject]!) === 0) continue;
            cell[i]! += tau * ((transpose === 0 ? data[iobject]![i]! : data[i]![iobject]!) / stddata[iobject]! - cell[i]!);
          }
          for (i = 0; i < ndata; i++) {
            let term = cell[i]!;
            term = term * term;
            sum += term;
          }
          if (sum > 0) {
            sum = Math.sqrt(sum / ndata);
            for (i = 0; i < ndata; i++) cell[i]! /= sum;
          }
        }
      }
    }
  }
}

/** Give each item the grid cell whose vector is closest to it. */
function somassign(nrows: number, ncolumns: number, data: Matrix, mask: Mask, weights: ArrayLike<number>, transpose: number, nxgrid: number, nygrid: number, celldata: CellData, dist: string, clusterid: Int32Array[]): void {
  const ndata = transpose === 0 ? ncolumns : nrows;
  const metric = setmetric(dist);
  if (transpose === 0) {
    const dummymask = Array.from({ length: nygrid }, () => new Int32Array(ncolumns).fill(1));
    for (let i = 0; i < nrows; i++) {
      let ixbest = 0;
      let iybest = 0;
      let closest = metric(ndata, data, celldata[ixbest]!, mask, dummymask, weights, i, iybest, transpose);
      for (let ix = 0; ix < nxgrid; ix++) {
        for (let iy = 0; iy < nygrid; iy++) {
          const distance = metric(ndata, data, celldata[ix]!, mask, dummymask, weights, i, iy, transpose);
          if (distance < closest) { ixbest = ix; iybest = iy; closest = distance; }
        }
      }
      clusterid[i]![0] = ixbest;
      clusterid[i]![1] = iybest;
    }
  } else {
    const dummymask = Array.from({ length: nrows }, () => new Int32Array(1).fill(1));
    // As in C, the search for each item starts from the cell the item before it was given.
    let ixbest = 0;
    let iybest = 0;
    for (let i = 0; i < ncolumns; i++) {
      let closest = metric(ndata, data, column(celldata[ixbest]![iybest]!), mask, dummymask, weights, i, 0, transpose);
      for (let ix = 0; ix < nxgrid; ix++) {
        for (let iy = 0; iy < nygrid; iy++) {
          const distance = metric(ndata, data, column(celldata[ix]![iy]!), mask, dummymask, weights, i, 0, transpose);
          if (distance < closest) { ixbest = ix; iybest = iy; closest = distance; }
        }
      }
      clusterid[i]![0] = ixbest;
      clusterid[i]![1] = iybest;
    }
  }
}

/**
 * Fit a self-organising map to the rows of a matrix (its columns, if `transpose`) and assign each to a cell.
 * Does nothing when there are fewer than two items.
 *
 * @param nrows - Rows of `data`.
 * @param ncolumns - Columns of `data`.
 * @param data - The data.
 * @param mask - Which data are present.
 * @param weight - A weight for each column (each row, if `transpose`).
 * @param transpose - 0 to cluster rows, otherwise columns.
 * @param nxgrid - The grid's first dimension.
 * @param nygrid - The grid's second dimension.
 * @param inittau - The initial learning rate.
 * @param niter - How many training steps.
 * @param dist - The distance measure's letter.
 * @param celldata - Receives the cells' vectors: `nxgrid` x `nygrid` x (number of data per item).
 * @param clusterid - Receives each item's cell as `[ix, iy]`.
 */
export function somcluster(nrows: number, ncolumns: number, data: Matrix, mask: Mask, weight: ArrayLike<number>, transpose: number, nxgrid: number, nygrid: number, inittau: number, niter: number, dist: string, celldata: CellData, clusterid: Int32Array[]): void {
  const nobjects = transpose === 0 ? nrows : ncolumns;
  if (nobjects < 2) return;
  somworker(nrows, ncolumns, data, mask, weight, transpose, nxgrid, nygrid, inittau, celldata, niter, dist);
  somassign(nrows, ncolumns, data, mask, weight, transpose, nxgrid, nygrid, celldata, dist, clusterid);
}
