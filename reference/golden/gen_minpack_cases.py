"""Golden cases for scipy.optimize.curve_fit and the MINPACK Levenberg-Marquardt under it
-> packages/phenotype/test/golden/minpack.json

Bio.phenotype fits its growth curves with `curve_fit`, so which parameters come out depends on exactly
which points the optimizer visits. Every model here is a polynomial or a ratio of two, computed with plain
arithmetic in the same order the TypeScript uses, so the two sides see bit-identical residuals and any
divergence in the recorded trace of evaluation points is the optimizer's own. The sigmoids themselves call
`exp`, whose last bit is the C library's business and not MINPACK's, and they are measured separately in
gen_phenotype_cases.py.
"""
import json
import os
import warnings

import numpy as np
from scipy.optimize import curve_fit

HERE = os.path.dirname(__file__)
OUT = os.path.join(HERE, "..", "..", "packages", "phenotype", "test", "golden", "minpack.json")


def line(x, a, b):
    """A straight line."""
    return a * x + b


def quad(x, a, b, c):
    """A parabola, written as repeated multiplication so the rounding is unambiguous."""
    return a * x * x + b * x + c


def cubic(x, a, b, c, d):
    """A cubic."""
    return a * x * x * x + b * x * x + c * x + d


def ratio(x, a, b, c):
    """A rational function, which bends the way a growth curve does without calling `exp`."""
    return (a * x + b) / (c * x + 1.0)


def quintic(x, a, b, c, d, e):
    """Five parameters, as many as the sigmoids have."""
    return a * x * x * x * x + b * x * x * x + c * x * x + d * x + e


MODELS = {"line": line, "quad": quad, "cubic": cubic, "ratio": ratio, "quintic": quintic}

# Deterministic wobble added to the exact model values, so each fit has something to do.
NOISE = [0.17, -0.31, 0.08, 0.44, -0.12, 0.29, -0.37, 0.05, 0.21, -0.19, 0.33, -0.07]


def enc(v):
    """A float as JSON can hold it: a NaN or an infinity becomes its Python repr as a string."""
    v = float(v)
    if v != v:
        return "nan"
    if v in (float("inf"), float("-inf")):
        return "inf" if v > 0 else "-inf"
    return v


CASES = []


def case(model, xs, truth, p0, **options):
    """Fit one model and record the whole run: every point the optimizer evaluated, and what it found."""
    f = MODELS[model]
    ydata = [float(f(x, *truth)) + NOISE[i % len(NOISE)] for i, x in enumerate(xs)]
    trace = []

    def wrapped(x, *params, f=f, trace=trace):
        trace.append([enc(p) for p in params])
        return f(x, *params)

    record = {"model": model, "x": [enc(v) for v in xs], "y": [enc(v) for v in ydata],
              "p0": [enc(v) for v in p0], "options": options}
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        try:
            popt, pcov, info, msg, ier = curve_fit(
                wrapped, np.array(xs), np.array(ydata), p0=np.array(p0), full_output=True, **options)
            record["popt"] = [enc(v) for v in popt]
            record["pcov"] = [[enc(v) for v in row] for row in pcov]
            record["fvec"] = [enc(v) for v in info["fvec"]]
            record["nfev"] = int(info["nfev"])
            record["ipvt"] = [int(v) for v in info["ipvt"]]
            # The factorization the optimizer stopped with, so a divergence can be placed: `fjac` holds R
            # in its upper triangle and `qtf` is Q^T times the residuals.
            record["fjac"] = [[enc(v) for v in row] for row in info["fjac"]]
            record["qtf"] = [enc(v) for v in info["qtf"]]
            record["ier"] = int(ier)
        except Exception as e:  # noqa: BLE001 - the type and message are the point
            record["error"] = type(e).__name__
            record["message"] = str(e)
    record["trace"] = trace
    record["warnings"] = sorted({w.category.__name__ for w in caught})
    CASES.append(record)


TEN = [float(i) for i in range(10)]
TWELVE = [i * 0.5 for i in range(12)]

# A line from several starting points, including one a long way off.
case("line", TEN, [2.0, 1.0], [0.0, 0.0])
case("line", TEN, [2.0, 1.0], [10.0, -10.0])
case("line", TEN, [-0.5, 3.0], [1.0, 1.0])
case("line", TWELVE, [2.0, 1.0], [0.0, 0.0])
# Parabolas: the scaling of the columns differs by orders of magnitude, which exercises `diag`.
case("quad", TEN, [1.0, -2.0, 3.0], [0.0, 0.0, 0.0])
case("quad", TEN, [1.0, -2.0, 3.0], [5.0, 5.0, 5.0])
case("quad", TEN, [0.01, 2.0, -1.0], [1.0, 1.0, 1.0])
case("quad", TWELVE, [1.0, -2.0, 3.0], [0.1, 0.1, 0.1])
# Cubics, where the Jacobian's columns are nearly parallel.
case("cubic", TEN, [0.5, -1.0, 2.0, 0.0], [0.0, 0.0, 0.0, 0.0])
case("cubic", TEN, [0.5, -1.0, 2.0, 0.0], [1.0, 1.0, 1.0, 1.0])
case("cubic", TWELVE, [-0.2, 1.0, 0.0, 4.0], [0.0, 0.0, 0.0, 0.0])
# A rational model, which is the closest of these to the real problem's shape.
case("ratio", TEN, [3.0, 1.0, 0.2], [1.0, 1.0, 0.1])
case("ratio", TEN, [3.0, 1.0, 0.2], [0.5, 0.5, 0.5])
case("ratio", TWELVE, [10.0, 0.5, 1.0], [1.0, 1.0, 1.0])
# Five parameters over ten points, as the sigmoid fits have.
case("quintic", TEN, [0.01, -0.2, 1.0, 0.5, 0.1], [0.0, 0.0, 0.0, 0.0, 0.0])
case("quintic", TWELVE, [0.01, -0.2, 1.0, 0.5, 0.1], [0.1, 0.1, 0.1, 0.1, 0.1])
# Tolerances and budgets of their own.
case("quad", TEN, [1.0, -2.0, 3.0], [0.0, 0.0, 0.0], ftol=1e-4, xtol=1e-4)
case("quad", TEN, [1.0, -2.0, 3.0], [0.0, 0.0, 0.0], maxfev=6)
case("cubic", TEN, [0.5, -1.0, 2.0, 0.0], [0.0, 0.0, 0.0, 0.0], epsfcn=1e-6)
case("ratio", TEN, [3.0, 1.0, 0.2], [1.0, 1.0, 0.1], ftol=1e-12, xtol=1e-12)
# Exactly as many points as parameters: the covariance cannot be estimated and comes back infinite.
case("quad", TEN[:3], [1.0, -2.0, 3.0], [0.0, 0.0, 0.0])
# Fewer points than parameters, which is refused outright.
case("cubic", TEN[:3], [0.5, -1.0, 2.0, 0.0], [0.0, 0.0, 0.0, 0.0])

os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, "w") as handle:
    json.dump(CASES, handle, indent=1, sort_keys=True)
    handle.write("\n")
print(f"{len(CASES)} minpack cases;",
      f"{sum('error' in c for c in CASES)} raised,",
      f"{sum(bool(c['warnings']) for c in CASES)} warned")
