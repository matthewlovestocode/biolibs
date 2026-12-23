/**
 * `WellRecord.fit`: the curve parameters of one well.
 *
 * Kept beside the record rather than in it, since the fitting brings the optimizer with it and the record
 * itself is useful without ever asking for a fit — which is also why upstream imports `pm_fitting` inside
 * the method rather than at the top of its module.
 */
import { RuntimeError, ValueError } from "@biolibs/core";
import { mean } from "./numpy.js";
import { MODELS, type ModelName } from "./fitting/sigmoids.js";
import { fit as fitModel, getArea } from "./fitting/fit.js";
import type { WellRecord } from "./well-record.js";

/** The models tried, in order, when the caller names none. */
export const DEFAULT_MODELS: readonly ModelName[] = ["gompertz", "logistic", "richards"];

/**
 * Fit a sigmoid to a well and fill in its curve parameters.
 *
 * The smallest and largest signal and the mean height are computed whichever way this goes. With no
 * models to try, the area and the model are cleared and nothing else is done; otherwise the first model
 * that the optimizer can fit wins, and its parameters are written onto the well.
 *
 * @param well - The well, which this changes in place.
 * @param functions - The models to try, in order; null or an empty list fits nothing.
 * @throws {@link ValueError} if a name is not one of the three, and {@link RuntimeError} if none of the
 * models could be fitted — both with upstream's wording.
 */
export function fitWell(well: WellRecord, functions: readonly ModelName[] | null = DEFAULT_MODELS): void {
  const pairs = well.getRaw();
  well.max = pairs.reduce((best, p) => (p[1] > best[1] ? p : best), pairs[0]!)[1];
  well.min = pairs.reduce((best, p) => (p[1] < best[1] ? p : best), pairs[0]!)[1];
  well.averageHeight = mean(well.getSignals());

  if (functions === null || functions.length === 0) {
    well.area = null;
    well.model = null;
    return;
  }
  for (const name of functions) {
    if (!(name in MODELS)) throw new ValueError(`Fitting function '${name}' not supported`);
  }

  const times = well.getTimes();
  const signals = well.getSignals();
  well.area = getArea(signals, times);
  well.model = null;
  for (const name of functions) {
    try {
      const { popt } = fitModel(MODELS[name], times, signals);
      [well.plateau, well.slope, well.lag, well.v, well.y0] = popt as [
        number, number, number, number, number,
      ];
      well.model = name;
      return;
    } catch (e) {
      // Only the optimizer's own failure moves on to the next model, as upstream's `except` does.
      if (e instanceof RuntimeError) continue;
      throw e;
    }
  }
  throw new RuntimeError("Could not fit any sigmoid function");
}
