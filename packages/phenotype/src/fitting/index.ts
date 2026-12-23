/**
 * @packageDocumentation
 * The growth-curve fitting of `Bio.phenotype.pm_fitting`, and the optimizer it stands on.
 *
 * - `sigmoids.ts` — the logistic, Gompertz and Richards models
 * - `guesses.ts` — the starting lag and plateau the fits need to converge
 * - `fit.ts` — `fit` and `get_area`
 * - `curve-fit.ts` — SciPy's `curve_fit`: the residuals, the covariance and the failure messages
 * - `minpack/` — MINPACK's Levenberg-Marquardt least squares, which `curve_fit` calls
 */
export { curveFit, type CurveFitResult, type Model } from "./curve-fit.js";
export { fit, getArea } from "./fit.js";
export { guessLag, guessPlateau } from "./guesses.js";
export { MODELS, gompertz, logistic, richards, type ModelName } from "./sigmoids.js";
export { lmdif, type LmdifOptions, type LmdifResult } from "./minpack/lmdif.js";
export { EPSMCH, enorm } from "./minpack/dpmpar.js";
export { fdjac2 } from "./minpack/fdjac2.js";
export { lmpar } from "./minpack/lmpar.js";
export { qrfac, type QrfacResult } from "./minpack/qrfac.js";
export { qrsolv } from "./minpack/qrsolv.js";
