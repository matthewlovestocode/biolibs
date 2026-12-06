/** The C Clustering Library's `mean` and `median`. */

/**
 * The arithmetic mean of the first `n` values, summed four at a time as the C library sums them (the order
 * of the additions decides the last bit of the result).
 *
 * @param n - How many values.
 * @param a - The values.
 */
export function mean(n: number, a: ArrayLike<number>): number {
  let result = 0;
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
  const nstep4 = n - (n % 4);
  for (let i = 0; i < nstep4; i += 4) {
    s0 += a[i]!;
    s1 += a[i + 1]!;
    s2 += a[i + 2]!;
    s3 += a[i + 3]!;
  }
  for (let i = nstep4; i < n; i++) result += a[i]!;
  result += (s0 + s1) + (s2 + s3);
  return result / n;
}

/**
 * The median of the first `n` values, found by partial partitioning. **`x` is reordered.**
 *
 * @param n - How many values; 0 gives 0.
 * @param x - The values, partly sorted on return.
 */
export function median(n: number, x: { [i: number]: number }): number {
  let i = 0, j = 0;
  const nr = Math.trunc(n / 2);
  const nl = nr - 1;
  const even = n === 2 * nr;
  let lo = 0;
  let hi = n - 1;
  if (n < 3) {
    if (n < 1) return 0;
    if (n === 1) return x[0]!;
    return 0.5 * (x[0]! + x[1]!);
  }
  do {
    let loop: boolean;
    const mid = Math.trunc((lo + hi) / 2);
    let result = x[mid]!;
    let xlo = x[lo]!;
    let xhi = x[hi]!;
    if (xhi < xlo) { const temp = xlo; xlo = xhi; xhi = temp; }
    if (result > xhi) result = xhi;
    else if (result < xlo) result = xlo;
    i = lo;
    j = hi;
    do {
      while (x[i]! < result) i++;
      while (x[j]! > result) j--;
      loop = false;
      if (i < j) {
        const temp = x[i]!; x[i] = x[j]!; x[j] = temp;
        i++;
        j--;
        if (i <= j) loop = true;
      }
    } while (loop);
    if (even) {
      if (j === nl && i === nr) {
        let xmax = x[0]!;
        let xmin = x[n - 1]!;
        for (let k = lo; k <= j; k++) xmax = xmax > x[k]! ? xmax : x[k]!;
        for (let k = i; k <= hi; k++) xmin = xmin < x[k]! ? xmin : x[k]!;
        return 0.5 * (xmin + xmax);
      }
      if (j < nl) lo = i;
      if (i > nr) hi = j;
      if (i === j) {
        if (i === nl) lo = nl;
        if (j === nr) hi = nr;
      }
    } else {
      if (j < nr) lo = i;
      if (i > nr) hi = j;
      if (i === j && i === nr) return result;
    }
  } while (lo < hi - 1);
  if (even) return 0.5 * (x[nl]! + x[nr]!);
  if (x[lo]! > x[hi]!) { const temp = x[lo]!; x[lo] = x[hi]!; x[hi] = temp; }
  return x[nr]!;
}
