/**
 * The argument checks `Bio.Cluster` makes before it clusters anything, with Biopython's messages: those of
 * its Python layer (`__check_data` and friends) and those of the C extension's converters.
 */
import { RuntimeError, ValueError } from "@biolibs/core";

/** A matrix as callers give it: rows of numbers. */
export type MatrixLike = ArrayLike<ArrayLike<number>>;

/**
 * A distance matrix as callers give it: rows where row `i` holds the distances to items `0..i-1`, a full
 * square matrix (of which that lower triangle is read), or the lower triangle flattened row by row.
 */
export type DistanceLike = ArrayLike<ArrayLike<number>> | ArrayLike<number>;

/** A checked matrix and its shape. */
export interface Checked<T> {
  /** The rows, copied. */
  rows: T[];
  /** How many rows. */
  nrows: number;
  /** How many columns. */
  ncols: number;
}

/** Whether a value is a list of some kind rather than a number. */
const isList = (v: unknown): v is ArrayLike<unknown> => typeof v === "object" && v !== null && typeof (v as ArrayLike<unknown>).length === "number";

/** The common length of the rows, or -1 if `m` is not a rectangle of rows. */
function width(m: ArrayLike<unknown>): number {
  if (m.length === 0 || !isList(m[0])) return -1;
  const w = m[0].length;
  for (let i = 1; i < m.length; i++) if (!isList(m[i]) || (m[i] as ArrayLike<unknown>).length !== w) return -1;
  return w;
}

/**
 * The data matrix, copied as doubles (`__check_data`, then the extension's emptiness check).
 *
 * @throws ValueError `data should be 2-dimensional`, `data contains NaN values`, `data matrix is empty`.
 */
export function checkData(data: MatrixLike): Checked<Float64Array> {
  const ncols = isList(data) ? width(data) : -1;
  if (ncols < 0) throw new ValueError("data should be 2-dimensional");
  const rows = Array.from(data as ArrayLike<ArrayLike<number>>, (r) => Float64Array.from(r, Number));
  for (const r of rows) for (const v of r) if (Number.isNaN(v)) throw new ValueError("data contains NaN values");
  return { rows, nrows: rows.length, ncols };
}

/** The extension's refusal of a matrix with no rows or no columns. */
export function notEmpty(data: Checked<unknown>): void {
  if (data.nrows < 1 || data.ncols < 1) throw new ValueError("data matrix is empty");
}

/**
 * The mask, copied as C ints (`__check_mask`); all ones if none is given. Its shape is not compared with
 * the data's here: each function words that complaint differently.
 *
 * @throws ValueError `mask has incorrect rank 1 (expected 2)` for a mask that is not rows of numbers.
 */
export function checkMask(mask: MatrixLike | null | undefined, nrows: number, ncols: number): Checked<Int32Array> {
  if (mask === null || mask === undefined) return { rows: Array.from({ length: nrows }, () => new Int32Array(ncols).fill(1)), nrows, ncols };
  const w = width(mask);
  if (w < 0) throw new ValueError("mask has incorrect rank 1 (expected 2)");
  return { rows: Array.from(mask, (r) => Int32Array.from(r, (v) => Math.trunc(Number(v)))), nrows: mask.length, ncols: w };
}

/**
 * Compare the mask's shape with the data's.
 *
 * @param paren - Which of the extension's two wordings to use: `(3 x 2, expected 3 x 4)` or, without the
 * parentheses, `3 x 2 (expected 3 x 4)`.
 */
export function sameShape(mask: Checked<unknown>, data: Checked<unknown>, paren: boolean): void {
  if (data.nrows === mask.nrows && data.ncols === mask.ncols) return;
  const got = `${mask.nrows} x ${mask.ncols}`, want = `${data.nrows} x ${data.ncols}`;
  throw new ValueError(paren ? `mask has incorrect dimensions (${got}, expected ${want})` : `mask has incorrect dimensions ${got} (expected ${want})`);
}

/**
 * The weights, copied as doubles (`__check_weight`); all ones if none are given.
 *
 * @throws ValueError `weight contains NaN values`.
 */
export function checkWeight(weight: ArrayLike<number> | null | undefined, ndata: number): Float64Array {
  if (weight === null || weight === undefined) return new Float64Array(ndata).fill(1);
  const w = Float64Array.from(weight, Number);
  for (const v of w) if (Number.isNaN(v)) throw new ValueError("weight contains NaN values");
  return w;
}

/**
 * Compare the number of weights with the number of data per item.
 *
 * @param runtime - Whether the extension raises `RuntimeError` here (it does in most functions) or `ValueError`.
 */
export function weightSize(weight: Float64Array, ndata: number, runtime: boolean): void {
  if (weight.length === ndata) return;
  const msg = `weight has incorrect size ${weight.length} (expected ${ndata})`;
  throw runtime ? new RuntimeError(msg) : new ValueError(msg);
}

/** One letter naming a method or a distance measure, checked against the letters allowed. */
export function letter(value: unknown, variable: string, allowed: string): string {
  if (typeof value !== "string") throw new ValueError(`${variable} should be a string`);
  if (Array.from(value).length !== 1) throw new ValueError(`${variable} should be a single character`);
  if (value.charCodeAt(0) < 128 && allowed.includes(value)) return value;
  throw new ValueError(`unknown ${variable} function specified (should be one of '${allowed}')`);
}

/**
 * The starting assignment and the number of passes (`__check_initialid`): with an assignment the passes
 * become 0, meaning "start from this".
 *
 * @throws ValueError `npass should be a positive integer`, when there is no assignment to start from.
 */
export function checkInitialid(initialid: ArrayLike<number> | null | undefined, npass: number, nitems: number): [Int32Array, number] {
  if (initialid === null || initialid === undefined) {
    if (npass <= 0) throw new ValueError("npass should be a positive integer");
    return [new Int32Array(nitems), npass];
  }
  return [Int32Array.from(initialid, (v) => Math.trunc(Number(v))), 0];
}

/**
 * How many clusters an assignment names, having checked that it names them all (`check_clusterid`).
 *
 * @throws ValueError `incorrect size (2, expected 3)`, `negative cluster number found`, `cluster 1 is empty`.
 */
export function checkClusterid(clusterid: Int32Array, nitems: number): number {
  if (nitems !== clusterid.length) throw new ValueError(`incorrect size (${clusterid.length}, expected ${nitems})`);
  let nclusters = 0;
  for (const j of clusterid) {
    if (j > nclusters) nclusters = j;
    if (j < 0) throw new ValueError("negative cluster number found");
  }
  nclusters++;
  const number = new Int32Array(nclusters);
  for (const j of clusterid) number[j]!++;
  for (let j = 0; j < nclusters; j++) if (number[j] === 0) throw new ValueError(`cluster ${j} is empty`);
  return nclusters;
}

/** Indices of the members of a cluster (`__check_index`): none is `[0]`, a number is itself alone. */
export function checkIndex(index: number | ArrayLike<number> | null | undefined): Int32Array {
  if (index === null || index === undefined) return new Int32Array(1);
  if (typeof index === "number") return Int32Array.of(index);
  return Int32Array.from(index, (v) => Math.trunc(Number(v)));
}

/**
 * A distance matrix as its lower triangle, copied (`__check_distancematrix` and the extension's converter).
 * The caller's matrix is never written to.
 *
 * @returns Rows where row `i` has `i` entries.
 * @throws ValueError for a matrix that is empty, not square, of a length that is no triangle's, has a row of
 * the wrong length, or holds a NaN.
 */
export function checkDistanceMatrix(distance: DistanceLike): Float64Array[] {
  const nan = (row: ArrayLike<number>): boolean => { for (let i = 0; i < row.length; i++) if (Number.isNaN(Number(row[i]))) return true; return false; };
  if (distance.length === 0 || !isList(distance[0])) {
    // One-dimensional: the triangle, row after row.
    const flat = Float64Array.from(distance as ArrayLike<number>, Number);
    if (nan(flat)) throw new ValueError("distancematrix contains NaN values");
    const m = flat.length;
    if (m === 0) throw new ValueError("distance matrix is empty");
    const n = Math.trunc(1 + Math.sqrt(1 + 8 * m) / 2);
    if (n * n - n !== 2 * m) throw new ValueError("distance matrix has unexpected size.");
    const rows: Float64Array[] = [];
    for (let i = 0, p = 0; i < n; p += i, i++) rows.push(flat.slice(p, p + i));
    return rows;
  }
  const matrix = distance as ArrayLike<ArrayLike<number>>;
  const n = matrix.length;
  const w = width(matrix);
  if (w >= 0) {
    // Rectangular: numpy makes one two-dimensional array of it.
    for (let i = 0; i < n; i++) if (nan(matrix[i]!)) throw new ValueError("distancematrix contains NaN values");
    if (w === 0) throw new ValueError("distance matrix is empty");
    if (w !== n) throw new ValueError("distance matrix is not square.");
    return Array.from(matrix, (row, i) => Float64Array.from({ length: i }, (_, j) => Number(row[j])));
  }
  const rows: Float64Array[] = [];
  for (let i = 0; i < n; i++) {
    const row = matrix[i]!;
    if (row.length !== i) throw new ValueError(`row ${i} has incorrect size (${row.length}, expected ${i})`);
    if (nan(row)) throw new ValueError("distancematrix contains NaN values");
    rows.push(Float64Array.from(row, Number));
  }
  return rows;
}
