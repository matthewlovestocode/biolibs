# Phenotype Microarrays: a plate of growth curves, and the curve fitting behind them

[`@biolibs/phenotype`](../packages/phenotype) ports Biopython's `Bio.phenotype`: the records, the two
file formats and the growth-curve fitting that Phenotype Microarray experiments produce.

## What the experiment measures

A Phenotype Microarray plate holds 96 wells, and each well holds a different substrate — a sugar, an
amino acid, a salt, an antibiotic. The same cells go into every well, together with a dye that turns
colour as they respire. A plate reader then photographs the plate every fifteen minutes for a day or
two, and what comes out is one number per well per reading: how far the dye has turned.

So a plate is 96 growth curves measured at once, and the question asked of each is not "did it grow"
but *how*: how high it eventually rose, how fast it rose at its fastest, and how long it waited before
starting. Those three numbers — plateau, slope and lag — are what the curve fitting recovers, and they
are what one organism's plate can be compared with another's.

The plates come in families, `PM01` to `PM20` for bacteria and `PM-M1` upwards for mammalian cells, and
the identifier matters: it says which substrate sits in `A01`. The parsers normalize it, since a machine
writes `PM1` where the library wants `PM01`.

## The two records

**`WellRecord`** is one well: a map from time to signal, which this port keeps in the order the
readings arrived, as Python's dictionary does, because equality compares the keys in that order.

Reading a well is deliberately generous. `well.get(0.3)` interpolates linearly between the readings
either side, so a time the machine never sampled still answers; outside the sampled range it is `NaN`,
which is what NumPy's `interp` gives when told to report nothing there. A well can also be sliced by
time — `well.get({ start: 0, stop: 2, step: 0.25 })` — and then every point of the range is
interpolated, whether it was sampled or not.

Two wells can be added or subtracted. The result is a well whose times are the union of both, read by
interpolation, which is how a control is taken off a well that was read on a different schedule.

**`PlateRecord`** is the plate, and most of its surface is indexing:

| Index | Means |
|---|---|
| `plate.get("A01")` | one well by name |
| `plate.get(0)` | row `A`, as a plate of its own |
| `plate.get({ start: 0, stop: 2 })` | the first two rows |
| `plate.get(1, 2)` | the well at row `B`, column 3 |
| `plate.get(0, { start: 0, stop: 2 })` | the first two wells of row `A` |
| `plate.getRow("A")`, `plate.getColumn(1)` | the wells, in order |

A row or a column index out of range raises `IndexError` with upstream's wording, down to the plural in
`Columns 9 not found!`. Adding two plates adds them well by well, and `subtractControl` takes one well
off every other, which is how a plate is corrected for the dye's own drift.

## The two formats

**PM CSV** is what the machine writes: a `Data File` line, a `Plate Type` line, eight more lines of
metadata, a `Hour` header naming the wells, and then one line per reading. A file can hold several
plates one after another, and `Bio.phenotype` has two quirks there that this port keeps, because a
reader of real files will meet them:

- the `Data File` of a block is filed under the **previous** block, since the parser only learns the
  name when it reaches the next plate;
- every plate of a file is handed the **same** metadata object, so reading a two-plate file and then
  looking at the first plate shows the second plate's identifier. Reading each plate as it arrives sees
  the right one, which is what the parity tests do.

A `Plate Type` line before any `Data File` line raises, as it does upstream.

**PM JSON** is what the [opm](https://cran.r-project.org/package=opm) R library saves: one object per
plate, or a single object, holding a `csv_data` block of metadata and a `measurements` block whose
`Hour` list gives the times. The writer writes that format and only that format, and it **replaces**
`csv_data` with a block naming the plate alone, so a CSV read in and written out loses the strain and
the file name it came with.

One small thing decides whether a written file matches Biopython's byte for byte: Python tells an `int`
from a `float`, and `json.dumps` writes `11` where it writes `11.0`. A JSON file whose hours are whole
numbers comes back out that way, so this port records which times arrived as integers and writes them as
it found them.

## Fitting the curve

`well.fit()` tries three sigmoids in turn — Gompertz, then logistic, then Richards — and keeps the first
that converges:

| Model | Shape |
|---|---|
| logistic | symmetric about its inflection |
| Gompertz | rises steeply and levels off slowly |
| Richards | Gompertz with a shape parameter, so the asymmetry is fitted too |

Each is fitted by least squares, from starting guesses read off the data: the plateau from the highest
signal, the lag from where the tangent at the steepest point crosses the starting level. Upstream hands
that to SciPy's `curve_fit`, which hands it to MINPACK's `lmdif`, a trust-region Levenberg-Marquardt
written in Fortran in 1980. Both are ported here: `lmdif` with its pivoted QR factorization, its
parameter search and all eight of its stopping codes, and `curve_fit` around it, down to the covariance
it reads off the factorization and the `OptimizeWarning` it raises when there are no degrees of freedom
left to estimate one from.

Whichever model wins fills in `plateau`, `slope`, `lag`, `v` and `y0`, and `fit` also records the
highest and lowest signal, the average height, and the area under the curve by the trapezoidal rule.

## How closely the fits match

Everything else in this port is compared with Biopython to the last bit. The fitting is not, and the
reason is worth stating plainly: SciPy's MINPACK is compiled with fused multiply-add, so its dot
products round once where JavaScript's `a * b + c` rounds twice. Running this port's own algorithm in
Python, which rounds as JavaScript does, reproduces this port's answers rather than the Fortran's — two
units in the last place apart at the first trial step. The same is true of NumPy's interpolation.

What that leaves is a difference that drifts along a trajectory but does not change it. Over the
recorded cases the optimizer calls the model exactly as many times as the Fortran does, pivots on the
same columns, and stops for the same reason; the parameters it finds agree to about a part in a hundred
thousand, and the sum of squares there to a part in a thousand million. For a well that never grew, a
flat line has no sigmoid shape to find and the fitted plateau is wherever the trust region stopped, so
the two part company by a few percent — which is a fact about fitting a model to a curve that is not
there, not about the port.

## See also

- [`packages/phenotype/README.md`](../packages/phenotype/README.md) — the API and what is verified
- [Bio.phenotype](parity/Bio.phenotype.md), [phen_micro](parity/Bio.phenotype.phen_micro.md),
  [pm_fitting](parity/Bio.phenotype.pm_fitting.md) — the parity checklists
