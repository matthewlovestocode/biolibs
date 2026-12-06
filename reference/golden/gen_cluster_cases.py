"""Golden cases for Bio.Cluster -> packages/cluster/test/golden/cluster.json

Bio.Cluster is a thin Python layer over the C Clustering Library. Every function is called here on small
made-up matrices -- with and without missing values and weights, by rows and by columns, with each distance
measure and method -- and so are Tree, Node and Record, including the files Record.save writes. Calls with
bad arguments are recorded for the exception they raise.

Random numbers. k-means, k-medoids and the self-organising map start from random numbers, and the C library
seeds its generator from the clock with no way to set it. The generator's two state words are static
variables in the extension module, so this script sets them directly in the loaded library's memory before
each such call, and records them again afterwards; the replay starts the port's generator from the same
state and must end in the same state. The addresses are those of the build in reference/.venv (found with
`nm` and `otool`); `locate_seeds` checks them by experiment and stops the script if they are wrong.

Floating point. The extension is compiled with fused multiply-add on arm64, which JavaScript does not have,
so floats agree to about 1e-12 rather than to the last bit; the replay compares them with that tolerance and
everything discrete (assignments, trees, orders, generator state) exactly.
"""
import ctypes, json, math, os, random, shutil, tempfile

import numpy as np
from Bio import Cluster
from Bio.Cluster import _cluster

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "packages", "cluster", "test", "golden", "cluster.json")
rnd = random.Random(1998)

# Offsets in _cluster.cpython-315-darwin.so: PyInit__cluster, uniform()'s s1 (s2 follows), cheap_random()'s seed.
PYINIT, S1, SORTSEED = 0xEF88, 0x1C464, 0x1C460


def locate_seeds():
    """The generator's state words as ctypes arrays, having checked that setting them repeats a run."""
    lib = ctypes.CDLL(_cluster.__file__)
    base = ctypes.cast(lib.PyInit__cluster, ctypes.c_void_p).value - PYINIT
    state = (ctypes.c_int * 2).from_address(base + S1)
    sortseed = ctypes.c_int.from_address(base + SORTSEED)
    data = np.array([[rnd.gauss(0, 1) for _ in range(3)] for _ in range(40)])
    runs = []
    for _ in range(2):
        state[0], state[1] = 12345, 67890
        ids, err, n = Cluster.kcluster(data, 4, npass=7)
        runs.append((ids.tolist(), err, n, state[0], state[1]))
    if runs[0] != runs[1] or (runs[0][3], runs[0][4]) == (12345, 67890):
        raise SystemExit("gen_cluster_cases: cannot set the C library's random seed in this build of _cluster")
    return state, sortseed


STATE, SORTSEED_VAR = locate_seeds()


def num(x):
    """A float for JSON: itself, or a word for the three values JSON has no way to write."""
    x = float(x)
    if math.isnan(x):
        return "nan"
    if math.isinf(x):
        return "inf" if x > 0 else "-inf"
    return x


def enc(v):
    """A result for JSON: arrays as lists, tuples as lists, trees as their nodes."""
    if isinstance(v, Cluster.Tree):
        return [[n.left, n.right, num(n.distance)] for n in v[:]]
    if isinstance(v, _cluster.Node):
        return [v.left, v.right, num(v.distance)]
    if isinstance(v, np.ndarray):
        return enc(v.tolist())
    if isinstance(v, (list, tuple)):
        return [enc(x) for x in v]
    if isinstance(v, (float, np.floating)):
        return num(v)
    if isinstance(v, (int, np.integer)):
        return int(v)
    return v


def attempt(fn):
    """{"v": result} or {"exc": [class, message]}."""
    try:
        return {"v": enc(fn())}
    except Exception as e:
        return {"exc": [type(e).__name__, str(e)]}


# ---------------------------------------------------------------- data

def matrix(nrows, ncols, blobs=3, spread=0.6):
    """Rows scattered around a few centres, so that clusterings are not all near-ties."""
    centres = [[rnd.uniform(-4, 4) for _ in range(ncols)] for _ in range(blobs)]
    return [[c + rnd.gauss(0, spread) for c in centres[i % blobs]] for i in range(nrows)]


def mask_for(data, p=0.15):
    """A mask with about `p` of the data missing.

    No row or column is left with fewer than four values (or, if it has six or fewer, with more than one
    missing): a correlation over two values is exactly +1 or -1, and over values that are all equal it is
    0/0, so what comes out is rounding noise, which is not the same noise in C and in JavaScript.
    """
    m = [[0 if rnd.random() < p else 1 for _ in row] for row in data]
    need = lambda n: n - 1 if n <= 6 else 4
    for row in m:
        while sum(row) < need(len(row)):
            row[row.index(0)] = 1
    for j in range(len(m[0])):
        while sum(r[j] for r in m) < need(len(m)):
            next(r for r in m if r[j] == 0)[j] = 1
    return m


def weights(n, dyadic=False):
    """Positive weights; `dyadic` ones are sums of a few powers of two, so that sums of integers times them are exact."""
    if dyadic:
        return [rnd.choice((0.25, 0.5, 0.75, 1.0, 1.5, 2.0, 3.0)) for _ in range(n)]
    return [round(rnd.uniform(0.2, 3.0), 4) for _ in range(n)]


VALS = {
    "A": matrix(12, 5),
    "B": matrix(30, 4, blobs=4),
    "C": matrix(6, 9, blobs=2),
    "T": [[rnd.randrange(0, 5) for _ in range(7)] for _ in range(9)],          # ties, for the rank measures
    "W": [[rnd.randrange(0, 40) for _ in range(90)] for _ in range(5)],        # long rows: the index sort's quick path
    "L": matrix(80, 3, blobs=5, spread=1.0),
    "one": [[1.5, 2.5, -1.0]],
    "col": [[1.0], [2.5], [-3.0], [0.5]],
    "flat": [[1.0, 1.0, 1.0], [2.0, 2.0, 2.0], [0.0, 1.0, 5.0], [3.0, 3.0, 3.0]],   # rows with no variance
}
for k in ("A", "B", "C", "T", "W", "L"):
    VALS[k + "m"] = mask_for(VALS[k])
    # The integer matrices have rows with no variance among the values compared; exact weights keep that exact.
    VALS[k + "wr"] = weights(len(VALS[k][0]), k in "TW")      # a weight for each column: for clustering rows
    VALS[k + "wc"] = weights(len(VALS[k]), k in "TW")         # a weight for each row: for clustering columns
    VALS[k + "dr"] = weights(len(VALS[k][0]), True)           # exact weights, for the rank measures
    VALS[k + "dc"] = weights(len(VALS[k]), True)


def wname(name, transpose, dist="e"):
    """The name of the weights that go with a matrix.

    The rank measures (Spearman, Kendall) take few distinct values, so distances tie; with exact weights
    the tied distances are computed exactly equal, and C and JavaScript break the ties the same way.
    """
    return "@" + name + ("d" if dist in "sk" else "w") + ("c" if transpose else "r")


NAN = "nan"      # stands for NaN in an argument: JSON cannot hold one, so the replay puts it back too


def fix(x):
    """NaN put back where the word stands for it."""
    if isinstance(x, list):
        return [fix(v) for v in x]
    return float("nan") if x == NAN else x


def val(x):
    """An argument: "@name" stands for a named value."""
    return fix(VALS[x[1:]] if isinstance(x, str) and x.startswith("@") else x)


cases = []


def add(fn, data, kw=None, seed=None, post=None):
    """Call Bio.Cluster.<fn>(data, **kw), with the generator started from `seed` if given."""
    kw = kw or {}
    case = {"fn": fn, "data": data, "kw": kw}
    args = {k: val(v) for k, v in kw.items()}
    SORTSEED_VAR.value = 0
    if seed is not None:
        STATE[0], STATE[1] = seed
        case["seed"] = list(seed)
    d = val(data)
    if fn == "somcluster":
        d = np.array(d)        # somcluster reads data.shape before it converts anything, so a list will not do

    def run():
        r = getattr(Cluster, fn)(d, **args)
        return post(r) if post else r

    case["r"] = attempt(run)
    if seed is not None:
        case["after"] = [STATE[0], STATE[1]]
    case["sortseed"] = SORTSEED_VAR.value
    cases.append(case)
    return case


def seed():
    return [rnd.randrange(1, 2147483562), rnd.randrange(1, 2147483398)]


DISTS = "ebcauxsk"

# ---------------------------------------------------------------- distancematrix, clusterdistance, clustercentroids
for name in ("A", "C", "T", "W", "flat"):
    for dist in DISTS:
        for transpose in (False, True):
            if name == "W" and transpose and dist == "k":
                continue
            add("distancematrix", "@" + name, {"dist": dist, "transpose": transpose})
            if name + "m" in VALS:
                add("distancematrix", "@" + name, {"dist": dist, "transpose": transpose, "mask": "@" + name + "m", "weight": wname(name, transpose, dist)})
add("distancematrix", "@one")
add("distancematrix", "@one", {"transpose": True})
add("distancematrix", "@col")

for name in ("A", "T"):
    n, m = len(VALS[name]), len(VALS[name][0])
    for method in "amsxv":
        for dist in DISTS:
            for transpose in (False, True):
                k = m if transpose else n
                i1 = rnd.sample(range(k), rnd.randrange(1, 4))
                i2 = rnd.sample(range(k), rnd.randrange(1, 4))
                kw = {"method": method, "dist": dist, "transpose": transpose, "index1": i1, "index2": i2}
                add("clusterdistance", "@" + name, kw)
                kw = dict(kw, mask="@" + name + "m", weight=wname(name, transpose, dist))
                add("clusterdistance", "@" + name, kw)
add("clusterdistance", "@A")
add("clusterdistance", "@A", {"index1": 3, "index2": 7})
add("clusterdistance", "@A", {"index1": [0, 1, 2, 3, 4, 5], "index2": [6, 7, 8, 9, 10, 11], "method": "m"})

for name in ("A", "B", "T"):
    n, m = len(VALS[name]), len(VALS[name][0])
    for method in "am":
        for transpose in (False, True):
            k = m if transpose else n
            for nclusters in (1, 2, 3):
                ids = [i % nclusters for i in range(k)]
                rnd.shuffle(ids)
                add("clustercentroids", "@" + name, {"clusterid": ids, "method": method, "transpose": transpose})
                add("clustercentroids", "@" + name, {"clusterid": ids, "method": method, "transpose": transpose, "mask": "@" + name + "m"})
add("clustercentroids", "@A")
add("clustercentroids", "@A", {"transpose": True})

# ---------------------------------------------------------------- kcluster
for name in ("A", "B", "T", "L"):
    n, m = len(VALS[name]), len(VALS[name][0])
    for method in "am":
        for dist in ("e", "b", "c", "u", "s") if name != "L" else ("e", "b"):
            for transpose in (False, True):
                k = m if transpose else n
                nclusters = 2 if k < 6 else 3
                ids = [i % nclusters for i in range(k)]
                rnd.shuffle(ids)
                kw = {"nclusters": nclusters, "method": method, "dist": dist, "transpose": transpose}
                add("kcluster", "@" + name, dict(kw, initialid=ids))
                add("kcluster", "@" + name, dict(kw, npass=1), seed=seed())
                add("kcluster", "@" + name, dict(kw, npass=6, mask="@" + name + "m", weight=wname(name, transpose, dist)), seed=seed())
for npass in (1, 2, 10, 40):
    for nclusters in (1, 2, 4, 7):
        add("kcluster", "@B", {"nclusters": nclusters, "npass": npass}, seed=seed())
add("kcluster", "@L", {"nclusters": 5, "npass": 25}, seed=seed())
add("kcluster", "@A", {"nclusters": 12, "npass": 3}, seed=seed())
add("kcluster", "@A", seed=seed())

# ---------------------------------------------------------------- distance matrices, for kmedoids and treecluster
def lower(name, **kw):
    return [r.tolist() for r in Cluster.distancematrix(VALS[name], **kw)]


def square(rows):
    n = len(rows)
    return [[0.0 if i == j else (rows[i][j] if j < i else rows[j][i]) for j in range(n)] for i in range(n)]


VALS["dA"] = lower("A")
VALS["dB"] = lower("B", dist="b")
VALS["dL"] = lower("L")
VALS["dAsq"] = square(VALS["dA"])
VALS["dAflat"] = [x for r in VALS["dA"] for x in r]
VALS["d3flat"] = [1.0, 2.5, 0.5]
VALS["d2"] = [[], [3.25]]

for name, n in (("dA", 12), ("dB", 30), ("dL", 80), ("dAsq", 12)):
    for nclusters in (1, 2, 3, 5):
        ids = [i % nclusters for i in range(n)]
        rnd.shuffle(ids)
        add("kmedoids", "@" + name, {"nclusters": nclusters, "initialid": ids})
        for npass in (1, 4, 15):
            add("kmedoids", "@" + name, {"nclusters": nclusters, "npass": npass}, seed=seed())
add("kmedoids", "@dA", seed=seed())
add("kmedoids", "@d3flat", {"npass": 3}, seed=seed())
add("kmedoids", "@d3flat", {"nclusters": 3, "initialid": [2, 0, 1]})
add("kmedoids", "@dAflat", {"nclusters": 3, "initialid": [i % 3 for i in range(12)]})
add("kmedoids", "@d2", {"nclusters": 2, "npass": 2}, seed=seed())
add("kmedoids", "@dA", {"nclusters": 12, "npass": 2}, seed=seed())

# ---------------------------------------------------------------- treecluster, and what a tree can do
def tree_ops(tree, n):
    """Everything a tree is asked: its text, cuts into every number of clusters, sorts, scaling."""
    out = {"nodes": enc(tree), "str": str(tree), "len": len(tree)}
    out["cut"] = [attempt(lambda k=k: tree.cut(k)) for k in range(0, n + 2)]
    out["cut_default"] = attempt(lambda: tree.cut())
    out["sort_default"] = attempt(lambda: tree.sort())
    out["after_default"] = enc(tree)
    order = [round(rnd.uniform(0, 10), 3) for _ in range(n)]
    out["order"] = order
    out["sort"] = attempt(lambda: tree.sort(order))
    out["after_sort"] = enc(tree)
    out["get"] = [attempt(lambda i=i: tree[i]) for i in (0, -1, n - 2, n - 1, -n)]
    tree.scale()
    out["scaled"] = enc(tree)
    return out


for name in ("A", "B", "C", "T", "L"):
    n, m = len(VALS[name]), len(VALS[name][0])
    for method in "smac":
        for dist in DISTS if name in ("A", "C") else "eb":
            for transpose in (False, True):
                if method == "s" and (name == "T" or dist in "sk"):
                    # Single linkage orders its joins with qsort, and the order qsort leaves equal distances
                    # in differs from one C library to the next. Integer data and the rank measures tie.
                    continue
                k = m if transpose else n
                kw = {"method": method, "dist": dist, "transpose": transpose}
                add("treecluster", "@" + name, kw, post=lambda t, k=k: tree_ops(t, k))
                if name in ("A", "C"):
                    kw = dict(kw, mask="@" + name + "m", weight=wname(name, transpose, dist))
                    add("treecluster", "@" + name, kw, post=lambda t, k=k: tree_ops(t, k))
add("treecluster", "@A", post=lambda t: tree_ops(t, 12))
for name, n in (("dA", 12), ("dB", 30), ("dAsq", 12), ("dAflat", 12), ("d3flat", 3), ("d2", 2)):
    for method in "sma":
        add("treecluster", None, {"distancematrix": "@" + name, "method": method}, post=lambda t, n=n: tree_ops(t, n))
        add("treecluster", None, {"distancematrix": "@" + name, "method": method, "transpose": True, "dist": "c"}, post=lambda t, n=n: tree_ops(t, n))

# ---------------------------------------------------------------- somcluster
for name in ("A", "B", "C"):
    n, m = len(VALS[name]), len(VALS[name][0])
    for transpose in (False, True):
        for dist in ("e", "b", "c", "u", "k"):
            for nx, ny, niter in ((2, 1, 1), (3, 2, 20), (1, 4, 57), (4, 4, 100)):
                kw = {"transpose": transpose, "dist": dist, "nxgrid": nx, "nygrid": ny, "niter": niter}
                add("somcluster", "@" + name, kw, seed=seed())
        kw = {"transpose": transpose, "nxgrid": 3, "nygrid": 3, "niter": 30, "inittau": 0.3,
              "mask": "@" + name + "m", "weight": wname(name, transpose)}
        add("somcluster", "@" + name, kw, seed=seed())
add("somcluster", "@A", seed=seed())

# ---------------------------------------------------------------- pca
VALS["P1"] = matrix(10, 3)
VALS["P2"] = matrix(4, 7)
VALS["P3"] = matrix(5, 5)
VALS["P4"] = [[1.0, 2.0], [2.0, 4.0], [3.0, 6.0], [4.0, 8.5]]
for name in ("A", "B", "C", "L", "P1", "P2", "P3", "P4", "one", "col", "T"):
    add("pca", "@" + name)

# ---------------------------------------------------------------- bad arguments
VALS["nan"] = [[1.0, NAN], [2.0, 3.0]]
VALS["wnan"] = [1.0, NAN, 1.0, 1.0, 1.0]
VALS["dnan"] = [[], [NAN]]
VALS["dnansq"] = [[0.0, NAN], [1.0, 0.0]]
VALS["m23"] = [[1, 1, 1], [1, 1, 1]]
VALS["m1d"] = [1, 1, 1, 1, 1]
VALS["empty_rows"] = [[], []]

BAD = [
    ("kcluster", "@nan", {}), ("kcluster", [1.0, 2.0], {}), ("kcluster", [], {}), ("kcluster", "@empty_rows", {}),
    ("kcluster", "@A", {"weight": "@wnan"}), ("kcluster", "@A", {"npass": 0}), ("kcluster", "@A", {"npass": -3}),
    ("kcluster", "@A", {"nclusters": 0}), ("kcluster", "@A", {"nclusters": -1}), ("kcluster", "@A", {"nclusters": 13}),
    ("kcluster", "@A", {"nclusters": 6, "transpose": True}), ("kcluster", "@A", {"mask": "@m23"}), ("kcluster", "@A", {"mask": "@m1d"}),
    ("kcluster", "@A", {"weight": [1.0, 2.0]}), ("kcluster", "@A", {"weight": [1.0] * 5, "transpose": True}),
    ("kcluster", "@A", {"method": "x"}), ("kcluster", "@A", {"method": "am"}), ("kcluster", "@A", {"method": ""}), ("kcluster", "@A", {"method": 3}),
    ("kcluster", "@A", {"dist": "z"}), ("kcluster", "@A", {"dist": "euclid"}), ("kcluster", "@A", {"dist": None}), ("kcluster", "@A", {"dist": "é"}),
    ("kcluster", "@A", {"initialid": [0, 1]}), ("kcluster", "@A", {"initialid": [0] * 11 + [-1]}), ("kcluster", "@A", {"initialid": [0] * 11 + [2]}),
    ("kcluster", "@A", {"initialid": [0] * 6 + [1] * 6, "nclusters": 3}), ("kcluster", "@A", {"initialid": [0, 1, 2] * 4, "nclusters": 2}),
    ("kcluster", "@A", {"initialid": [0] * 12, "nclusters": 1, "npass": -5}),
    ("kmedoids", "@dnan", {}), ("kmedoids", "@dnansq", {}), ("kmedoids", [], {}), ("kmedoids", [[]], {}), ("kmedoids", [[], []], {}),
    ("kmedoids", [1.0, 2.0], {}), ("kmedoids", [1.0, 2.0, 3.0, 4.0], {}), ("kmedoids", [[0.0, 1.0, 2.0], [1.0, 0.0, 3.0]], {}),
    ("kmedoids", [[], [1.0], [2.0]], {}), ("kmedoids", [[1.0], [2.0, 3.0]], {}), ("kmedoids", [[], [1.0], [2.0, NAN]], {}),
    ("kmedoids", "@dA", {"npass": 0}), ("kmedoids", "@dA", {"nclusters": 0}), ("kmedoids", "@dA", {"nclusters": 13}), ("kmedoids", [[0.0]], {}),
    ("kmedoids", "@dA", {"initialid": [0, 1]}), ("kmedoids", "@dA", {"initialid": [0] * 11 + [-1]}), ("kmedoids", "@dA", {"initialid": [0] * 11 + [2]}),
    ("kmedoids", "@dA", {"initialid": [0] * 6 + [1] * 6, "nclusters": 3}), ("kmedoids", "@dA", {"initialid": [0] * 12, "nclusters": 0}),
    ("treecluster", None, {}), ("treecluster", "@A", {"distancematrix": "@dA"}), ("treecluster", "@nan", {}), ("treecluster", [1.0], {}),
    ("treecluster", "@A", {"weight": "@wnan"}), ("treecluster", "@A", {"mask": "@m23"}), ("treecluster", "@A", {"mask": "@m1d"}),
    ("treecluster", "@A", {"weight": [1.0, 2.0]}), ("treecluster", "@A", {"method": "x"}), ("treecluster", "@A", {"method": "single"}),
    ("treecluster", "@A", {"dist": "z"}), ("treecluster", "@one", {}), ("treecluster", "@col", {"transpose": True}), ("treecluster", "@empty_rows", {}),
    ("treecluster", None, {"distancematrix": "@dA", "mask": "@Am"}), ("treecluster", None, {"distancematrix": "@dA", "weight": [1.0] * 5}),
    ("treecluster", None, {"distancematrix": "@dA", "method": "c"}), ("treecluster", None, {"distancematrix": "@dnan"}),
    ("treecluster", None, {"distancematrix": [[0.0]]}), ("treecluster", None, {"distancematrix": []}), ("treecluster", None, {"distancematrix": [[], [1.0], [2.0]]}),
    ("treecluster", None, {"distancematrix": [1.0, 2.0]}), ("treecluster", None, {"distancematrix": "@dA", "method": "q"}),
    ("somcluster", "@nan", {}), ("somcluster", "@A", {"nxgrid": 0}), ("somcluster", "@A", {"nygrid": 0}), ("somcluster", "@A", {"niter": 0}),
    ("somcluster", "@A", {"mask": "@m23"}), ("somcluster", "@A", {"weight": [1.0]}), ("somcluster", "@A", {"dist": "q"}), ("somcluster", "@A", {"weight": "@wnan"}),
    ("clusterdistance", "@nan", {}), ("clusterdistance", "@A", {"index1": 12}), ("clusterdistance", "@A", {"index2": -1}), ("clusterdistance", "@A", {"index1": []}),
    ("clusterdistance", "@A", {"index1": [0, 5], "transpose": True}), ("clusterdistance", "@A", {"method": "c"}), ("clusterdistance", "@A", {"dist": "m"}),
    ("clusterdistance", "@A", {"mask": "@m23"}), ("clusterdistance", "@A", {"weight": [1.0]}), ("clusterdistance", "@A", {"weight": "@wnan"}),
    ("clustercentroids", "@nan", {}), ("clustercentroids", "@A", {"clusterid": [0, 1]}), ("clustercentroids", "@A", {"clusterid": [0] * 11 + [-1]}),
    ("clustercentroids", "@A", {"clusterid": [0] * 11 + [2]}), ("clustercentroids", "@A", {"clusterid": [-1] * 12}), ("clustercentroids", "@A", {"clusterid": [-2] * 12}),
    ("clustercentroids", "@A", {"method": "s"}), ("clustercentroids", "@A", {"mask": "@m23"}), ("clustercentroids", "@A", {"clusterid": [0] * 12, "transpose": True}),
    ("distancematrix", "@nan", {}), ("distancematrix", "@A", {"mask": "@m23"}), ("distancematrix", "@A", {"weight": [1.0]}), ("distancematrix", "@A", {"dist": "q"}),
    ("distancematrix", "@A", {"weight": "@wnan"}), ("distancematrix", "@empty_rows", {}), ("distancematrix", [], {}),
    ("pca", "@nan", {}), ("pca", [], {}), ("pca", "@empty_rows", {}), ("pca", [1.0, 2.0], {}),
]
for fn, data, kw in BAD:
    add(fn, data, kw, seed=[1234567, 7654321])

# ---------------------------------------------------------------- Node and Tree, made by hand
trees = []


def add_tree(nodes, ops):
    """Tree([Node(...)...]) and then a list of operations, each [name, argument...]."""
    case = {"nodes": nodes, "ops": ops}

    def build():
        return Cluster.Tree([Cluster.Node(*n) for n in nodes]) if nodes is not None else Cluster.Tree()

    made = attempt(lambda: str(build()))
    case["made"] = made
    results = []
    if "v" in made:
        tree = build()
        for op in ops:
            if op[0] == "cut":
                results.append(attempt(lambda: tree.cut(*op[1:])))
            elif op[0] == "sort":
                results.append(attempt(lambda: tree.sort(*op[1:])))
            elif op[0] == "scale":
                results.append(attempt(lambda: tree.scale()))
            elif op[0] == "get":
                results.append(attempt(lambda: tree[op[1]]))
            results.append({"v": [enc(tree), str(tree), len(tree)]})
    case["results"] = results
    trees.append(case)


T5 = [[0, 1, 0.5], [2, 3, 1.25], [-1, -2, 2.0], [4, -3, 7.5]]
add_tree(T5, [["cut", 2], ["cut"], ["cut", 5], ["cut", 6], ["cut", 0], ["sort"], ["sort", [5, 4, 3, 2, 1]], ["sort", [1, 2]], ["scale"], ["get", 0], ["get", -1], ["get", 4], ["get", -5]])
add_tree([[1, 0, 0.0], [-1, 2, 0.0]], [["scale"], ["cut", 2], ["sort", [3, 1, 2]]])
add_tree([[1, 0, -2.0], [-1, 2, -1.0]], [["scale"]])
add_tree([[1, 0, 1e-300], [-1, 2, 123456789.0]], [["scale"]])
add_tree([[0, 1]], [["cut", 1], ["cut", 2], ["sort", [2, 1]]])
add_tree([[0, 1, 1.0], [2, -1, 0.1234567], [3, -2, 1e20], [-3, 4, 1e-7]], [["cut", 3], ["sort", [0, 0, 0, 0, 1]]])
add_tree(None, [["cut"], ["cut", 1], ["cut", 2], ["sort"], ["scale"], ["get", 0]])
add_tree([], [])
add_tree([[0, 1, 1.0], [0, 2, 2.0]], [])
add_tree([[0, 1, 1.0], [-2, 2, 2.0]], [])
add_tree([[0, 1, 1.0], [-1, -1, 2.0]], [])
add_tree([[0, 0, 1.0]], [])
add_tree([[-1, 0, 1.0]], [])
add_tree([[0, 1, 1.0], [2, 3, 1.0], [-1, -2, 3.0]], [["cut", 2], ["cut", 3], ["sort", [4, 3, 2, 1]]])
NODES = [attempt(lambda a=a: repr(Cluster.Node(*a))) for a in ([1, 2], [1, 2, 0.5], [-1, 3, 1e-5], [0, 0, 123456.789], [5, -7, 1e17], [2, 3, 0.1234567891], [1, 2, float("inf")])]
NODE_ARGS = [[1, 2], [1, 2, 0.5], [-1, 3, 1e-5], [0, 0, 123456.789], [5, -7, 1e17], [2, 3, 0.1234567891], [1, 2, "inf"]]

# ---------------------------------------------------------------- Record
FILE1 = """YORF\tNAME\tGWEIGHT\tGORDER\tEXP1\tEXP2\tEXP3\tEXP4
EWEIGHT\t\t\t\t1\t0.5\t2\t1
EORDER\t\t\t\t3\t1\t0\t2
YAL001C\ttau 138\t1\t4\t0.5\t1.25\t-2\t3.5
YAL002W\tVPS8\t0.5\t2\t\t0.75\t1.5\t-0.25
YAL003W\tEFB1\t2\t0\t1.75\t\t2.5\t0.125
YAL005C\tSSA1\t1\t3\t-1.5\t-0.5\t0.25\t1e1
YAL010C\tMDM10\t1.5\t1\t0.0\t2\t-3.25\t4
"""
FILE2 = """ID\tA\tB\tC
g1\t1.0\t2.0\t3.5
g2\t2.5\t0.5\t-1.0
g3\t-0.5\t1.5\t2.0
g4\t4.0\t4.5\t5.0
g5\t0.25\t-2.0\t1.0
g6\t3.0\t3.5\t0.0
"""
FILES = {
    "full": FILE1, "plain": FILE2, "crlf": FILE2.replace("\n", "\r\n"), "noeol": FILE2.rstrip("\n"),
    "empty": "", "header": "ID\tA\tB\n", "names": "NAME\tNAME\tX\ng1\tn1\t1\ng2\tn2\t2\n",
    "short": "ID\tA\tB\ng1\t1\n", "long": "ID\tA\tB\ng1\t1\t2\t3\n", "word": "ID\tA\tB\ng1\t1\tx\n",
    "blank": "ID\tA\tB\ng1\t1\t2\n\ng2\t3\t4\n", "floats": "ID\tA\tB\tC\ng1\t 1.5 \t1E2\t-.5\ng2\tinf\t+3\t0\n",
    "nanfile": "ID\tA\tB\ng1\tnan\t2\ng2\t3\t4\n", "gw": "ID\tGWEIGHT\tA\ng1\tx\t1\n",
    "ew": "ID\tA\tB\nEWEIGHT\t1\tx\ng1\t1\t2\n", "eorder_only": "ID\tGORDER\tA\tB\nEORDER\t\t2\t1\ng1\t1\t1\t2\ng2\t0\t3\t4\n",
    "dup": "ID\tA\tGWEIGHT\tGWEIGHT\tB\ng1\t1\t2\t3\t4\ng2\t5\t6\t7\t8\n",
}
FIELDS = ("uniqid", "expid", "geneid", "genename", "gweight", "gorder", "eweight", "eorder", "data", "mask")
records = []


def saved(record, gene, exp):
    """Record.save into a fresh directory: the files it wrote, by name."""
    def clusters(spec):
        if spec is None:
            return None
        if "tree" in spec:
            return record.treecluster(**spec["tree"])
        return spec["ids"]
    d = tempfile.mkdtemp()
    try:
        g, e = clusters(gene), clusters(exp)
        record.save(os.path.join(d, "job"), g, e)
        out = []
        for name in sorted(os.listdir(d)):
            with open(os.path.join(d, name), newline="") as h:
                out.append([name, h.read()])
        return out
    finally:
        shutil.rmtree(d)


def add_record(name, ops=()):
    """Read a file, record every field, then call methods of the record."""
    case = {"file": name, "ops": [list(o) for o in ops]}
    path = os.path.join(tempfile.gettempdir(), "gen_cluster_case.txt")
    with open(path, "w", newline="") as h:
        h.write(FILES[name])

    def load():
        with open(path) as h:
            return Cluster.read(h)

    case["fields"] = attempt(lambda: {f: enc(getattr(load(), f)) for f in FIELDS})
    results = []
    if "v" in case["fields"]:
        for op in ops:
            record = load()
            SORTSEED_VAR.value = 0
            if op[0] == "save":
                results.append(attempt(lambda: saved(record, op[1], op[2])))
            elif op[0] == "treecluster":
                results.append(attempt(lambda: getattr(record, op[0])(**op[1])))
            else:
                STATE[0], STATE[1] = 424242, 242424
                results.append(attempt(lambda: getattr(record, op[0])(**op[1])))
    case["results"] = results
    os.remove(path)
    records.append(case)


OPS = [
    ("treecluster", {}), ("treecluster", {"transpose": True, "method": "a", "dist": "c"}), ("kcluster", {"nclusters": 2, "npass": 5}),
    ("kcluster", {"nclusters": 2, "transpose": True, "initialid": None}), ("somcluster", {"nxgrid": 2, "nygrid": 2, "niter": 10}),
    ("somcluster", {"transpose": True}), ("clustercentroids", {}), ("clustercentroids", {"transpose": True, "method": "m"}),
    ("clusterdistance", {}), ("clusterdistance", {"index1": [0, 1], "index2": [2, 3], "method": "v", "dist": "b"}),
    ("clusterdistance", {"index1": 1, "index2": 2, "transpose": True}), ("distancematrix", {}), ("distancematrix", {"transpose": True, "dist": "u"}),
    ("save", None, None), ("save", {"tree": {}}, None), ("save", None, {"tree": {"transpose": True}}),
    ("save", {"tree": {"method": "a"}}, {"tree": {"transpose": True, "method": "s"}}),
    ("save", {"ids": "G"}, None), ("save", None, {"ids": "E"}), ("save", {"ids": "G"}, {"ids": "E"}),
    ("save", {"tree": {}}, {"ids": "E"}), ("save", {"ids": "G"}, {"tree": {"transpose": True}}),
]


def ops_for(ngenes, nexps):
    """The operations, with cluster numbers of the right lengths in place of "G" and "E"."""
    ids = {"G": [(i * 2) % 3 for i in range(ngenes)], "E": [i % 2 for i in range(nexps)]}
    out = []
    for op in OPS:
        if op[0] == "save":
            out.append(("save",) + tuple({"ids": ids[s["ids"]]} if s and "ids" in s else s for s in op[1:]))
        else:
            out.append(op)
    return out


add_record("full", ops_for(5, 4))
add_record("plain", ops_for(6, 3))
add_record("crlf", [("save", None, None)])
add_record("noeol", [("distancematrix", {})])
add_record("floats", [("save", None, None)])
add_record("eorder_only", [("save", None, None), ("save", {"tree": {}}, None)])
add_record("names", [("save", None, None)])
add_record("dup", [("save", None, None)])
add_record("empty", [("save", None, None), ("distancematrix", {})])
add_record("header", [("save", None, None), ("treecluster", {})])
add_record("nanfile", [("distancematrix", {})])
for name in ("short", "long", "word", "blank", "gw", "ew"):
    add_record(name)

golden = {"vals": VALS, "cases": cases, "trees": trees, "nodes": NODES, "node_args": NODE_ARGS, "files": FILES, "records": records,
          # What the cases call, for reference/update_status.py.
          "used": ["kcluster", "kmedoids", "treecluster", "somcluster", "clusterdistance", "clustercentroids", "distancematrix", "pca", "read",
                   "Node.__init__", "Node.__repr__", "Tree.__init__", "Tree.__getitem__", "Tree.__len__", "Tree.__str__", "Tree.cut", "Tree.scale", "Tree.sort",
                   "Record.__init__", "Record.treecluster", "Record.kcluster", "Record.somcluster", "Record.clustercentroids",
                   "Record.clusterdistance", "Record.distancematrix", "Record.save"]}
os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, "w", encoding="utf-8") as h:
    json.dump(golden, h, ensure_ascii=True, separators=(",", ":"), sort_keys=True, allow_nan=False)
    h.write("\n")
n_exc = sum(1 for c in cases if "exc" in c["r"])
print(f"cluster: {len(cases)} calls ({n_exc} raise), {len(trees)} hand-made trees, {len(records)} files")
