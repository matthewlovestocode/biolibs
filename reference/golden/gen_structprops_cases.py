"""Golden cases for Bio.PDB's residue properties and structure comparison.

Covers five modules at once, because they are five answers to one question -- how a residue sits among the
others -- and they share the structures they are asked about:

* `AbstractPropertyMap` and its residue and atom subclasses: the lookups, and how an identifier is spelled.
* `HSExposure`: `HSExposureCA`, `HSExposureCB`, `ExposureCN`, and the PyMOL script the first can write.
* `qcprot`: `qcp` and `QCPSuperimposer`, driven both through atoms and through bare coordinates.
* `Dice`: `ChainSelector`'s four answers and `extract`.
* `StructureAlignment`: the residue mapping, with a given alignment and with one worked out here.

-> packages/pdb/test/golden/structprops.json
"""
import contextlib, io, json, math, os, random, tempfile, warnings
import numpy as np
from Bio import BiopythonWarning
from Bio.Align import MultipleSeqAlignment, PairwiseAligner
from Bio.PDB import PDBParser
from Bio.PDB.AbstractPropertyMap import AbstractPropertyMap, AbstractAtomPropertyMap, AbstractResiduePropertyMap
from Bio.PDB.Dice import ChainSelector, extract
from Bio.PDB.HSExposure import ExposureCN, HSExposureCA, HSExposureCB
from Bio.PDB.StructureAlignment import StructureAlignment
from Bio.PDB.qcprot import QCPSuperimposer, qcp
from Bio.Seq import Seq
from Bio.SeqRecord import SeqRecord
from pdb_encode import tname, emsg, num
from pdb_text import gen_pdb, pdb_line

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "packages", "pdb", "test", "golden", "structprops.json")
rnd = random.Random(20261222)
cases = {"propmap": [], "hse": [], "qcp": [], "dice": [], "salign": []}

#: Residues a generated chain is built from, and the atoms each one carries.
AA = ["ALA", "GLY", "SER", "LEU", "VAL", "CYS", "THR"]
BACKBONE = [" N  ", " CA ", " C  ", " O  "]


def jsonable(x):
    """Tuples, arrays, numpy numbers and NaN as JSON-ready values; a tuple becomes a list, as the tests read it."""
    if isinstance(x, np.ndarray):
        return jsonable(x.tolist())
    if isinstance(x, (tuple, list)):
        return [jsonable(v) for v in x]
    if isinstance(x, (np.floating, np.integer)):
        x = x.item()
    if isinstance(x, float):
        return None if math.isnan(x) else x
    return x


def guard(fn, catch_stdout=False):
    """Run `fn`, recording either its value or the exception type and message.

    `catch_stdout` is for the QCP calculation, which *prints* when Newton-Raphson runs out of iterations
    rather than warning, so the line is part of what the port has to reproduce.
    """
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf) if catch_stdout else contextlib.nullcontext():
            out = {"value": jsonable(fn())}
    except Exception as e:  # noqa: BLE001 - the exception is the measurement
        out = {"exc": {"type": tname(e), "msg": emsg(e)}}
    if catch_stdout:
        out["stdout"] = buf.getvalue()
    return out


def helix(n, origin, rnd, jitter=0.0):
    """`n` C-alpha positions along an alpha helix, which puts consecutive ones 3.83 A apart.

    A real helix is what makes `CaPPBuilder` join the residues up (it wants 4.3 A or less), and it keeps a
    whole chain inside the 12 A sphere these calculations count in, so the counts are not all zero.
    """
    out = []
    for i in range(n):
        angle = math.radians(100.0 * i)
        out.append((origin[0] + 2.3 * math.cos(angle) + rnd.uniform(-jitter, jitter),
                    origin[1] + 2.3 * math.sin(angle) + rnd.uniform(-jitter, jitter),
                    origin[2] + 1.5 * i + rnd.uniform(-jitter, jitter)))
    return out


def gen_protein(rnd, nchains=1, nres=8, drop=0.0, hetero=False, jitter=0.0, start=1):
    """A PDB text of one or more helical chains, with atoms dropped at random.

    Dropping atoms is the point of the `drop` argument: a residue with no C-beta falls to the glycine
    branch or to no angle at all, and a glycine with no backbone leaves the calculation with no direction
    to measure against, which is where upstream fails.
    """
    lines = []
    serial = 1
    for c in range(nchains):
        chain = "ABCD"[c]
        origin = (c * 7.0, 0.0, 0.0)
        cas = helix(nres, origin, rnd, jitter)
        seq = start
        for i, ca in enumerate(cas):
            resname = rnd.choice(AA)
            atoms = list(BACKBONE)
            if resname != "GLY":
                atoms.append(" CB ")
            for fullname in atoms:
                if drop and rnd.random() < drop:
                    continue
                if fullname == " CA ":
                    xyz = ca
                elif fullname == " N  ":
                    xyz = (ca[0] - 1.2, ca[1] + 0.3, ca[2] - 0.5)
                elif fullname == " C  ":
                    xyz = (ca[0] + 1.0, ca[1] - 0.6, ca[2] + 0.6)
                elif fullname == " O  ":
                    xyz = (ca[0] + 1.6, ca[1] - 1.5, ca[2] + 0.9)
                else:
                    xyz = (ca[0] * 1.3 + 0.4, ca[1] * 1.3 - 0.2, ca[2] + 0.1)
                lines.append(pdb_line("ATOM", serial, fullname, " ", resname, chain, seq, " ", xyz, 1.0, 10.0, "    ",
                                      fullname.strip()[0], False))
                serial += 1
            seq += 1
        if hetero:
            # Water and a metal, which are in the residue list but are not amino acids.
            for resname, fullname, elem in (("HOH", " O  ", "O"), ("ZN", "ZN  ", "ZN")):
                lines.append(pdb_line("HETATM", serial, fullname, " ", resname, chain, seq, " ",
                                      (origin[0], origin[1] + 4.0, origin[2] + 2.0), 1.0, 10.0, "    ", elem, False))
                serial += 1
                seq += 1
    return "".join(lines)


def parse(text):
    """Parse a PDB text, keeping quiet about how bad it is."""
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        return PDBParser(PERMISSIVE=True, QUIET=True).get_structure("x", io.StringIO(text))


def enc_xtra(s):
    """Every `xtra` entry anywhere in a structure: [full id, [[key, value], ...]]."""
    out = []
    for m in s:
        for c in m:
            for r in c:
                if r.xtra:
                    out.append([jsonable(r.get_full_id()), sorted([k, num(v)] for k, v in r.xtra.items())])
    return out


def enc_map(pmap):
    """A property map in all three of its shapes, plus what `len` and iteration give."""
    return {
        "dict": [[jsonable(k), jsonable(v)] for k, v in pmap.property_dict.items()],
        "keys": [jsonable(k) for k in pmap.keys()],
        "list": [[jsonable(e.get_full_id()), jsonable(v)] for e, v in pmap.property_list],
        "len": len(pmap),
        "iter": [[jsonable(e.get_full_id()), jsonable(v)] for e, v in iter(pmap)],
    }


# ---------------------------------------------------------------- AbstractPropertyMap and its subclasses
#: Dictionaries to look things up in, as [key, value] pairs: residue ids whole and as bare numbers, and
#: atom ids with and without an insertion code.
PROP_DICTS = [
    [[("A", (" ", 5, " ")), (1, 2, 0.5)], [("A", (" ", 6, " ")), (3, 4, None)], [("B", ("H_ZN", 7, "A")), (0, 0, 0.0)]],
    [[("A", 5), "plain"], [("A", (" ", 5, " ")), "whole"]],
    [[("A", (" ", 5, " "), "CA"), 1.5], [("A", (" ", 5, " "), "CB", None), 2.5], [("A", (" ", 6, " "), "CA", "X"), 3.5]],
    [],
]
#: Identifiers to ask each map about.
PROP_KEYS = [("A", 5), ("A", (" ", 5, " ")), ("A", ("H_ZN", 5, " ")), ("B", ("H_ZN", 7, "A")), ("B", 7), ("Z", 1),
             ("A", (" ", 5, " "), "CA"), ("A", 5, "CA"), ("A", 5, "CB", None), ("A", 5, "CA", "X"),
             ("A", (" ", 6, " "), "CA", "X"), ("A", (" ", 5, " "), "CA", "X", 1)]

for which, cls in (("base", AbstractPropertyMap), ("residue", AbstractResiduePropertyMap), ("atom", AbstractAtomPropertyMap)):
    for di, pairs in enumerate(PROP_DICTS):
        d = dict(pairs)
        pmap = cls(d, list(d.keys()), [(k, v) for k, v in d.items()])
        for key in PROP_KEYS:
            cases["propmap"].append({
                "cls": which, "dict": [[jsonable(k), jsonable(v)] for k, v in pairs], "key": jsonable(key),
                "contains": guard(lambda key=key, pmap=pmap: key in pmap),
                "getitem": guard(lambda key=key, pmap=pmap: pmap[key]),
                "len": len(pmap),
                "keys": [jsonable(k) for k in pmap.keys()],
                "iter": [[jsonable(k), jsonable(v)] for k, v in iter(pmap)],
            })

# ---------------------------------------------------------------- HSExposure and ExposureCN
HSE_SHAPES = [
    dict(nchains=1, nres=8, drop=0.0, hetero=False),
    dict(nchains=1, nres=12, drop=0.0, hetero=True),
    dict(nchains=2, nres=6, drop=0.0, hetero=False),
    dict(nchains=2, nres=10, drop=0.15, hetero=True),
    dict(nchains=1, nres=5, drop=0.35, hetero=False),
    dict(nchains=3, nres=4, drop=0.0, hetero=True),
    dict(nchains=1, nres=2, drop=0.0, hetero=False),
    dict(nchains=1, nres=1, drop=0.0, hetero=False),
]
for shape in HSE_SHAPES:
    for radius, offset in ((12, 0), (12, 1), (8, 0), (25, 2), (4, 0), (12, 3)):
        text = gen_protein(rnd, jitter=0.3, **shape)
        for kind, cls in (("CA", HSExposureCA), ("CB", HSExposureCB), ("CN", ExposureCN)):
            s = parse(text)
            model = s[0]
            case = {"text": text, "kind": kind, "radius": radius, "offset": offset}
            with warnings.catch_warnings(record=True) as w:
                warnings.simplefilter("always")
                try:
                    hse = cls(model, radius, offset)
                    case["result"] = enc_map(hse)
                    case["xtra"] = enc_xtra(s)
                    if kind != "CN":
                        case["ca_cb"] = [[jsonable(ca.get_array().tolist()), jsonable(cb.get_array().tolist())]
                                         for ca, cb in hse.ca_cb_list]
                    if kind == "CA":
                        with tempfile.TemporaryDirectory() as tmp:
                            path = os.path.join(tmp, "hs_exp.py")
                            hse.pcb_vectors_pymol(path)
                            if os.path.exists(path):
                                with open(path) as fh:
                                    case["pymol"] = fh.read()
                            else:
                                case["pymol"] = None
                except Exception as e:  # noqa: BLE001
                    case["exc"] = {"type": tname(e), "msg": emsg(e)}
                case["warnings"] = [str(x.message) for x in w]
            cases["hse"].append(case)

# A negative offset, which upstream asserts against.
for kind, cls in (("CA", HSExposureCA), ("CB", HSExposureCB), ("CN", ExposureCN)):
    text = gen_protein(rnd, nres=4)
    s = parse(text)
    cases["hse"].append({"text": text, "kind": kind, "radius": 12, "offset": -1, "warnings": [],
                         **guard(lambda cls=cls, s=s: enc_map(cls(s[0], 12, -1)))})

# ---------------------------------------------------------------- qcp and QCPSuperimposer
def centred(rows):
    a = np.array(rows, dtype=np.float64)
    return a - np.mean(a, axis=0)


QCP_SETS = []
for _ in range(60):
    n = rnd.choice([3, 4, 5, 8, 12])
    a = [[rnd.uniform(-20, 20) for _ in range(3)] for _ in range(n)]
    how = rnd.choice(["same", "rotated", "noisy", "random", "flat"])
    if how == "same":
        b = [list(row) for row in a]
    elif how == "rotated":
        t = rnd.uniform(0, math.pi)
        rot = np.array([[math.cos(t), -math.sin(t), 0], [math.sin(t), math.cos(t), 0], [0, 0, 1]])
        b = (np.array(a) @ rot + np.array([rnd.uniform(-5, 5) for _ in range(3)])).tolist()
    elif how == "noisy":
        b = [[v + rnd.uniform(-1, 1) for v in row] for row in a]
    elif how == "flat":
        a = [[row[0], row[1], 0.0] for row in a]
        b = [[row[1], row[0], 0.0] for row in a]
    else:
        b = [[rnd.uniform(-20, 20) for _ in range(3)] for _ in range(n)]
    QCP_SETS.append((a, b))

# Degenerate sets, which take the branches where an eigenvector column comes out too small.
QCP_SETS += [([[0.0, 0.0, 0.0]] * 4, [[0.0, 0.0, 0.0]] * 4),
             ([[1.0, 0.0, 0.0], [2.0, 0.0, 0.0], [3.0, 0.0, 0.0]], [[1.0, 0.0, 0.0], [2.0, 0.0, 0.0], [3.0, 0.0, 0.0]]),
             ([[1.0, 1.0, 1.0], [1.0, 1.0, 1.0]], [[1.0, 1.0, 1.0], [-1.0, -1.0, -1.0]]),
             ([[5.0, 0.0, 0.0], [-5.0, 0.0, 0.0]], [[0.0, 5.0, 0.0], [0.0, -5.0, 0.0]])]

for a, b in QCP_SETS:
    cases["qcp"].append({"fn": "qcp", "a": a, "b": b,
                         **guard(lambda a=a, b=b: qcp(centred(a), centred(b), len(a)), catch_stdout=True)})

#: Sequences of calls on one superimposer, which is what tells its guards apart.
QCP_FLOWS = [["set", "run", "get_rms", "get_rotran", "get_transformed", "get_init_rms"],
             ["run"], ["get_rms"], ["get_rotran"], ["get_transformed"], ["get_init_rms"],
             ["set", "get_rms"], ["set", "get_transformed"], ["set", "run", "apply"],
             ["set", "run", "set", "run", "get_rms"]]
for flow in QCP_FLOWS:
    a, b = QCP_SETS[0]
    sup = QCPSuperimposer()
    steps = []
    for step in flow:
        if step == "set":
            steps.append(guard(lambda sup=sup, a=a, b=b: sup.set(np.array(a), np.array(b))))
        elif step == "run":
            steps.append(guard(sup.run, catch_stdout=True))
        elif step == "apply":
            s = parse(gen_protein(rnd, nres=3))
            steps.append(guard(lambda sup=sup, s=s: sup.apply(list(s.get_atoms()))))
        else:
            steps.append(guard(getattr(sup, step)))
    cases["qcp"].append({"fn": "flow", "flow": flow, "a": a, "b": b, "steps": steps})

# Shapes that are refused, and the atom-driven path.
for a, b in (([[1.0, 2.0, 3.0]], [[1.0, 2.0, 3.0], [4.0, 5.0, 6.0]]),
             ([[1.0, 2.0], [3.0, 4.0]], [[1.0, 2.0], [3.0, 4.0]]),
             ([[1.0, 2.0, 3.0, 4.0]], [[1.0, 2.0, 3.0, 4.0]]),
             ([], [])):
    sup = QCPSuperimposer()
    cases["qcp"].append({"fn": "flow", "flow": ["set"], "a": a, "b": b,
                         "steps": [guard(lambda sup=sup, a=a, b=b: sup.set(np.array(a), np.array(b)))]})

for nres, nmove in ((4, 4), (4, 3), (1, 1)):
    text = gen_protein(rnd, nres=nres)
    s1, s2 = parse(text), parse(text)
    fixed = list(s1.get_atoms())
    moving = list(s2.get_atoms())[:len(list(s2.get_atoms())) if nres == nmove else -1]
    sup = QCPSuperimposer()
    case = {"fn": "atoms", "text": text, "nmove": len(moving),
            "set_atoms": guard(lambda sup=sup, fixed=fixed, moving=moving: sup.set_atoms(fixed, moving), catch_stdout=True)}
    case["rms"] = guard(lambda sup=sup: sup.rms)
    case["apply"] = guard(lambda sup=sup, moving=moving: [jsonable(a.coord.tolist()) for a in moving] if sup.apply(moving) is None else None)
    cases["qcp"].append(case)

# ---------------------------------------------------------------- Dice
for i in range(40):
    text = gen_pdb(rnd, False, box=rnd.choice([8, 25])) if i % 2 else gen_protein(rnd, nchains=2, nres=6, hetero=True, start=rnd.choice([1, 5, -2]))
    s = parse(text)
    chain_id = rnd.choice(["A", "B", "C", "Z", " "])
    start, end = sorted((rnd.choice([-5, 1, 2, 5, 9990]), rnd.choice([1, 3, 7, 12, 9999])))
    model_id = rnd.choice([0, 0, 1])
    sel = ChainSelector(chain_id, start, end, model_id)
    answers = []
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        for m in s:
            answers.append(["M", jsonable(m.get_full_id()), jsonable(sel.accept_model(m))])
            for c in m:
                answers.append(["C", jsonable(c.get_full_id()), jsonable(sel.accept_chain(c))])
                for r in c:
                    answers.append(["R", jsonable(r.get_full_id()), jsonable(sel.accept_residue(r))])
                    for at in r:
                        answers.append(["A", jsonable(at.get_full_id()), jsonable(sel.accept_atom(at))])
        accept_warnings = [str(x.message) for x in w]
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "out.pdb")
            def do_extract(s=s, chain_id=chain_id, start=start, end=end, path=path):
                extract(s, chain_id, start, end, path)
                with open(path) as fh:
                    return fh.read()

            out = guard(do_extract)
        extract_warnings = [str(x.message) for x in w]
    cases["dice"].append({"text": text, "chain": chain_id, "start": start, "end": end, "model": model_id,
                          "answers": answers, "accept_warnings": accept_warnings,
                          "extract": out, "extract_warnings": extract_warnings})

# ---------------------------------------------------------------- StructureAlignment
def msa_of(a, b):
    """A two-row MultipleSeqAlignment of two gapped strings."""
    return MultipleSeqAlignment([SeqRecord(Seq(a), id="one"), SeqRecord(Seq(b), id="two")])


SALIGN = [
    # (text1, text2, how the alignment is supplied)
    (dict(nres=6), dict(nres=6), "auto"),
    (dict(nres=6), dict(nres=4), "auto"),
    (dict(nres=8, hetero=True), dict(nres=8, hetero=True), "auto"),
    (dict(nres=5), dict(nres=5), "given"),
    (dict(nres=5), dict(nres=5), "given-gaps"),
    (dict(nres=5), dict(nres=5), "given-wrong"),
    (dict(nres=5), dict(nres=5), "alignment-object"),
    (dict(nres=5), dict(nres=5), "both"),
    (dict(nres=5), dict(nres=5), "no-models"),
    (dict(nres=5), dict(nres=5), "aligner"),
    (dict(nres=5), dict(nres=5), "bad-aligner"),
    (dict(nres=5), dict(nres=5), "bad-alignment"),
    (dict(nres=3, drop=0.4), dict(nres=3, drop=0.4), "auto"),
]
for shape1, shape2, how in SALIGN:
    t1 = gen_protein(rnd, jitter=0.2, **shape1)
    t2 = gen_protein(rnd, jitter=0.2, **shape2)
    s1, s2 = parse(t1), parse(t2)
    m1, m2 = s1[0], s2[0]

    def letters(model):
        from Bio.Data import PDBData
        from Bio.PDB import Selection
        from Bio.PDB.Polypeptide import is_aa
        from Bio.PDB.Residue import Residue as R
        return "".join(PDBData.protein_letters_3to1_extended.get(r.get_resname(), "X")
                       for r in Selection.unfold_entities(model, "R") if isinstance(r, R) and is_aa(r))

    kwargs = {"m1": m1, "m2": m2}
    given = None
    if how == "given":
        given = msa_of(letters(m1), letters(m2))
    elif how == "given-gaps":
        given = msa_of(letters(m1) + "--", "--" + letters(m2))
    elif how == "given-wrong":
        given = msa_of("W" * len(letters(m1)), letters(m2))
    elif how == "alignment-object":
        given = PairwiseAligner("blastp").align(Seq(letters(m1)), Seq(letters(m2)))[0]
    elif how == "both":
        given = msa_of(letters(m1), letters(m2))
        kwargs["aligner"] = PairwiseAligner("blastp")
    elif how == "no-models":
        kwargs = {"m1": None, "m2": m2}
    elif how == "aligner":
        kwargs["aligner"] = PairwiseAligner("blastp")
    elif how == "bad-aligner":
        kwargs["aligner"] = "blastp"
    elif how == "bad-alignment":
        given = "ACGT"
    if given is None:
        enc_given = None
    elif isinstance(given, MultipleSeqAlignment):
        enc_given = {"kind": "msa", "rows": [str(r.seq) for r in given]}
    elif isinstance(given, str):
        enc_given = {"kind": "str", "rows": [given]}
    else:
        # An Alignment, which the test rebuilds by aligning the same two sequences the same way.
        enc_given = {"kind": "pairwise", "rows": [letters(m1), letters(m2)], "aligned": [given[0], given[1]]}
    case = {"text1": t1, "text2": t2, "how": how, "given": enc_given}
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            sa = StructureAlignment(given, **kwargs)
            case["duos"] = [[None if r is None else jsonable(r.get_full_id()) for r in duo] for duo in sa.duos]
            maps = sa.get_maps()
            case["maps"] = [sorted([jsonable(k.get_full_id()), None if v is None else jsonable(v.get_full_id())]
                                   for k, v in m.items()) for m in maps]
            case["iter"] = [[None if r is None else jsonable(r.get_full_id()) for r in duo] for duo in sa.get_iterator()]
        except Exception as e:  # noqa: BLE001
            case["exc"] = {"type": tname(e), "msg": emsg(e)}
        case["warnings"] = [str(x.message) for x in w]
    cases["salign"].append(case)

import Bio
out = {"biopython": Bio.__version__, "cases": cases}
with open(OUT, "w") as fh:
    json.dump(out, fh, sort_keys=True)
print({k: len(v) for k, v in cases.items()}, "->", os.path.relpath(OUT), f"{os.path.getsize(OUT) // 1024} kB")
