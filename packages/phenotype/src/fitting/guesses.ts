/**
 * The starting guesses `Bio.phenotype` computes before fitting, which is what makes the fits converge.
 *
 * Both work from the differences between neighbouring signals, and both answer `0` where the two axes
 * have different lengths, as upstream does.
 */
import { mean, std } from "../numpy.js";

/**
 * Guess where the lag phase ends.
 *
 * The lag point is the first time whose step up to the next signal is larger than the mean step plus one
 * standard deviation; where there is none, it is the last time.
 *
 * @param x - The times. @param y - The signals.
 * @returns The guess, or `0` if the two lists differ in length.
 */
export function guessLag(x: readonly number[], y: readonly number[]): number {
  if (x.length !== y.length) return 0;
  const diffs: number[] = [];
  for (let i = 0; i + 1 < x.length; i++) diffs.push(y[i + 1]! - y[i]!);
  const threshold = mean(diffs) + std(diffs);
  for (let i = 0; i + 1 < x.length; i++) if (y[i + 1]! - y[i]! > threshold) return x[i]!;
  return x[x.length - 1]!;
}

/**
 * Guess the plateau the curve settles at.
 *
 * The plateau is the first signal within one standard deviation of the differences of the last signal;
 * where there is none, it is the last signal itself.
 *
 * @param x - The times. @param y - The signals.
 * @returns The guess, or `0` if the two lists differ in length.
 */
export function guessPlateau(x: readonly number[], y: readonly number[]): number {
  if (x.length !== y.length) return 0;
  const diffs: number[] = [];
  for (let i = 0; i + 1 < y.length; i++) diffs.push(y[i + 1]! - y[i]!);
  const spread = std(diffs);
  const last = y[y.length - 1]!;
  for (const value of y) if (value > last - spread && value < last + spread) return value;
  return last;
}
