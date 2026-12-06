/**
 * The C Clustering Library's index sort and the weighted ranks built on it, as `cluster.c` has them.
 *
 * The sort is an introspective quicksort over an index array. For a stretch of more than 71 elements with an
 * even length it picks its pivot with a small generator of its own, whose state carries from one sort to the
 * next for the life of the process; which of two equal values comes first can depend on it, so it is kept.
 */

/** The largest C `int`, used by the partition to say "this stretch is already sorted". */
const INF = 2147483647;

/** State of the pivot generator; C keeps it in a function-level static. */
let cheapSeed = 0;

/**
 * The pivot generator's state: read it, or set it to replay a run.
 *
 * @param seed - A new state; leave out to only read.
 * @returns The state before the call.
 */
export function sortSeed(seed?: number): number {
  const was = cheapSeed;
  if (seed !== undefined) cheapSeed = seed | 0;
  return was;
}

/** The next pivot number: `seed * 7 + 13`, reduced when it passes 200000033. */
function cheapRandom(): number {
  const base = 200000033;
  cheapSeed = cheapSeed * 7 + 13;
  if (cheapSeed > base) cheapSeed %= base;
  return cheapSeed;
}

/** Which of three positions holds the middle value. */
function medianOf3(arr: ArrayLike<number>, index: Int32Array, a: number, b: number, c: number): number {
  if (arr[index[a]!]! < arr[index[b]!]!) {
    if (arr[index[b]!]! < arr[index[c]!]!) return b;
    else if (arr[index[a]!]! < arr[index[c]!]!) return c;
    else return a;
  } else {
    if (arr[index[a]!]! < arr[index[c]!]!) return a;
    else if (arr[index[b]!]! < arr[index[c]!]!) return c;
    else return b;
  }
}

/** Sort `index[l..r]` by one partition pass and then insertion; used for stretches of 71 or fewer. */
function insertionSort(a: ArrayLike<number>, index: Int32Array, l: number, r: number): void {
  if (r <= l) return;
  let i = l, j = r;
  let value = a[index[(l + r) >> 1]!]!;
  while (i <= j) {
    while (a[index[i]!]! < value) i++;
    while (a[index[j]!]! > value) j--;
    if (i <= j) {
      const t = index[i]!; index[i] = index[j]!; index[j] = t;
      i++;
      j--;
    }
  }
  for (i = l + 1; i <= r; i++) {
    j = i - 1;
    value = a[index[i]!]!;
    const current = index[i]!;
    while (j >= l && a[index[j]!]! > value) {
      index[j + 1] = index[j]!;
      j--;
    }
    index[j + 1] = current;
  }
}

/**
 * One partition of `index[left..right]`.
 *
 * @returns `[firstEnd, secondStart]`; `firstEnd` is `INF` when the stretch turned out to be sorted already
 * (or was sorted backwards, and has been reversed).
 */
function partition(a: ArrayLike<number>, index: Int32Array, left: number, right: number): [number, number] {
  let increasing = true, decreasing = true;
  const pivot = (right - left) & 1 ? left + (cheapRandom() % (right - left)) : medianOf3(a, index, left, (left + right) >> 1, right);
  const value = a[index[pivot]!]!;
  let low = left, high = right;
  while (a[index[low]!]! < value) {
    low++;
    decreasing = false;
    if (a[index[low]!]! < a[index[low - 1]!]!) increasing = false;
  }
  while (a[index[high]!]! > value) {
    high--;
    decreasing = false;
    if (a[index[high]!]! > a[index[high + 1]!]!) increasing = false;
  }
  increasing &&= a[index[high]!]! >= a[index[low]!]!;
  decreasing &&= a[index[high]!]! <= a[index[low]!]!;
  if (increasing) {
    if ((right - left) & 1) {
      for (let i = low + 1; i <= high; i++) if (a[index[i]!]! < a[index[i - 1]!]!) { increasing = false; break; }
    } else {
      for (let i = high; i >= low + 1; i--) if (a[index[i]!]! < a[index[i - 1]!]!) { increasing = false; break; }
    }
    if (increasing) return [INF, 0];
  }
  if (decreasing) {
    if ((right - left) & 1) {
      for (let i = low + 1; i <= high; i++) if (a[index[i]!]! > a[index[i - 1]!]!) { decreasing = false; break; }
    } else {
      for (let i = high; i >= low + 1; i--) if (a[index[i]!]! > a[index[i - 1]!]!) { decreasing = false; break; }
    }
    if (decreasing) {
      const mid = (right - left + 1) >> 1;
      for (let i = 0; i < mid; i++) { const t = index[left + i]!; index[left + i] = index[right - i]!; index[right - i] = t; }
      return [INF, 0];
    }
  }
  while (low <= high) {
    while (a[index[low]!]! < value) low++;
    while (a[index[high]!]! > value) high--;
    if (low <= high) {
      const t = index[low]!; index[low] = index[high]!; index[high] = t;
      low++;
      high--;
    }
  }
  return [high, low];
}

/** Sort `index[l..r]`, recursing into the shorter side. */
function fastsort(a: ArrayLike<number>, index: Int32Array, l: number, r: number): void {
  while (l < r) {
    if (r - l <= 70) { insertionSort(a, index, l, r); return; }
    const [firstEnd, secondStart] = partition(a, index, l, r);
    if (firstEnd === INF) return;
    if (firstEnd - l < r - secondStart) {
      fastsort(a, index, l, firstEnd);
      l = secondStart;
    } else {
      fastsort(a, index, secondStart, r);
      r = firstEnd;
    }
  }
}

/**
 * The positions of `data`'s values in increasing order of value (`sort_index`).
 *
 * @param n - How many values.
 * @param data - The values; not changed.
 * @returns `index`, with `data[index[0]] <= data[index[1]] <= ...`.
 */
export function sortIndex(n: number, data: ArrayLike<number>): Int32Array {
  const index = new Int32Array(n);
  for (let i = 0; i < n; i++) index[i] = i;
  fastsort(data, index, 0, n - 1);
  return index;
}

/**
 * Weighted ranks of `data` (`getrank`): equal values share a rank, and a value's rank counts the weight
 * below it plus half its own group's weight plus a half.
 *
 * @param n - How many values.
 * @param data - The values.
 * @param weight - A weight for each value.
 * @returns The rank of each value.
 */
export function getrank(n: number, data: ArrayLike<number>, weight: ArrayLike<number>): Float64Array {
  const rank = new Float64Array(n);
  const index = sortIndex(n, data);
  let total = 0.0;
  let k = 0;
  let j = index[0]!;
  let current = data[j]!;
  let subtotal = weight[j]!;
  let i: number;
  let value: number;
  for (i = 1; i < n; i++) {
    j = index[i]!;
    value = data[j]!;
    if (value !== current) {
      current = value;
      value = total + (subtotal + 1.0) / 2.0;
      for (let l = k; l < i; l++) rank[index[l]!] = value;
      k = i;
      total += subtotal;
      subtotal = 0.0;
    }
    subtotal += weight[j]!;
  }
  value = total + (subtotal + 1.0) / 2.0;
  for (let l = k; l < i; l++) rank[index[l]!] = value;
  return rank;
}
