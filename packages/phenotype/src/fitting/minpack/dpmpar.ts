/**
 * MINPACK's machine constants, and the small helpers its routines share.
 *
 * The Fortran asks `dpmpar` for three numbers; in IEEE double arithmetic they are these.
 */

/** `dpmpar(1)`: the machine epsilon, the relative spacing at 1. */
export const EPSMCH = 2.220446049250313e-16;

/** `dpmpar(2)`: the smallest positive normalized value. */
export const DWARF = 2.2250738585072014e-308;

/** `dpmpar(3)`: the largest finite value. */
export const GIANT = 1.7976931348623157e308;

/**
 * The Euclidean norm, by MINPACK's own `enorm`.
 *
 * A plain `sqrt(sum of squares)` would overflow or underflow where the Fortran does not, and — more to
 * the point for a port that has to walk the same path through the optimizer — it would round
 * differently. The three accumulators and the two cut-offs below are the Fortran's.
 *
 * @param x - The vector. @param n - How many of its entries to use; all of them by default.
 * @returns Its norm.
 */
export function enorm(x: readonly number[], n = x.length): number {
  const rdwarf = 3.834e-20;
  const rgiant = 1.304e19;
  let s1 = 0;
  let s2 = 0;
  let s3 = 0;
  let x1max = 0;
  let x3max = 0;
  const floatn = n;
  const agiant = rgiant / floatn;

  for (let i = 0; i < n; i++) {
    const xabs = Math.abs(x[i]!);
    if (xabs > rdwarf && xabs < agiant) {
      // Sum for intermediate components.
      s2 += xabs * xabs;
      continue;
    }
    if (xabs > rdwarf) {
      // Sum for large components.
      if (xabs > x1max) {
        s1 = 1 + s1 * (x1max / xabs) * (x1max / xabs);
        x1max = xabs;
      } else {
        s1 += (xabs / x1max) * (xabs / x1max);
      }
      continue;
    }
    // Sum for small components.
    if (xabs > x3max) {
      s3 = 1 + s3 * (x3max / xabs) * (x3max / xabs);
      x3max = xabs;
    } else if (xabs !== 0) {
      s3 += (xabs / x3max) * (xabs / x3max);
    }
  }

  if (s1 !== 0) return x1max * Math.sqrt(s1 + (s2 / x1max) / x1max);
  if (s2 !== 0) {
    return s2 >= x3max
      ? Math.sqrt(s2 * (1 + (x3max / s2) * (x3max * s3)))
      : Math.sqrt(x3max * ((s2 / x3max) + (x3max * s3)));
  }
  return x3max * Math.sqrt(s3);
}

/** `max(a, b)`, written out so the Fortran's `dmax1` reads the same here. */
export const dmax1 = (a: number, b: number): number => (a > b ? a : b);

/** `min(a, b)`, for the Fortran's `dmin1`. */
export const dmin1 = (a: number, b: number): number => (a < b ? a : b);
