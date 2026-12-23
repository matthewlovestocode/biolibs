/**
 * @packageDocumentation
 * `@biolibs/phenotype`: Phenotype Microarray data, ported from Biopython's `Bio.phenotype`.
 *
 * A Phenotype Microarray plate is a tray of wells, each holding a different substrate, whose colour is
 * read every quarter of an hour: what comes out is one growth curve per well. {@link PlateRecord} holds a
 * plate and {@link WellRecord} one well's curve, {@link parse} reads the two file formats the machine and
 * the opm library write, {@link write} writes the JSON one back, and {@link fitWell} fits a sigmoid to a
 * curve to get the lag, the slope and the plateau out of it.
 *
 * - `plate-record.ts`, `plate-index.ts`, `plate-math.ts`: `PlateRecord`, its matrix-style indexing, and
 *   adding, subtracting and taking off a control well
 * - `well-record.ts`, `well-math.ts`, `well-str.ts`, `well-fit.ts`: `WellRecord`, its arithmetic, its two
 *   text forms, and the curve parameters `fit` fills in
 * - `empty-plate.ts`, `slice.ts`: the plate a well without one reports, and Python's slice
 * - `csv-iterator.ts`, `csv-reader.ts`: the machine's CSV format, and the CSV dialect it is read with
 * - `json-iterator.ts`, `json-writer.ts`: the opm JSON format, both ways
 * - `py-json.ts`, `py-json-loads.ts`: Python's own JSON, which reads and writes `NaN` and writes `14.0`
 *   rather than `14`
 * - `io.ts`: `parse`, `read` and `write`, with the format names
 * - `plate-id.ts`: the plate identifier, normalized as opm normalizes it
 * - `numpy.ts`: the NumPy operations the module performs, with NumPy's own summation order
 * - `fitting/`: the sigmoid models, the guesses they start from, SciPy's `curve_fit` and MINPACK's
 *   Levenberg-Marquardt least squares under it
 *
 * A file is given as its text and a writer takes anything with a `write(text)` method, such as
 * {@link StringHandle}.
 *
 * @example
 * ```ts
 * import { StringHandle, parse, write } from "@biolibs/phenotype";
 *
 * const [plate] = [...parse(csvText, "pm-csv")];
 * plate!.get("A01").getRaw().length;      // the readings of one well
 * plate!.subtractControl().get("A02");    // with the control well taken off
 *
 * const handle = new StringHandle();
 * write(plate!, handle, "pm-json");       // the plate as opm JSON
 * ```
 */
export { PlateRecord, type Qualifiers } from "./plate-record.js";
export { WellRecord, type SigmoidName, type TimeSignal } from "./well-record.js";
export { DEFAULT_MODELS, fitWell } from "./well-fit.js";
export { FORMAT_TO_ITERATOR, FORMAT_TO_WRITER, parse, read, write } from "./io.js";
export { csvIterator } from "./csv-iterator.js";
export { csvRows } from "./csv-reader.js";
export { CSV_DATA, HOUR, MEASUREMENTS, PLATE, jsonIterator } from "./json-iterator.js";
export { StringHandle, type WriteHandle, toOPM, writeJson } from "./json-writer.js";
export { PLATES_PREFIX, PLATES_PREFIX_MAMMALIAN, normalizePlateId } from "./plate-id.js";
export { type JsonValue, dumpNumber, pyJsonDumps } from "./py-json.js";
export { pyJsonLoads } from "./py-json-loads.js";
export { arange, interp, mean, std, trapezoid } from "./numpy.js";
export { type Slice, isSlice, sliceList } from "./slice.js";
export { combineWells } from "./well-math.js";
export { wellRepr, wellStr } from "./well-str.js";
export { combinePlates, subtractControlWell } from "./plate-math.js";
export { plateIndex } from "./plate-index.js";
export {
  EPSMCH, MODELS, curveFit, enorm, fdjac2, fit, getArea, gompertz, guessLag, guessPlateau, lmdif, lmpar,
  logistic, qrfac, qrsolv, richards, type CurveFitResult, type LmdifOptions, type LmdifResult,
  type Model, type ModelName, type QrfacResult,
} from "./fitting/index.js";
