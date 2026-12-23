/**
 * `Bio.phenotype.pm_fitting`: fitting a sigmoid to a growth curve, and the area under it.
 */
import { trapezoid } from "../numpy.js";
import { type CurveFitResult, curveFit } from "./curve-fit.js";
import { guessLag, guessPlateau } from "./guesses.js";
import type { Model } from "./curve-fit.js";

/**
 * Fit one model to a curve.
 *
 * The starting point is the guessed plateau, a slope of 4, the guessed lag, a shape of 0.1 and the
 * smallest signal — upstream's guesses, which the fits depend on.
 *
 * @param model - The model to fit. @param x - The times. @param y - The signals.
 * @returns The parameters and their covariance.
 * @throws {@link RuntimeError} if the optimizer fails, which is what `fit` catches to try the next model.
 */
export function fit(model: Model, x: readonly number[], y: readonly number[]): CurveFitResult {
  const p0 = [guessPlateau(x, y), 4, guessLag(x, y), 0.1, Math.min(...y)];
  return curveFit(model, x, y, p0);
}

/**
 * The area under a curve, by the trapezoidal rule.
 *
 * @param y - The signals. @param x - The times.
 * @returns The area.
 */
export function getArea(y: readonly number[], x: readonly number[]): number {
  return trapezoid(y, x);
}
