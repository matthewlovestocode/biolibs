/**
 * The three sigmoid growth models `Bio.phenotype` fits, from Zwietering et al., 1990 (PMID 16348228).
 *
 * Each takes the same five parameters, so that the fitting code can try one after another: the plateau
 * `A`, the maximum slope `u`, the lag `d`, a shape parameter `v` that only Richards' model uses, and the
 * offset `y0`. The arithmetic is written in the order the Python writes it, since that is what decides
 * the last bits of each value and so the path the optimizer takes.
 */

/** Euler's number, as NumPy's `np.e`. */
const E = Math.E;

/**
 * The logistic model.
 *
 * @param x - The time. @param params - `[A, u, d, v, y0]`; `v` is ignored.
 * @returns The modelled signal.
 */
export function logistic(x: number, params: readonly number[]): number {
  const [A, u, d, , y0] = params as [number, number, number, number, number];
  return A / (1 + Math.exp(((4 * u) / A) * (d - x) + 2)) + y0;
}

/**
 * The Gompertz model.
 *
 * @param x - The time. @param params - `[A, u, d, v, y0]`; `v` is ignored.
 * @returns The modelled signal.
 */
export function gompertz(x: number, params: readonly number[]): number {
  const [A, u, d, , y0] = params as [number, number, number, number, number];
  return A * Math.exp(-Math.exp(((u * E) / A) * (d - x) + 1)) + y0;
}

/**
 * The Richards model, which is Stannard's.
 *
 * @param x - The time. @param params - `[A, u, d, v, y0]`.
 * @returns The modelled signal.
 */
export function richards(x: number, params: readonly number[]): number {
  const [A, u, d, v, y0] = params as [number, number, number, number, number];
  const inner = v + Math.exp(1 + v) * Math.exp((u / A) * (1 + v) * (1 + 1 / v) * (d - x));
  return A * (1 + inner) ** -(1 / v) + y0;
}

/** The models by the name `fit` takes. */
export const MODELS = { logistic, gompertz, richards } as const;

/** The name of one of them. */
export type ModelName = keyof typeof MODELS;
