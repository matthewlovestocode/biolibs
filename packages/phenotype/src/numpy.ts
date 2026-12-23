/**
 * The handful of NumPy operations `Bio.phenotype` performs, each with NumPy's own edge behaviour.
 *
 * None of these is a general array library: they are the four calls the module makes — interpolating a
 * signal, building the time points of a slice, averaging, and the standard deviation of a difference
 * series — plus SciPy's trapezoidal integration, written so that the answers match element for element.
 */

/**
 * `numpy.interp(x, xp, fp, left=NaN, right=NaN)`: piecewise linear interpolation.
 *
 * `xp` must already be ascending, which it is here: the callers hand over the sorted time points of a
 * well. A point outside the range gives `NaN` rather than the nearest value, because `Bio.phenotype`
 * passes `left` and `right` explicitly to say that a time that was never sampled has no signal.
 *
 * @param x - The point to interpolate at.
 * @param xp - The sampled points, ascending.
 * @param fp - The value at each sampled point.
 * @returns The interpolated value, or `NaN` outside `[xp[0], xp[xp.length - 1]]`.
 */
export function interp(x: number, xp: readonly number[], fp: readonly number[]): number {
  const n = xp.length;
  if (n === 0) return Number.NaN;
  if (n === 1) return x === xp[0] ? fp[0]! : Number.NaN;
  if (Number.isNaN(x)) return Number.NaN;
  if (x < xp[0]!) return Number.NaN;
  if (x > xp[n - 1]!) return Number.NaN;
  if (x === xp[n - 1]!) return fp[n - 1]!;

  // NumPy searches for the interval with a binary search and then interpolates within it. The slope is
  // computed per interval, as NumPy's compiled loop does, so the rounding matches.
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xp[mid]! <= x) lo = mid;
    else hi = mid;
  }
  const x0 = xp[lo]!;
  const x1 = xp[lo + 1]!;
  const f0 = fp[lo]!;
  const f1 = fp[lo + 1]!;
  if (x === x0) return f0;
  const slope = (f1 - f0) / (x1 - x0);
  // NumPy computes the value from the left point, then from the right, and prefers the left unless it
  // is not finite: the two differ in the last bit near the ends of an interval.
  const fromLeft = slope * (x - x0) + f0;
  if (Number.isFinite(fromLeft)) return fromLeft;
  const fromRight = slope * (x - x1) + f1;
  if (Number.isFinite(fromRight)) return fromRight;
  if (f0 === f1) return f0;
  return fromLeft;
}

/**
 * `numpy.arange(start, stop, step)`: evenly spaced points, the stop excluded.
 *
 * The length is computed once, by rounding `(stop - start) / step` up, and each point is then
 * `start + i * step` — not a running sum — so the drift is NumPy's and not an accumulation of its own.
 *
 * @param start - The first point.
 * @param stop - The point to stop before.
 * @param step - The spacing; `1` where the caller gave none, as a slice without a step does.
 * @returns The points, which is empty when `step` points away from `stop`.
 */
export function arange(start: number, stop: number, step = 1): number[] {
  if (step === 0) return [];
  const length = Math.ceil((stop - start) / step);
  if (!(length > 0)) return [];
  const out: number[] = [];
  for (let i = 0; i < length; i++) out.push(start + i * step);
  return out;
}

/**
 * `numpy.array(values).mean()`: the arithmetic mean, by NumPy's pairwise summation.
 *
 * @param values - The values; an empty one gives `NaN`, as NumPy's does after a warning.
 * @returns The mean.
 */
export function mean(values: readonly number[]): number {
  if (values.length === 0) return Number.NaN;
  return pairwiseSum(values, 0, values.length) / values.length;
}

/**
 * `numpy.array(values).std()`: the population standard deviation, divisor `n`.
 *
 * @param values - The values.
 * @returns The standard deviation, or `NaN` for an empty input.
 */
export function std(values: readonly number[]): number {
  if (values.length === 0) return Number.NaN;
  const m = mean(values);
  const squares = values.map((v) => (v - m) * (v - m));
  return Math.sqrt(pairwiseSum(squares, 0, squares.length) / values.length);
}

/**
 * `scipy.integrate.trapezoid(y, x)`: the area under the curve by the trapezoidal rule.
 *
 * @param y - The values. @param x - The points they were sampled at, ascending.
 * @returns The area, `0` for fewer than two points.
 */
export function trapezoid(y: readonly number[], x: readonly number[]): number {
  const n = Math.min(y.length, x.length);
  const terms: number[] = [];
  for (let i = 0; i + 1 < n; i++) terms.push(((x[i + 1]! - x[i]!) * (y[i + 1]! + y[i]!)) / 2);
  return pairwiseSum(terms, 0, terms.length);
}

/** The block size NumPy's pairwise summation stops recursing at. */
const BLOCKSIZE = 128;

/**
 * NumPy's pairwise summation, which is what makes its sums differ from a left-to-right loop.
 *
 * Up to {@link BLOCKSIZE} values are added in eight running partial sums, unrolled as NumPy's loop is;
 * above that the range is split in half, the halves summed and the two added. The result is both more
 * accurate than a naive sum and, more to the point here, the same value NumPy reports.
 *
 * @param values - The values. @param start - The first index. @param n - How many to add.
 * @returns Their sum.
 */
function pairwiseSum(values: readonly number[], start: number, n: number): number {
  if (n < 8) {
    let total = 0;
    for (let i = 0; i < n; i++) total += values[start + i]!;
    return total;
  }
  if (n <= BLOCKSIZE) {
    // Eight partial sums, each taking every eighth value, then combined as NumPy combines them.
    let r0 = values[start]!;
    let r1 = values[start + 1]!;
    let r2 = values[start + 2]!;
    let r3 = values[start + 3]!;
    let r4 = values[start + 4]!;
    let r5 = values[start + 5]!;
    let r6 = values[start + 6]!;
    let r7 = values[start + 7]!;
    let i = 8;
    for (; i + 7 < n; i += 8) {
      r0 += values[start + i]!;
      r1 += values[start + i + 1]!;
      r2 += values[start + i + 2]!;
      r3 += values[start + i + 3]!;
      r4 += values[start + i + 4]!;
      r5 += values[start + i + 5]!;
      r6 += values[start + i + 6]!;
      r7 += values[start + i + 7]!;
    }
    let total = ((r0 + r1) + (r2 + r3)) + ((r4 + r5) + (r6 + r7));
    for (; i < n; i++) total += values[start + i]!;
    return total;
  }
  // Split on a multiple of eight, as NumPy does, so each half is itself unrolled the same way.
  let half = n / 2;
  half -= half % 8;
  return pairwiseSum(values, start, half) + pairwiseSum(values, start + half, n - half);
}
