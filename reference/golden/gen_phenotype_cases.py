"""Golden cases for Bio.phenotype -> packages/phenotype/test/golden/phenotype.json

Phenotype Microarray data: the plates and wells, the machine's CSV format and the opm library's JSON
format, the writer, and the sigmoid fitting. The plates here are written for the generator; none is a
copy of a real run.

Every case records the answer or the exception type *and* message, the warnings raised, and anything that
was printed. A record is encoded field by field and as the text `str()` and `repr()` write, since those
are what a reader of this module actually sees; a plate's metadata is encoded as the text `json.dumps`
writes, which keeps Python's own distinction between `11` and `11.0` and so pins the writer down exactly.
"""
import io
import json
import os
import warnings

from Bio import phenotype
from Bio.phenotype import phen_micro as pm
from Bio.phenotype import pm_fitting as pf

HERE = os.path.dirname(__file__)
OUT = os.path.join(HERE, "..", "..", "packages", "phenotype", "test", "golden", "phenotype.json")

# --- the files every case works from ---------------------------------------------------------------

TIMES = [0.0, 0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0]
WELLS = ["A01", "A02", "A03", "B01", "B02", "B03"]
# One row that grows, one that does not, which is what a plate looks like: a substrate the organism can
# use and one it cannot.
SIGNALS = {
    "A01": [10, 11, 13, 18, 29, 45, 62, 71, 74],
    "A02": [12, 14, 20, 35, 58, 80, 93, 98, 99],
    "A03": [11, 11, 12, 12, 13, 13, 14, 14, 15],
    "B01": [9, 10, 10, 11, 11, 12, 12, 13, 13],
    "B02": [13, 15, 19, 28, 44, 61, 72, 77, 79],
    "B03": [10, 10, 11, 11, 11, 12, 12, 12, 13],
}


def csv_block(datafile, plate_id, signals, strain="Bacteria"):
    """One plate's block of a PM CSV file, as the machine writes it."""
    lines = [
        f"Data File,{datafile}",
        f"Plate Type,{plate_id}",
        f"Strain Type,{strain}",
        "Sample Number,1",
        "Strain Name,E. coli K-12",
        "Strain Number,JW0001",
        "Other,run A",
        "File,pm.dat",
        "Position,1-A",
        'Setup Time,"Dec 1 2025 9:00"',
        "Hour," + ",".join(WELLS),
    ]
    for i, t in enumerate(TIMES):
        lines.append(",".join([f"{t}"] + [str(signals[w][i]) for w in WELLS]))
    return "\n".join(lines) + "\n"


CSV_ONE = csv_block("/plates/pm01.csv", "PM01", SIGNALS)
CSV_TWO = CSV_ONE + csv_block("/plates/pm09.csv", "PM09", SIGNALS, strain="Bacteria 2")
# A file the machine wrote badly: blank lines, a short line, a row whose time is not a number, a reading
# that is not a number, and a trailing summary line.
CSV_BAD = (
    "\n"
    "Data File,/plates/pm01.csv\n"
    "Plate Type,PM01\n"
    "\n"
    "short\n"
    "Hour," + ",".join(WELLS) + "\n"
    + ",".join(["0.0"] + [str(SIGNALS[w][0]) for w in WELLS]) + "\n"
    + ",".join(["not a time"] + [str(SIGNALS[w][1]) for w in WELLS]) + "\n"
    + ",".join(["0.25"] + ["-" if w == "A02" else str(SIGNALS[w][1]) for w in WELLS]) + "\n"
    + "Average,1,2,3,4,5,6\n"
)
# Plate identifiers the parsers have to put right, or warn about.
CSV_IDS = {
    "pm1": csv_block("/plates/a.csv", "PM1", SIGNALS),
    "mammalian": csv_block("/plates/b.csv", "PM-M1", SIGNALS),
    "negative": csv_block("/plates/c.csv", "PM-3", SIGNALS),
    "letters": csv_block("/plates/d.csv", "PMxx", SIGNALS),
    "foreign": csv_block("/plates/e.csv", "Plate 7", SIGNALS),
}
# A plate line before any data-file line, which upstream has no guard for.
CSV_NO_BLOCK = "Plate Type,PM01\nHour,A01\n0.0,10\n"
# A file with no plate at all.
CSV_EMPTY = "Data File,/plates/none.csv\nHour,A01\n0.0,10\n"


def opm(plate_id, signals, extra=None):
    """One plate as the opm library saves it."""
    measurements = {"Hour": list(TIMES)}
    for w in WELLS:
        measurements[w] = [float(v) for v in signals[w]]
    out = {"csv_data": {"Plate Type": plate_id, "Strain Name": "E. coli K-12", "Sample Number": 1},
           "measurements": measurements}
    if extra:
        out.update(extra)
    return out


JSON_ONE = json.dumps(opm("PM01", SIGNALS))
JSON_TWO = json.dumps([opm("PM01", SIGNALS), opm("PM09", SIGNALS)])
JSON_LIST_ONE = json.dumps([opm("PM01", SIGNALS)])
JSON_EXTRA = json.dumps(opm("PM01", SIGNALS, {"metadata": {"run": 3}, "aggregated": False}))
JSON_INT_HOURS = json.dumps({"csv_data": {"Plate Type": "PM01"},
                             "measurements": {"Hour": [0, 1, 2], "A01": [1.0, 2.0, 3.0]}})
JSON_BAD = {
    "not json": "{nope",
    "a number": "42",
    "a list of numbers": "[1, 2]",
    "no csv_data": json.dumps({"measurements": {"Hour": [0.0], "A01": [1.0]}}),
    "no plate type": json.dumps({"csv_data": {"Strain Name": "x"},
                                 "measurements": {"Hour": [0.0], "A01": [1.0]}}),
    "no measurements": json.dumps({"csv_data": {"Plate Type": "PM01"}}),
    "no hour": json.dumps({"csv_data": {"Plate Type": "PM01"}, "measurements": {"A01": [1.0]}}),
    "short column": json.dumps({"csv_data": {"Plate Type": "PM01"},
                                "measurements": {"Hour": [0.0, 1.0], "A01": [1.0]}}),
    "numeric plate type": json.dumps({"csv_data": {"Plate Type": 1},
                                      "measurements": {"Hour": [0.0], "A01": [1.0]}}),
    "foreign plate id": json.dumps({"csv_data": {"Plate Type": "Plate 7"},
                                    "measurements": {"Hour": [0.0], "A01": [1.0]}}),
}

FILES = {"csv": CSV_ONE, "csv2": CSV_TWO, "csvBad": CSV_BAD, "csvNoBlock": CSV_NO_BLOCK,
         "csvEmpty": CSV_EMPTY, "json": JSON_ONE, "json2": JSON_TWO, "jsonList": JSON_LIST_ONE,
         "jsonExtra": JSON_EXTRA, "jsonIntHours": JSON_INT_HOURS,
         **{f"csvId:{k}": v for k, v in CSV_IDS.items()},
         **{f"jsonBad:{k}": v for k, v in JSON_BAD.items()}}

# --- encoders ----------------------------------------------------------------------------------------


def enc(v):
    """A float as JSON can hold it: a NaN or an infinity becomes its Python name as a string."""
    v = float(v)
    if v != v:
        return "nan"
    if v in (float("inf"), float("-inf")):
        return "inf" if v > 0 else "-inf"
    return v


def tname(e):
    """The exception name a port raises; @biolibs/core has an AttributeError of its own."""
    return type(e).__name__


def emsg(e):
    """The message to compare. A KeyError's is the key itself, as Python's `args` has it."""
    if isinstance(e, KeyError) and e.args:
        return str(e.args[0])
    return str(e)


def enc_well(w):
    """One well: its signals, its two text forms, and whatever `fit` has filled in."""
    out = {"id": w.id, "times": [enc(t) for t in w.get_times()],
           "signals": [enc(s) for s in w.get_signals()],
           "raw": [[enc(t), enc(s)] for t, s in w.get_raw()], "len": len(w),
           "keys": [enc(t) for t in w._signals], "repr": repr(w)}
    try:
        out["str"] = str(w)
    except Exception as e:  # noqa: BLE001 - an empty well has no minimum
        out["str"] = {"error": tname(e), "message": emsg(e)}
    for name in ("max", "min", "average_height", "area", "plateau", "slope", "lag", "v", "y0"):
        value = getattr(w, name)
        out[name] = None if value is None else enc(value)
    out["model"] = w.model
    return out


def enc_plate(p):
    """One plate: its id, its metadata as JSON, its wells and its two text forms."""
    return {"id": p.id, "qualifiers": json.dumps(p.qualifiers), "wells": [enc_well(w) for w in p],
            "order": list(p._wells), "len": len(p), "repr": repr(p), "str": str(p)}


CASES = []


def guard(fn):
    """Run a case, recording the value or the exception, the warnings and anything printed."""
    out = {}
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        try:
            out["value"] = fn()
        except Exception as e:  # noqa: BLE001 - the type and message are the point
            out["error"] = tname(e)
            out["message"] = emsg(e)
    # NumPy reports an overflow or an invalid operation as a warning; JavaScript's arithmetic reports
    # nothing at all and simply hands back an infinity or a NaN, so those are left out. SciPy's own
    # OptimizeWarning is not a floating-point report and is kept.
    kept = [w for w in caught if w.category not in (ResourceWarning, RuntimeWarning)]
    out["warnings"] = [[w.category.__name__, str(w.message)] for w in kept]
    return out


def case(kind, name, fn, **extra):
    """Record one case under a group."""
    CASES.append({"kind": kind, "name": name, **extra, **guard(fn)})


# --- the plates the record cases work on -------------------------------------------------------------


def built_plate():
    """The plate of the CSV fixture, read fresh so that no case can disturb another."""
    return phenotype.read(io.StringIO(CSV_ONE), "pm-csv")


def well(times=None, signals=None, wellid="A01"):
    """A standalone well, with no plate behind it."""
    times = TIMES if times is None else times
    signals = SIGNALS["A01"] if signals is None else signals
    return pm.WellRecord(wellid, signals={t: float(s) for t, s in zip(times, signals)})


# --- numpy and the guesses ---------------------------------------------------------------------------

import numpy as np  # noqa: E402 - after the fixtures, since only these cases need it

XP = [0.0, 1.0, 2.5, 4.0]
FP = [10.0, 20.0, 15.0, 40.0]
for t in (-1.0, 0.0, 0.5, 1.0, 1.75, 2.5, 3.9, 4.0, 4.1, 100.0):
    case("numpy", f"interp at {t}", lambda t=t: enc(np.interp(t, XP, FP, left=np.nan, right=np.nan)),
         op="interp", args=[enc(t), [enc(v) for v in XP], [enc(v) for v in FP]])
for start, stop, step in ((0.0, 2.0, 0.25), (1.0, 5.0, 0.5), (0.0, 1.0, 0.3), (1.0, 1.0, 0.5),
                          (2.0, 1.0, 0.5), (0.0, 2.0, 1.0), (0.0, 0.7, 0.1)):
    case("numpy", f"arange {start} to {stop} by {step}",
         lambda s=start, e=stop, d=step: [enc(v) for v in np.arange(s, e, d)],
         op="arange", args=[enc(start), enc(stop), enc(step)])
for values in ([1.0], [1.0, 2.0, 3.0], [0.1] * 9, [float(v) for v in SIGNALS["A01"]],
               [float(i) * 0.5 for i in range(200)], [1e8, 1.0, -1e8, 2.0]):
    case("numpy", f"mean of {len(values)}", lambda v=values: enc(np.array(v).mean()),
         op="mean", args=[[enc(x) for x in values]])
    case("numpy", f"std of {len(values)}", lambda v=values: enc(np.array(v).std()),
         op="std", args=[[enc(x) for x in values]])
case("numpy", "trapezoid over the signals",
     lambda: enc(pf.get_area([float(v) for v in SIGNALS["A01"]], TIMES)),
     op="trapezoid", args=[[enc(v) for v in SIGNALS["A01"]], [enc(t) for t in TIMES]])
case("numpy", "trapezoid over two points", lambda: enc(pf.get_area([1.0, 3.0], [0.0, 2.0])),
     op="trapezoid", args=[[1.0, 3.0], [0.0, 2.0]])
case("numpy", "trapezoid over one point", lambda: enc(pf.get_area([1.0], [0.0])),
     op="trapezoid", args=[[1.0], [0.0]])

GUESS_CURVES = {
    "growth": ([float(v) for v in SIGNALS["A01"]], TIMES),
    "flat": ([float(v) for v in SIGNALS["A03"]], TIMES),
    "late": ([1.0, 1.0, 1.0, 1.0, 1.0, 2.0, 9.0, 9.5, 9.6], TIMES),
    "mismatched": ([1.0, 2.0], TIMES),
}
for label, (ys, xs) in GUESS_CURVES.items():
    case("guesses", f"lag of the {label} curve", lambda x=xs, y=ys: enc(pf.guess_lag(x, y)),
         op="lag", args=[[enc(v) for v in xs], [enc(v) for v in ys]])
    case("guesses", f"plateau of the {label} curve", lambda x=xs, y=ys: enc(pf.guess_plateau(x, y)),
         op="plateau", args=[[enc(v) for v in xs], [enc(v) for v in ys]])

# --- the sigmoid models ------------------------------------------------------------------------------

PARAMS = [(74.0, 4.0, 1.0, 0.1, 10.0), (99.0, 50.0, 0.5, 2.0, 12.0), (1.0, 0.5, 0.0, 0.5, 0.0)]
for i, p in enumerate(PARAMS):
    for name in ("logistic", "gompertz", "richards"):
        case("model", f"{name} with parameters {i}",
             lambda n=name, p=p: [enc(getattr(pf, n)(x, *p)) for x in TIMES],
             op=name, args=[[enc(v) for v in p]])

def _fit_bad():
    """A well asked for a model Bio.phenotype has not got."""
    w = well()
    w.fit(("sinusoid",))
    return w


def _fit_line():
    """A perfectly straight line: the optimizer has nothing to find."""
    w = pm.WellRecord("A01", signals={t: 1.0 for t in TIMES})
    w.fit(("gompertz",))
    return w


# --- fitting -----------------------------------------------------------------------------------------

for label, wid in (("a growing well", "A01"), ("a flat well", "A03"), ("another growing well", "B02")):
    for functions in (None, (), ("gompertz",), ("logistic",), ("richards",),
                      ("gompertz", "logistic", "richards")):
        def run(wid=wid, functions=functions):
            w = well(signals=SIGNALS[wid], wellid=wid)
            if functions is None:
                w.fit()
            else:
                w.fit(functions)
            return enc_well(w)
        case("fit", f"{label} with {functions}", run, op="fit", well=wid,
             functions=None if functions is None else list(functions))
case("fit", "a model that does not exist",
     lambda: enc_well(_fit_bad()), op="fit-bad", well="A01", functions=["sinusoid"])
case("fit", "a flat line, which no sigmoid fits",
     lambda: enc_well(_fit_line()), op="fit-line", well="line", functions=["gompertz"])



def _set_signal(time, signal):
    """A well given one more reading, as the parsers give them: both values as text."""
    w = well()
    w[time] = signal
    return w


def _set_well(key, wellid=None):
    """A plate given one more well, perhaps under a key that is not the well's own id."""
    p = built_plate()
    p[key] = well(wellid=wellid or key)
    return p


def _delete_well(key):
    """A plate with one well taken out."""
    p = built_plate()
    del p[key]
    return p


# --- wells -------------------------------------------------------------------------------------------

case("well", "built from signals", lambda: enc_well(well()), op="new")
case("well", "built empty", lambda: enc_well(pm.WellRecord("A01")), op="new-empty")
case("well", "built with a plate", lambda: enc_well(pm.WellRecord("A01", pm.PlateRecord("PM01"))),
     op="new-with-plate")
case("well", "with seven points", lambda: enc_well(well(TIMES[:7], SIGNALS["A01"][:7])), op="new-seven")
case("well", "with eight points", lambda: enc_well(well(TIMES[:8], SIGNALS["A01"][:8])), op="new-eight")
for t in (0.0, 0.3, 1.0, 2.0, 2.5, -1.0):
    case("well", f"the signal at {t}", lambda t=t: enc(well()[t]), op="get", args=[enc(t)])
for start, stop, step in ((None, None, None), (0.0, 1.0, 0.25), (0.5, 2.0, 0.5), (None, 1.0, 0.1),
                          (0.0, None, 0.5), (1.0, 1.0, 0.5), (0.0, 3.0, 0.5)):
    case("well", f"the signals from {start} to {stop} by {step}",
         lambda a=start, b=stop, c=step: [enc(v) for v in well()[a:b:c]],
         op="get-slice", args=[None if start is None else enc(start),
                               None if stop is None else enc(stop),
                               None if step is None else enc(step)])
case("well", "set a signal", lambda: enc_well(_set_signal("3.0", "80")), op="set", args=["3.0", "80"])
case("well", "set a signal at a time that is not a number",
     lambda: enc_well(_set_signal("soon", "80")), op="set", args=["soon", "80"])
case("well", "set a signal that is not a number",
     lambda: enc_well(_set_signal("3.0", "high")), op="set", args=["3.0", "high"])
case("well", "equal to itself", lambda: well() == well(), op="eq", args=["same"])
case("well", "equal to another well", lambda: well() == well(signals=SIGNALS["A02"]),
     op="eq", args=["other"])
case("well", "equal to a shorter well", lambda: well() == well(TIMES[:3], SIGNALS["A01"][:3]),
     op="eq", args=["shorter"])
case("well", "equal to something that is not a well", lambda: well() == "A01", op="eq", args=["string"])
case("well", "added to another", lambda: enc_well(well() + well(signals=SIGNALS["A02"])),
     op="add", args=["A02"])
case("well", "added to a shorter one", lambda: enc_well(well() + well(TIMES[:3], SIGNALS["A02"][:3])),
     op="add", args=["short"])
case("well", "added to a string", lambda: enc_well(well() + "A01"), op="add", args=["string"])
case("well", "subtracting another", lambda: enc_well(well() - well(signals=SIGNALS["A02"])),
     op="sub", args=["A02"])
case("well", "subtracting a shorter one",
     lambda: enc_well(well() - well(TIMES[:3], SIGNALS["A02"][:3])), op="sub", args=["short"])
case("well", "subtracting a string", lambda: enc_well(well() - "A01"), op="sub", args=["string"])

# --- plates ------------------------------------------------------------------------------------------

case("plate", "built empty", lambda: enc_plate(pm.PlateRecord("PM01")), op="new")
case("plate", "built with no id", lambda: enc_plate(pm.PlateRecord(None)), op="new-none")
case("plate", "built with wells",
     lambda: enc_plate(pm.PlateRecord("PM01", [well(wellid=w, signals=SIGNALS[w]) for w in WELLS])),
     op="new-wells")
case("plate", "built with three wells",
     lambda: enc_plate(pm.PlateRecord("PM01", [well(wellid=w, signals=SIGNALS[w]) for w in WELLS[:3]])),
     op="new-three")
case("plate", "built with something that is not a well",
     lambda: enc_plate(pm.PlateRecord("PM01", ["A01"])), op="new-bad")
case("plate", "built with something that cannot be iterated",
     lambda: enc_plate(pm.PlateRecord("PM01", 7)), op="new-not-iterable")
case("plate", "from the CSV file", lambda: enc_plate(built_plate()), op="from-csv")
for wid in ("A01", "B03", "Z99"):
    case("plate", f"the well {wid}", lambda w=wid: enc_well(built_plate()[w]), op="get-well", args=[wid])
    case("plate", f"whether {wid} is on the plate", lambda w=wid: w in built_plate(),
         op="contains", args=[wid])
for row in (0, 1, -1, 2, -3):
    case("plate", f"row {row}", lambda r=row: enc_plate(built_plate()[r]), op="get-row-index", args=[row])
for sl in ((None, None, None), (0, 1, None), (1, None, None), (None, None, 2), (None, None, -1),
           (5, 9, None)):
    case("plate", f"the rows {sl}", lambda s=sl: enc_plate(built_plate()[slice(*s)]),
         op="get-row-slice", args=list(sl))
for r, c in ((0, 0), (1, 2), (-1, -1), (0, 9), (9, 0)):
    case("plate", f"the well at row {r}, column {c}",
         lambda r=r, c=c: enc_well(built_plate()[r, c]), op="get-cell", args=[r, c])
for r, c in ((0, (None, None, None)), (1, (0, 2, None)), (-1, (None, 1, None)), (9, (0, 1, None))):
    case("plate", f"row {r}, columns {c}",
         lambda r=r, c=c: enc_plate(built_plate()[r, slice(*c)]), op="get-row-cols",
         args=[r, list(c)])
for r, c in (((None, None, None), 0), ((0, 1, None), 1), ((None, None, None), -1),
             ((None, None, None), 9)):
    case("plate", f"rows {r}, column {c}",
         lambda r=r, c=c: enc_plate(built_plate()[slice(*r), c]), op="get-rows-col",
         args=[list(r), c])
case("plate", "every row and column",
     lambda: enc_plate(built_plate()[:, :]), op="get-rows-cols",
     args=[[None, None, None], [None, None, None]])
case("plate", "part of both",
     lambda: enc_plate(built_plate()[0:2, 1:3]), op="get-rows-cols", args=[[0, 2, None], [1, 3, None]])
for row in ("A", "B", "Z", 1, "AB"):
    case("plate", f"the wells of row {row}",
         lambda r=row: [enc_well(w) for w in built_plate().get_row(r)], op="row", args=[row])
for column in (1, 3, "2", 12, "x"):
    case("plate", f"the wells of column {column}",
         lambda c=column: [enc_well(w) for w in built_plate().get_column(c)], op="column", args=[column])
case("plate", "added to itself", lambda: enc_plate(built_plate() + built_plate()), op="add", args=["same"])
case("plate", "added to a smaller plate",
     lambda: enc_plate(built_plate() + built_plate()[0]), op="add", args=["row"])
case("plate", "added to a string", lambda: enc_plate(built_plate() + "x"), op="add", args=["string"])
case("plate", "subtracting itself", lambda: enc_plate(built_plate() - built_plate()),
     op="sub", args=["same"])
case("plate", "subtracting a string", lambda: enc_plate(built_plate() - "x"), op="sub", args=["string"])
case("plate", "with its control well taken off",
     lambda: enc_plate(built_plate().subtract_control()), op="subtract-control", args=[None, None])
case("plate", "with another control well taken off",
     lambda: enc_plate(built_plate().subtract_control("B01")), op="subtract-control", args=["B01", None])
case("plate", "with the control taken off two wells",
     lambda: enc_plate(built_plate().subtract_control("A01", ["A02", "A03"])),
     op="subtract-control", args=["A01", ["A02", "A03"]])
case("plate", "with a control that is not there",
     lambda: enc_plate(built_plate().subtract_control("Z99")), op="subtract-control", args=["Z99", None])
case("plate", "with a well that is not there",
     lambda: enc_plate(built_plate().subtract_control("A01", ["Z99"])),
     op="subtract-control", args=["A01", ["Z99"]])
case("plate", "equal to another read of the same file",
     lambda: built_plate() == built_plate(), op="eq", args=["same"])
case("plate", "equal to one row", lambda: built_plate() == built_plate()[0], op="eq", args=["row"])
case("plate", "equal to a string", lambda: built_plate() == "x", op="eq", args=["string"])
case("plate", "with a well put in", lambda: enc_plate(_set_well("C01")), op="set", args=["C01"])
case("plate", "with a well put in under the wrong key", lambda: enc_plate(_set_well("C02", "C01")),
     op="set", args=["C02", "C01"])
case("plate", "with a well taken out", lambda: enc_plate(_delete_well("A01")), op="delete", args=["A01"])
case("plate", "with a well that is not there taken out",
     lambda: enc_plate(_delete_well("Z99")), op="delete", args=["Z99"])


# --- parsing ------------------------------------------------------------------------------------------

for name, fmt in (("csv", "pm-csv"), ("csv2", "pm-csv"), ("csvBad", "pm-csv"), ("csvEmpty", "pm-csv"),
                  ("csvNoBlock", "pm-csv"), ("json", "pm-json"), ("json2", "pm-json"),
                  ("jsonList", "pm-json"), ("jsonExtra", "pm-json"), ("jsonIntHours", "pm-json")):
    case("parse", f"{name} as {fmt}",
         lambda n=name, f=fmt: [enc_plate(p) for p in phenotype.parse(io.StringIO(FILES[n]), f)],
         op="parse", file=name, format=fmt)
for key in CSV_IDS:
    case("parse", f"the plate id of {key}",
         lambda k=key: [enc_plate(p) for p in phenotype.parse(io.StringIO(FILES[f"csvId:{k}"]), "pm-csv")],
         op="parse", file=f"csvId:{key}", format="pm-csv")
for key in JSON_BAD:
    case("parse", f"JSON that has {key}",
         lambda k=key: [enc_plate(p) for p in phenotype.parse(io.StringIO(FILES[f"jsonBad:{k}"]), "pm-json")],
         op="parse", file=f"jsonBad:{key}", format="pm-json")
for fmt in ("pm-csv2", "PM-CSV", "", "fasta"):
    case("parse", f"a file in the {fmt!r} format",
         lambda f=fmt: [enc_plate(p) for p in phenotype.parse(io.StringIO(CSV_ONE), f)], op="parse",
         file="csv", format=fmt)
case("parse", "a format that is not a string",
     lambda: [enc_plate(p) for p in phenotype.parse(io.StringIO(CSV_ONE), 7)], op="parse-bad-format", file="csv")

for name, fmt in (("csv", "pm-csv"), ("csv2", "pm-csv"), ("csvEmpty", "pm-csv"), ("json", "pm-json"),
                  ("json2", "pm-json"), ("jsonList", "pm-json")):
    case("read", f"{name} as {fmt}", lambda n=name, f=fmt: enc_plate(phenotype.read(io.StringIO(FILES[n]), f)),
         op="read", file=name, format=fmt)

# --- writing ------------------------------------------------------------------------------------------


class Sink:
    """A handle that keeps what was written, which is what the writer wants."""

    def __init__(self):
        self.text = ""

    def write(self, text):
        """Keep one piece of the output. @param text: the piece."""
        self.text += text
        return len(text)


def written(plates, fmt):
    """Write these plates and hand back the text and the count the writer returned."""
    sink = Sink()
    count = phenotype.write(plates, sink, fmt)
    return {"text": sink.text, "count": count}


def _fitted_plate():
    """The CSV plate with every well fitted, which puts the parameters into the output."""
    p = built_plate()
    for w in p:
        try:
            w.fit()
        except RuntimeError:
            pass  # a flat well: no sigmoid fits it, and the writer has to cope with that
    return p


for name, fmt in (("csv", "pm-json"), ("csv2", "pm-json"), ("json", "pm-json"), ("json2", "pm-json")):
    case("write", f"{name} written back as {fmt}",
         lambda n=name, f=fmt: written(list(phenotype.parse(io.StringIO(FILES[n]), f if n.startswith("json")
                                                            else "pm-csv")), f),
         op="write", file=name, format=fmt)
case("write", "one plate on its own",
     lambda: written(phenotype.read(io.StringIO(CSV_ONE), "pm-csv"), "pm-json"), op="write-one", file="csv",
     format="pm-json")
case("write", "nothing at all", lambda: written([], "pm-json"), op="write-empty", format="pm-json")
case("write", "in a format that cannot be written",
     lambda: written(list(phenotype.parse(io.StringIO(CSV_ONE), "pm-csv")), "pm-csv"), op="write", file="csv",
     format="pm-csv")
case("write", "in a format that does not exist",
     lambda: written(list(phenotype.parse(io.StringIO(CSV_ONE), "pm-csv")), "pm-xml"), op="write", file="csv",
     format="pm-xml")
case("write", "a well, which is not a plate",
     lambda: written(phenotype.read(io.StringIO(CSV_ONE), "pm-csv")["A01"], "pm-json"), op="write-well",
     file="csv", format="pm-json")
case("write", "a plate whose wells were fitted",
     lambda: written([_fitted_plate()], "pm-json"), op="write-fitted", file="csv", format="pm-json")


# --- the file ------------------------------------------------------------------------------------------

with open(OUT, "w") as handle:
    json.dump([{"kind": "files", "name": "the fixtures", "value": FILES, "warnings": []}] + CASES,
              handle, indent=1, sort_keys=False, allow_nan=False)
    handle.write("\n")
print(f"{len(CASES)} phenotype cases;",
      f"{sum(1 for c in CASES if 'error' in c)} raised,",
      f"{sum(1 for c in CASES if c['warnings'])} warned")
