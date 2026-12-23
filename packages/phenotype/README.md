# @biolibs/phenotype

Phenotype Microarray data — plates of wells, each a growth curve — read, combined and fitted the way
Biopython's `Bio.phenotype` does it.

A Phenotype Microarray run puts one substrate in each well of a 96-well plate, watches the colour change
over a day or two, and writes a table of readings. `Bio.phenotype` reads the machine's CSV and the opm
library's JSON, holds a plate as a record that can be indexed by well, by row and by column, subtracts a
control well from the rest, and fits a sigmoid growth curve to each well to say how high it rose, how
fast, and after how long a lag.

- **`PlateRecord`** — the plate: indexed as `plate["A01"]`, `plate[0]`, `plate[1, 2]` or
  `plate[0:2, 1:3]`, iterated in well order, added to and subtracted from another plate well by well
- **`WellRecord`** — one well: the signals by time, read at a time that was never sampled by linear
  interpolation, sliced by time with a step, and compared, added and subtracted
- **`parse`, `read`, `write`** — the PM CSV format and the opm JSON format in, the JSON format out
- **`fit`** — the logistic, Gompertz and Richards curves, fitted by a port of MINPACK's
  Levenberg-Marquardt and SciPy's `curve_fit` around it, which fills in the plateau, the slope, the lag,
  the area under the curve and the model that won
- **One dependency**, `@biolibs/core`; nothing from Node, the browser, NumPy or SciPy

## What is verified

A generator drives real Biopython over a run written for the generator — two plates, six wells, nine time
points, one substrate the organism uses and one it does not — and records what came back: every record
field by field *and* as both text forms, every way of indexing a plate and the error each bad index
raises, the arithmetic, the control-well subtraction, both formats read including a damaged CSV and a
dozen malformed JSON files, the text the writer produced, and the parameters each fit found.

| Upstream module | Items at parity | Checklist |
|---|---|---|
| `Bio.phenotype` | **3 / 3** | [Bio.phenotype.md](../../docs/parity/Bio.phenotype.md) |
| `Bio.phenotype.phen_micro` | **33 / 33** | [Bio.phenotype.phen_micro.md](../../docs/parity/Bio.phenotype.phen_micro.md) |
| `Bio.phenotype.pm_fitting` | **7 / 7** | [Bio.phenotype.pm_fitting.md](../../docs/parity/Bio.phenotype.pm_fitting.md) |

Against Biopython 1.88 and SciPy 1.18, with 212 recorded cases, 46 of them an exception, plus 22 cases
that drive `curve_fit` itself and record every point its optimizer asked about.

## Install

```sh
npm install @biolibs/phenotype
```

## Use

```ts
import { read, write, StringHandle } from "@biolibs/phenotype";

const plate = read(csvText, "pm-csv");
plate.id;                            // "PM01"
plate.size;                          // 6

const well = plate.get("A01");
well.getTimes();                     // [0, 0.25, 0.5, ...]
well.get(0.3);                       // 11.4 — interpolated between two readings
well.fit();                          // fills in the parameters below
well.model;                          // "gompertz"
Math.round(well.plateau!);           // 71

const corrected = plate.subtractControl("A01");
const handle = new StringHandle();
write(corrected, handle, "pm-json");
handle.value.startsWith("[{");       // true
```

## What is not ported

- **Reading from a file.** `parse`, `read` and `write` take the text and a handle with a `write` method,
  as every reader and writer in this repository does.
- **NumPy and SciPy.** The pieces `Bio.phenotype` uses are ported instead: `interp`, `arange`, `mean`,
  `std` and `trapezoid`, with NumPy's own pairwise summation, and `curve_fit` over a port of MINPACK's
  `lmdif`.

## See also

- [`docs/phenotype.md`](../../docs/phenotype.md) — the formats, the records, the fitting and how closely
  the fits match
- [`@biolibs/core`](../core) — the Python exception types and warnings these parsers raise
