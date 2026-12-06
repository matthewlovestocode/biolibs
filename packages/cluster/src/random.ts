/**
 * The C Clustering Library's random numbers: L'Ecuyer's combined generator, a binomial sampler (BTPE) and
 * the random first assignment of items to clusters.
 *
 * The C library seeds itself from the clock and offers no way to set the seed. Here the state can be read
 * and set, so that a run can be repeated -- and so that the port can be compared with the C library started
 * from the same state.
 */

const M1 = 2147483563;
const M2 = 2147483399;

/** The generator's two state words; both zero means "not yet seeded". */
let s1 = 0;
let s2 = 0;

/**
 * The generator's state: read it, or set it.
 *
 * @param state - Two integers in [1, 2147483562] and [1, 2147483398]; if either is 0 the generator seeds
 * itself (unrepeatably) at its next use. Leave out to only read.
 * @returns The state before the call.
 */
export function seed(state?: readonly [number, number]): [number, number] {
  const was: [number, number] = [s1, s2];
  if (state !== undefined) { s1 = Math.trunc(state[0]); s2 = Math.trunc(state[1]); }
  return was;
}

/**
 * A uniform random number in (0, 1), never 0 or 1.
 *
 * @returns The number; the state advances.
 */
export function uniform(): number {
  let z: number;
  const scale = 1.0 / M1;
  if (s1 === 0 || s2 === 0) {
    s1 = 1 + Math.floor(Math.random() * (M1 - 1));
    s2 = 1 + Math.floor(Math.random() * (M2 - 1));
  }
  do {
    let k = Math.trunc(s1 / 53668);
    s1 = 40014 * (s1 - k * 53668) - k * 12211;
    if (s1 < 0) s1 += M1;
    k = Math.trunc(s2 / 52774);
    s2 = 40692 * (s2 - k * 52774) - k * 3791;
    if (s2 < 0) s2 += M2;
    z = s1 - s2;
    if (z < 1) z += M1 - 1;
  } while (z === M1);
  return z * scale;
}

/**
 * A binomial random number: successes in `n` trials of probability `p`. Inversion when `n*p < 30`,
 * Kachitvichyanukul and Schmeiser's BTPE otherwise.
 *
 * @param n - Trials.
 * @param p - Probability of success, at most 0.5 in every use the library makes of it.
 */
export function binomial(n: number, p: number): number {
  const q = 1 - p;
  if (n * p < 30.0) {
    const s = p / q;
    const a = (n + 1) * s;
    let r = Math.exp(n * Math.log(q));
    let x = 0;
    let u = uniform();
    for (;;) {
      if (u < r) return x;
      u -= r;
      x++;
      r *= a / x - s;
    }
  } else {
    const fm = n * p + p;
    const m = Math.trunc(fm);
    const p1 = Math.floor(2.195 * Math.sqrt(n * p * q) - 4.6 * q) + 0.5;
    const xm = m + 0.5;
    const xl = xm - p1;
    const xr = xm + p1;
    const c = 0.134 + 20.5 / (15.3 + m);
    const a = (fm - xl) / (fm - xl * p);
    const b = (xr - fm) / (xr * q);
    const lambdal = a * (1.0 + 0.5 * a);
    const lambdar = b * (1.0 + 0.5 * b);
    const p2 = p1 * (1 + 2 * c);
    const p3 = p2 + c / lambdal;
    const p4 = p3 + c / lambdar;
    for (;;) {
      let y: number;
      let u = uniform();
      let v = uniform();
      u *= p4;
      if (u <= p1) return Math.trunc(xm - p1 * v + u);
      if (u > p2) {
        if (u > p3) {
          y = Math.trunc(xr - Math.log(v) / lambdar);
          if (y > n) continue;
          v = v * (u - p3) * lambdar;
        } else {
          y = Math.trunc(xl + Math.log(v) / lambdal);
          if (y < 0) continue;
          v = v * (u - p2) * lambdal;
        }
      } else {
        const x = xl + (u - p1) / c;
        v = v * c + 1.0 - Math.abs(m - x + 0.5) / p1;
        if (v > 1) continue;
        y = Math.trunc(x);
      }
      const k = Math.abs(y - m);
      if (k > 20 && k < 0.5 * n * p * q - 1.0) {
        const rho = (k / (n * p * q)) * ((k * (k / 3.0 + 0.625) + 0.1666666666666) / (n * p * q) + 0.5);
        const t = (-k * k) / (2 * n * p * q);
        const A = Math.log(v);
        if (A < t - rho) return y;
        else if (A > t + rho) continue;
        else {
          const x1 = y + 1;
          const f1 = m + 1;
          const z = n + 1 - m;
          const w = n - y + 1;
          const x2 = x1 * x1;
          const f2 = f1 * f1;
          const z2 = z * z;
          const w2 = w * w;
          if (A > xm * Math.log(f1 / x1) + (n - m + 0.5) * Math.log(z / w)
            + (y - m) * Math.log((w * p) / (x1 * q))
            + (13860 - (462 - (132 - (99 - 140 / f2) / f2) / f2) / f2) / f1 / 166320
            + (13860 - (462 - (132 - (99 - 140 / z2) / z2) / z2) / z2) / z / 166320
            + (13860 - (462 - (132 - (99 - 140 / x2) / x2) / x2) / x2) / x1 / 166320
            + (13860 - (462 - (132 - (99 - 140 / w2) / w2) / w2) / w2) / w / 166320)
            continue;
          return y;
        }
      } else {
        const s = p / q;
        const aa = s * (n + 1);
        let f = 1.0;
        for (let i = m; i < y; f *= aa / ++i - s);
        for (let i = y; i < m; f /= aa / ++i - s);
        if (v > f) continue;
        return y;
      }
    }
  }
}

/**
 * Assign `nelements` items to `nclusters` clusters at random, leaving no cluster empty: cluster sizes are
 * drawn first, then the assignment is shuffled.
 *
 * @param nclusters - How many clusters.
 * @param nelements - How many items.
 * @param clusterid - Receives each item's cluster.
 */
export function randomassign(nclusters: number, nelements: number, clusterid: Int32Array): void {
  let i: number, j: number;
  let k = 0;
  let n = nelements - nclusters;
  for (i = 0; i < nclusters - 1; i++) {
    const p = 1.0 / (nclusters - i);
    j = binomial(n, p);
    n -= j;
    j += k + 1;
    for (; k < j; k++) clusterid[k] = i;
  }
  for (; k < nelements; k++) clusterid[k] = i;
  for (i = 0; i < nelements; i++) {
    j = Math.trunc(i + (nelements - i) * uniform());
    k = clusterid[j]!;
    clusterid[j] = clusterid[i]!;
    clusterid[i] = k;
  }
}
