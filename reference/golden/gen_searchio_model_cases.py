"""Golden cases for the Bio.SearchIO object model -> packages/searchio/test/golden/model.json

QueryResult, Hit, HSP and HSPFragment are containers with a great many small rules: what is kept in step between
a hit and its HSPs, which properties answer for one fragment and which for all, what slicing carries over, what
each prints. A case here is a short program — make these objects, do these things to them — and after every
step what Biopython answered: a value, or an exception with its message, and any warning.

The same programs are run by the TypeScript tests, step for step. Most are written by hand, one for each thing
the classes do; the rest are random, because the rules interact and nobody thinks of every order to do things in.

A step is a list: ["frag", name, {...}], ["hsp", name, [fragments], output_index], ["hit", name, [hsps], id,
query_id], ["qr", name, [hits], id], ["set", object, attribute, value], ["get", object, attribute], ["call",
object, method, [arguments], store-as], ["item", object, key, store-as], ["setitem", object, key, value],
["delitem", object, key], and ["len" | "str" | "repr" | "iter" | "bool", object], ["in", object, key].
A value is JSON, with {"ref": name} for an object made earlier, {"slice": [start, stop, step]} for a slice,
{"fn": name} for one of the functions below, {"rec": text} for a SeqRecord and {"tuple": [...]} for a tuple.
"""
import json, os, random, warnings
import Bio
from Bio.Align import MultipleSeqAlignment
from Bio.SearchIO import HSP, HSPFragment, Hit, QueryResult
from Bio.Seq import Seq
from Bio.SeqFeature import SeqFeature, SimpleLocation
from Bio.SeqRecord import SeqRecord

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "packages", "searchio", "test", "golden", "model.json")

# The functions a step may pass: the same few, by the same names, on both sides.
FUNCTIONS = {
    "true": lambda x: True,
    "false": lambda x: False,
    "len_gt1": lambda x: len(x) > 1,
    "id": lambda x: x.id,
    "neg_len": lambda x: -len(x),
    "evalue": lambda x: x.evalue,
    "evalue_small": lambda x: getattr(x, "evalue", 1) < 0.01,
    "output_index": lambda x: x.output_index,
    "identity": lambda x: x,
    "first_fragment": lambda x: x[:1],
    "aln_span": lambda x: x.aln_span,
    "tuple_key": lambda x: (len(x), x.id),
}

def value_of(env, v):
    if isinstance(v, dict):
        if "ref" in v: return env[v["ref"]]
        if "slice" in v: return slice(*v["slice"])
        if "fn" in v: return FUNCTIONS[v["fn"]]
        if "rec" in v: return SeqRecord(Seq(v["rec"]), id="given", name="given name", description="given description")
        if "tuple" in v: return tuple(value_of(env, x) for x in v["tuple"])
        if "feature" in v: return SeqFeature(SimpleLocation(*v["feature"]), type="misc")
        if "dict" in v: return {k: value_of(env, x) for k, x in v["dict"]}
    if isinstance(v, list):
        return [value_of(env, x) for x in v]
    return v

def enc(x):
    if x is None or isinstance(x, (bool, str)): return x
    if isinstance(x, int): return x
    if isinstance(x, float): return {"f": repr(x)}
    if isinstance(x, (QueryResult, Hit, HSP, HSPFragment)): return {"o": type(x).__name__, "repr": repr(x)}
    if isinstance(x, SeqRecord):
        return {"rec": repr(x), "features": [repr(f) for f in x.features], "annotations": [[k, enc(v)] for k, v in x.annotations.items()]}
    if isinstance(x, Seq): return {"seq": str(x)}
    if isinstance(x, SeqFeature): return {"feature": repr(x)}
    if isinstance(x, MultipleSeqAlignment):
        return {"msa": [[r.id, str(r.seq)] for r in x], "molecule_type": getattr(x, "molecule_type", None)}
    if isinstance(x, dict): return {"d": [[k, enc(v)] for k, v in x.items()]}
    if isinstance(x, (list, tuple)): return [enc(i) for i in x]
    if hasattr(x, "__next__") or hasattr(x, "__iter__"): return [enc(i) for i in x]
    raise TypeError(type(x))

class Hang(Exception):
    pass

def keep(env, name, result):
    """Store a result under a name, but never an object of one class under the name of another's: a program that
    then treats a fragment as a hit measures Python's duck typing, not the model."""
    if name is None or not isinstance(result, (QueryResult, Hit, HSP, HSPFragment)):
        return
    # f1 is a fragment's name, h1 an HSP's, t1 a hit's and q1 a query result's, whether or not one was ever made.
    named_for = {"f": HSPFragment, "h": HSP, "t": Hit, "q": QueryResult}.get(name[0]) if name[1:].isdigit() else None
    if (named_for is None or named_for is type(result)) and (name not in env or type(env[name]) is type(result)):
        env[name] = result

def step(env, op):
    kind = op[0]
    if kind == "frag":
        kwargs = {k: value_of(env, v) for k, v in op[2].items()}
        env[op[1]] = HSPFragment(**kwargs); return None
    if kind == "hsp":
        env[op[1]] = HSP([env[n] for n in op[2]], *op[3:]); return None
    if kind == "hit":
        env[op[1]] = Hit([env[n] for n in op[2]], *op[3:]); return None
    if kind == "qr":
        env[op[1]] = QueryResult([env[n] for n in op[2]], *op[3:]); return None
    obj = env[op[1]]
    if kind == "set":
        setattr(obj, op[2], value_of(env, op[3])); return None
    if kind == "get":
        return getattr(obj, op[2])
    if kind == "call":
        args = [value_of(env, a) for a in op[3]]
        # absorb, given a hit the QueryResult already holds, appends that hit's HSPs to the list it is walking,
        # and never comes back. It is recorded as that, and neither side runs it.
        if op[2] == "absorb" and isinstance(obj, QueryResult) and isinstance(args[0], Hit) and len(args[0]) > 0 \
                and any(h is args[0] for h in obj.hits):
            raise Hang()
        result = getattr(obj, op[2])(*args)
        if len(op) > 4:
            keep(env, op[4], result)
        return result
    if kind == "item":
        result = obj[value_of(env, op[2])]
        if len(op) > 3:
            keep(env, op[3], result)
        return result
    if kind == "setitem":
        obj[value_of(env, op[2])] = value_of(env, op[3]); return None
    if kind == "delitem":
        del obj[value_of(env, op[2])]; return None
    if kind == "len": return len(obj)
    if kind == "str": return str(obj)
    if kind == "repr": return repr(obj)
    if kind == "iter": return list(obj)
    if kind == "bool": return bool(obj)
    if kind == "in": return value_of(env, op[2]) in obj
    raise ValueError(kind)

# Which members of which class the programs reach: the checklist ticks a member only if a step exercised it.
USED = set()
DUNDER = {"len": "__len__", "str": "__str__", "repr": "__repr__", "iter": "__iter__", "bool": "__bool__", "in": "__contains__", "item": "__getitem__",
          "setitem": "__setitem__", "delitem": "__delitem__"}
MAKES = {"frag": "HSPFragment", "hsp": "HSP", "hit": "Hit", "qr": "QueryResult"}
def note(env, op, failed_for_want_of_it):
    if failed_for_want_of_it:
        return
    if op[0] in MAKES:
        USED.add(MAKES[op[0]] + ".__init__")
    elif op[1] in env:
        USED.add(type(env[op[1]]).__name__ + "." + (op[2] if op[0] in ("get", "set", "call") else DUNDER[op[0]]))

def run(program):
    env, results = {}, []
    for op in program:
        with warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter("always")
            try:
                if op[1] not in env and op[0] not in ("frag", "hsp", "hit", "qr"):
                    out = {"skip": True}        # an earlier step failed to make this object
                else:
                    out = {"v": enc(step(env, op))}
            except KeyError as e:
                if e.args and e.args[0] in ("f1", "f2", "f3", "h1", "h2", "h3", "t1", "t2", "t3", "q1", "q2") and op[0] in ("hsp", "hit", "qr"):
                    out = {"skip": True}
                else:
                    out = {"exc": {"type": "KeyError", "msg": str(e)}}
            except Hang:
                out = {"hang": True}
            except Exception as e:
                out = {"exc": {"type": type(e).__name__, "msg": str(e)}}
        if caught:
            out["warnings"] = [[w.category.__name__, str(w.message)] for w in caught]
        if "skip" not in out and "hang" not in out:
            note(env, op, out.get("exc", {}).get("type") == "AttributeError")
        results.append(out)
    return results

programs = []
def program(kind, steps):
    programs.append({"kind": kind, "steps": steps, "results": run(steps)})

FRAG_ATTRS = ["hit_id", "query_id", "hit_description", "query_description", "hit_features", "query_features", "hit_strand", "query_strand", "hit_frame", "query_frame",
              "hit_start", "hit_end", "query_start", "query_end", "hit_span", "query_span", "hit_range", "query_range", "aln_span", "aln", "aln_annotation", "hit", "query", "molecule_type"]
HSP_ATTRS = FRAG_ATTRS + ["output_index", "is_fragmented", "fragment", "fragments", "hit_inter_ranges", "query_inter_ranges", "hit_inter_spans", "query_inter_spans", "evalue", "bitscore"] + \
    [a + "_all" for a in ("hit", "query", "aln", "aln_annotation", "hit_features", "query_features", "hit_strand", "query_strand", "hit_frame", "query_frame", "hit_start", "query_start",
                          "hit_end", "query_end", "hit_span", "query_span", "hit_range", "query_range")]
HIT_ATTRS = ["id", "query_id", "description", "query_description", "id_all", "description_all", "hsps", "fragments", "attributes", "dbxrefs", "seq_len"]
QR_ATTRS = ["id", "description", "hits", "hit_keys", "items", "hsps", "fragments", "program", "target", "version", "seq_len"]
def look(name, attrs):
    return [["get", name, a] for a in attrs] + [["len", name], ["bool", name], ["repr", name], ["str", name], ["iter", name]]
def look_frag(name):
    return [["get", name, a] for a in FRAG_ATTRS] + [["len", name], ["repr", name], ["str", name]]

# ---------------------------------------------------------------------------------------------- fragments
program("fragment", [["frag", "f1", {}]] + look_frag("f1"))
program("fragment", [["frag", "f1", {"hit_id": "h", "query_id": "q", "hit": "ACGT-ACGT", "query": "ACGTTACGT", "molecule_type": "DNA"}]] + look_frag("f1"))
program("fragment", [["frag", "f1", {"hit_id": "h", "query_id": "q", "hit": "ACGT"}]] + look_frag("f1"))
program("fragment", [["frag", "f1", {"hit_id": "h", "query_id": "q", "query": "ACGT"}]] + look_frag("f1"))
program("fragment", [["frag", "f1", {"hit": "ACGT", "query": "ACG"}]])
program("fragment", [["frag", "f1", {"hit": 5}]])
program("fragment", [["frag", "f1", {"hit": "", "query": ""}]] + look_frag("f1"))
program("fragment", [["frag", "f1", {"hit_id": "h", "query_id": "q", "hit": {"rec": "ACGTAC"}, "query": {"rec": "ACGTAC"}, "molecule_type": "protein"}]] + look_frag("f1"))
LONG = "ACGTTGCA" * 12
for n in (66, 67, 68, 69, 70, 96):
    program("fragment", [["frag", "f1", {"hit_id": "h", "query_id": "q", "hit": LONG[:n], "query": LONG[:n]}], ["set", "f1", "aln_annotation", {"dict": [["similarity", ("|" * 96)[:n]]]}], ["str", "f1"],
                         ["set", "f1", "aln_annotation", {"dict": [["similarity", [1, 2]]]}], ["str", "f1"]])
SETS = [("hit_id", "newhit"), ("query_id", "newquery"), ("hit_description", "a described hit"), ("query_description", "q " * 60), ("hit_description", None), ("molecule_type", "RNA"),
        ("hit_strand", -1), ("hit_strand", 2), ("query_strand", 0), ("query_strand", "+"), ("hit_frame", -3), ("hit_frame", 4), ("query_frame", 0), ("query_frame", 1.5), ("hit_frame", None),
        ("hit_start", 5), ("hit_end", 3), ("hit_end", 50), ("hit_start", 60), ("query_start", 0), ("query_end", 0), ("query_start", "x"), ("hit_start", None), ("aln_span", 12),
        ("hit_features", [{"feature": [0, 3]}]), ("query_features", [{"feature": [1, 2]}, {"feature": [2, 4]}]), ("hit", "TTTT-TTTT"), ("query", "AAAAAAAAA"), ("hit", "TT"), ("hit", None),
        ("query", {"rec": "GGGGGGGGG"}), ("aln_annotation", {"dict": [["similarity", "||||.||||"], ["quality", [1, 2, 3, 4, 5, 6, 7, 8, 9]]]}), ("evalue", 1e-5), ("hit_span", 3), ("hit_range", 4), ("aln", 1)]
steps = [["frag", "f1", {"hit_id": "h", "query_id": "q", "hit": "ACGT-ACGT", "query": "ACGTTACGT"}]]
for attr, value in SETS:
    steps += [["set", "f1", attr, value], ["get", "f1", attr], ["repr", "f1"], ["str", "f1"], ["get", "f1", "hit"], ["get", "f1", "query"], ["get", "f1", "hit_strand"], ["get", "f1", "query_strand"]]
program("fragment", steps)
for frame in (-3, -1, 0, 2, None):
    program("fragment", [["frag", "f1", {}], ["set", "f1", "hit_frame", frame], ["get", "f1", "hit_strand"], ["set", "f1", "hit_frame", 1], ["get", "f1", "hit_strand"], ["set", "f1", "query_strand", -1],
                         ["set", "f1", "query_frame", 2], ["get", "f1", "query_strand"]])
SLICES = [0, 3, -1, 99, {"slice": [None, None, None]}, {"slice": [2, 6, None]}, {"slice": [None, 4, None]}, {"slice": [-3, None, None]}, {"slice": [None, None, 2]}, {"slice": [None, None, -1]}, {"slice": [5, 2, None]}]
steps = [["frag", "f1", {"hit_id": "h", "query_id": "q", "hit": "ACGT-ACGT", "query": "ACGTTACGT", "molecule_type": "DNA"}], ["set", "f1", "hit_start", 10], ["set", "f1", "hit_end", 18], ["set", "f1", "hit_strand", -1],
         ["set", "f1", "query_frame", 2], ["set", "f1", "hit_description", "desc"], ["set", "f1", "aln_annotation", {"dict": [["similarity", "||||.||||"], ["quality", [1, 2, 3, 4, 5, 6, 7, 8, 9]]]}],
         ["set", "f1", "hit_features", [{"feature": [0, 3]}]]]
for i, s in enumerate(SLICES):
    steps += [["item", "f1", s, f"g{i}"]] + look_frag(f"g{i}")
program("fragment", steps)
program("fragment", [["frag", "f1", {"hit_id": "h", "query_id": "q"}], ["item", "f1", {"slice": [0, 2, None]}], ["frag", "f2", {"hit": "ACGT"}], ["item", "f2", {"slice": [1, 3, None]}, "g"]] + look_frag("g"))

# ---------------------------------------------------------------------------------------------- HSPs
def frag(name, hit="ACGT-ACGT", query="ACGTTACGT", hid="h", qid="q", **more):
    out = [["frag", name, {"hit_id": hid, "query_id": qid, "hit": hit, "query": query, **more}]]
    return out
def placed(name, hs, he, qs, qe, strand=1, **kw):
    return frag(name, **kw) + [["set", name, "hit_start", hs], ["set", name, "hit_end", he], ["set", name, "query_start", qs], ["set", name, "query_end", qe], ["set", name, "hit_strand", strand], ["set", name, "query_strand", 1]]

program("hsp", [["hsp", "h1", []]])
program("hsp", frag("f1") + [["hsp", "h1", ["f1"]]] + look("h1", HSP_ATTRS))
program("hsp", frag("f1") + [["hsp", "h1", ["f1"], 7], ["set", "h1", "evalue", 1.5e-22], ["set", "h1", "bitscore", 312.4567], ["set", "h1", "ident_num", 9]] + look("h1", HSP_ATTRS))
program("hsp", placed("f1", 10, 19, 0, 9) + placed("f2", 40, 49, 9, 18) + placed("f3", 100, 109, 18, 27) + [["hsp", "h1", ["f1", "f2", "f3"]], ["set", "h1", "evalue", 0.5]] + look("h1", HSP_ATTRS))
program("hsp", placed("f1", 100, 109, 0, 9, -1) + placed("f2", 40, 49, 9, 18, -1) + placed("f3", 10, 19, 18, 27, -1) + [["hsp", "h1", ["f1", "f2", "f3"]]] + look("h1", HSP_ATTRS))
program("hsp", frag("f1") + frag("f2") + [["hsp", "h1", ["f1", "f2"]]] + look("h1", HSP_ATTRS))
program("hsp", placed("f1", 10, 19, 0, 9) + frag("f2") + [["hsp", "h1", ["f1", "f2"]]] + look("h1", HSP_ATTRS))
for attr, key in (("hid", "hit_id"), ("qid", "query_id")):
    program("hsp", frag("f1") + frag("f2", **{attr: "other"}) + [["hsp", "h1", ["f1", "f2"]]])
program("hsp", frag("f1") + frag("f2") + [["set", "f2", "hit_description", "other"], ["hsp", "h1", ["f1", "f2"]], ["set", "f2", "hit_description", "<unknown description>"], ["set", "f2", "query_description", "x"], ["hsp", "h1", ["f1", "f2"]]])
program("hsp", frag("f1") + frag("f2", molecule_type="DNA") + [["hsp", "h1", ["f1", "f2"]]])
steps = placed("f1", 10, 19, 0, 9) + placed("f2", 40, 49, 9, 18) + placed("f3", 100, 109, 18, 27) + frag("x1", hid="other") + frag("x2", qid="other") + frag("x3") + [["set", "x3", "hit_description", "d"]] + frag("x4") + [["set", "x4", "query_description", "d"]]
steps += [["hsp", "h1", ["f1", "f2", "f3"], 3], ["set", "h1", "evalue", 1e-3], ["set", "h1", "custom", "kept"]]
for i, s in enumerate([0, 2, -1, 3, -4, {"slice": [None, None, None]}, {"slice": [1, None, None]}, {"slice": [None, 1, None]}, {"slice": [None, None, -1]}, {"slice": [3, None, None]}]):
    steps += [["item", "h1", s, f"s{i}"], ["repr", f"s{i}"], ["get", f"s{i}", "evalue"], ["get", f"s{i}", "custom"], ["get", f"s{i}", "output_index"], ["get", f"s{i}", "hit_start"]]
for value in ("x1", "x2", "x3", "x4", "f1"):
    steps += [["setitem", "h1", 1, {"ref": value}], ["repr", "h1"], ["get", "h1", "fragments"]]
steps += [["setitem", "h1", 9, {"ref": "f1"}], ["setitem", "h1", 0, "notafragment"], ["in", "h1", {"ref": "f1"}], ["in", "h1", {"ref": "x1"}], ["in", "h1", 3], ["delitem", "h1", 0], ["len", "h1"], ["delitem", "h1", 5],
          ["delitem", "h1", -1], ["delitem", "h1", 0], ["len", "h1"], ["bool", "h1"], ["repr", "h1"], ["get", "h1", "hit_id"], ["str", "h1"]]
program("hsp", steps)
steps = frag("f1") + frag("f2") + [["hsp", "h1", ["f1", "f2"]]]
for attr, value in (("hit_id", "nh"), ("query_id", "nq"), ("hit_description", "hd"), ("query_description", "qd"), ("molecule_type", "protein"), ("hit_start", 5), ("fragment", 1), ("aln_span", 3), ("output_index", 4), ("hit_strand", 1)):
    steps += [["set", "h1", attr, value], ["get", "h1", attr], ["get", "f1", attr], ["get", "f2", attr], ["get", "f1", "hit"], ["repr", "h1"]]
program("hsp", steps)

# ---------------------------------------------------------------------------------------------- hits
def hsp(name, fname, hid="h", qid="q", evalue=None, index=-1, **kw):
    out = frag(fname, hid=hid, qid=qid, **kw) + [["hsp", name, [fname], index]]
    if evalue is not None:
        out += [["set", name, "evalue", evalue], ["set", name, "bitscore", 50.0 - index]]
    return out
program("hit", [["hit", "t1", []]] + look("t1", HIT_ATTRS))
program("hit", [["hit", "t1", [], "theid", "thequery"]] + look("t1", HIT_ATTRS) + [["set", "t1", "description", "d"], ["set", "t1", "query_description", "qd"], ["set", "t1", "seq_len", 1234], ["set", "t1", "dbxrefs", ["a:1", "b:2"]],
                                                                                 ["set", "t1", "attributes", {"dict": [["zeta", 1], ["alpha", "two"]]}]] + look("t1", HIT_ATTRS))
program("hit", hsp("h1", "f1", evalue=1e-30, index=0) + hsp("h2", "f2", evalue=0.002, index=1) + hsp("h3", "f3", evalue=3.0, index=2) + [["hit", "t1", ["h1", "h2", "h3"]], ["set", "t1", "seq_len", 4000]] + look("t1", HIT_ATTRS))
program("hit", hsp("h1", "f1") + [["hit", "t1", ["h1"], "declared", "declaredq"]] + look("t1", HIT_ATTRS))
for kw in ({"hid": "other"}, {"qid": "other"}):
    program("hit", hsp("h1", "f1") + hsp("h2", "f2", **kw) + [["hit", "t1", ["h1", "h2"]], ["hit", "t2", ["h1"]], ["call", "t2", "append", [{"ref": "h2"}]], ["len", "t2"]])
program("hit", hsp("h1", "f1") + hsp("h2", "f2") + [["set", "h2", "hit_description", "x"], ["hit", "t1", ["h1", "h2"]], ["hit", "t2", ["h1"]], ["call", "t2", "append", [{"ref": "h2"}]], ["set", "h2", "hit_description", "<unknown description>"],
                                                    ["set", "h2", "query_description", "y"], ["call", "t2", "append", [{"ref": "h2"}]], ["call", "t2", "append", ["nothsp"]], ["hit", "t3", ["h1", "x"]]])
steps = hsp("h1", "f1", evalue=1e-30, index=2) + hsp("h2", "f2", evalue=0.002, index=0) + hsp("h3", "f3", evalue=3.0, index=1) + hsp("x1", "g1", hid="other") + [["hit", "t1", ["h1", "h2", "h3"]], ["set", "t1", "seq_len", 77], ["set", "t1", "custom", [1]]]
for i, s in enumerate([0, -1, 3, {"slice": [None, None, None]}, {"slice": [1, None, None]}, {"slice": [None, None, -1]}, {"slice": [5, None, None]}]):
    steps += [["item", "t1", s, f"s{i}"], ["repr", f"s{i}"], ["get", f"s{i}", "seq_len"], ["get", f"s{i}", "custom"], ["get", f"s{i}", "id"], ["len", f"s{i}"]]
for fn in ("true", "false", "evalue_small", None):
    steps += [["call", "t1", "filter", [] if fn is None else [{"fn": fn}], "r"], ["repr", "r"], ["call", "t1", "map", [] if fn is None else [{"fn": "identity" if fn == "true" else "first_fragment"}], "m"], ["repr", "m"]]
steps += [["call", "t1", "index", [{"ref": "h2"}]], ["call", "t1", "index", [{"ref": "x1"}]], ["in", "t1", {"ref": "h2"}], ["in", "t1", {"ref": "x1"}],
          ["call", "t1", "sort", []], ["call", "t1", "sort", [{"fn": "evalue"}]], ["get", "t1", "hsps"], ["call", "t1", "sort", [{"fn": "evalue"}, True]], ["iter", "t1"],
          ["call", "t1", "sort", [{"fn": "output_index"}, False, False], "sorted"], ["iter", "sorted"], ["iter", "t1"], ["get", "sorted", "seq_len"],
          ["setitem", "t1", 0, {"ref": "x1"}], ["setitem", "t1", 0, {"ref": "h1"}], ["setitem", "t1", 8, {"ref": "h1"}], ["iter", "t1"], ["delitem", "t1", 1], ["iter", "t1"],
          ["call", "t1", "pop", []], ["call", "t1", "pop", [0]], ["call", "t1", "pop", [4]], ["iter", "t1"], ["call", "t1", "pop", []], ["call", "t1", "pop", []], ["str", "t1"], ["get", "t1", "id"], ["bool", "t1"]]
program("hit", steps)
steps = hsp("h1", "f1") + hsp("h2", "f2") + [["hit", "t1", ["h1", "h2"]]]
for attr, value in (("id", "ni"), ("query_id", "nq"), ("description", "nd"), ("query_description", "nqd"), ("hsps", []), ("id_all", []), ("fragments", [])):
    steps += [["set", "t1", attr, value], ["get", "t1", attr], ["get", "h1", "hit_id"], ["get", "h2", "query_id"], ["get", "f1", "hit_description"], ["get", "f2", "query_description"], ["get", "f1", "hit"], ["repr", "t1"]]
program("hit", steps)

# ---------------------------------------------------------------------------------------------- query results
def hit(name, n, hid, qid="q", start=0, desc=None):
    out = []
    names = []
    for i in range(n):
        out += hsp(f"{name}h{i}", f"{name}f{i}", hid=hid, qid=qid, evalue=10.0 ** -(start + i), index=start + i)
        names.append(f"{name}h{i}")
    out += [["hit", name, names]]
    if desc is not None:
        out += [["set", name, "description", desc]]
    return out
program("qresult", [["qr", "q1", []]] + look("q1", QR_ATTRS))
program("qresult", [["qr", "q1", [], "declared"], ["set", "q1", "description", "a query"], ["set", "q1", "seq_len", 300], ["set", "q1", "program", "blastn"], ["set", "q1", "version", "2.2.27+"], ["set", "q1", "target", "nt"]] + look("q1", QR_ATTRS))
program("qresult", hit("t1", 2, "hitA", start=3, desc="the first hit") + hit("t2", 1, "hitB", start=0, desc="x" * 70) + hit("t3", 3, "hitC", start=5) + [["qr", "q1", ["t1", "t2", "t3"]], ["set", "q1", "seq_len", 300], ["set", "q1", "description", "d" * 90]] + look("q1", QR_ATTRS))
many = []
for i in range(35):
    many += hit(f"m{i}", 1, f"hit{i:02d}", start=i)
program("qresult", many + [["qr", "q1", [f"m{i}" for i in range(35)]], ["str", "q1"], ["qr", "q2", [f"m{i}" for i in range(33)]], ["str", "q2"], ["qr", "q3", [f"m{i}" for i in range(31)]], ["str", "q3"]])
program("qresult", hit("t1", 1, "hitA") + hit("t2", 1, "hitA") + [["qr", "q1", ["t1", "t2"]], ["qr", "q2", ["t1"]], ["call", "q2", "append", [{"ref": "t2"}]], ["call", "q2", "absorb", [{"ref": "t2"}]], ["len", "q2"], ["get", "q2", "hsps"]])
program("qresult", hit("t1", 1, "hitA") + hit("t2", 1, "hitB", qid="other") + [["qr", "q1", ["t1", "t2"]], ["qr", "q2", ["t1"], "declared"], ["qr", "q3", ["t1"]], ["call", "q3", "append", [{"ref": "t2"}]],
                                                                             ["call", "q3", "absorb", [{"ref": "t2"}]], ["setitem", "q3", "k", {"ref": "t2"}], ["setitem", "q3", 5, {"ref": "t1"}], ["setitem", "q3", "k", "nothit"]])
program("qresult", hit("t1", 1, "hitA") + hit("t2", 1, "hitB") + [["set", "t2", "query_description", "different"], ["qr", "q1", ["t1", "t2"]]])
steps = hit("t1", 2, "hitA", start=3) + hit("t2", 1, "hitB", start=0) + hit("t3", 3, "hitC", start=5) + hit("t4", 1, "hitD", start=9) + hit("x1", 1, "hitX", qid="other") + [
    ["set", "t2", "_id_alt", ["altB1", "altB2"]], ["set", "t2", "_description_alt", ["alt desc"]], ["qr", "q1", ["t1", "t2", "t3"]], ["set", "q1", "program", "prog"], ["set", "q1", "custom", {"dict": [["k", 1]]}],
    ["get", "t2", "id_all"], ["get", "t2", "description_all"]]
for key in (0, 2, -1, 3, -4, "hitA", "hitB", "altB1", "altB2", "nope", {"ref": "t1"}, {"ref": "x1"}, 1.5, None):
    steps += [["item", "q1", key], ["in", "q1", key], ["call", "q1", "index", [key]]]
for i, s in enumerate([{"slice": [None, None, None]}, {"slice": [1, None, None]}, {"slice": [None, 1, None]}, {"slice": [None, None, -1]}, {"slice": [7, None, None]}]):
    steps += [["item", "q1", s, f"s{i}"], ["repr", f"s{i}"], ["get", f"s{i}", "program"], ["get", f"s{i}", "custom"], ["get", f"s{i}", "hit_keys"], ["in", f"s{i}", "altB1"], ["item", f"s{i}", "altB1"], ["in", f"s{i}", "hitA"]]
for fn in ("true", "false", "len_gt1", None):
    arg = [] if fn is None else [{"fn": fn}]
    steps += [["call", "q1", "hit_filter", arg, "r"], ["get", "r", "hit_keys"], ["get", "r", "program"]]
for fn in ("true", "false", "evalue_small", None):
    arg = [] if fn is None else [{"fn": fn}]
    steps += [["call", "q1", "hsp_filter", arg, "r"], ["get", "r", "hit_keys"], ["get", "r", "hsps"]]
steps += [["call", "q1", "hit_map", [], "copy"], ["get", "copy", "hit_keys"], ["call", "copy", "pop", []], ["len", "copy"], ["len", "q1"], ["item", "copy", 0, "copied"], ["set", "copied", "description", "changed in the copy"],
          ["get", "t1", "description"], ["get", "copied", "description"], ["in", "copy", {"ref": "t1"}], ["call", "q1", "hit_map", [{"fn": "identity"}], "copy2"], ["get", "copy2", "hits"],
          ["call", "q1", "hsp_map", [], "m"], ["get", "m", "hits"], ["call", "q1", "hsp_map", [{"fn": "first_fragment"}], "m2"], ["get", "m2", "hsps"],
          ["get", "q1", "hsps"], ["get", "q1", "fragments"],
          ["call", "q1", "sort", []], ["get", "q1", "hit_keys"], ["call", "q1", "sort", [None, True]], ["get", "q1", "hit_keys"], ["call", "q1", "sort", [{"fn": "id"}]], ["get", "q1", "hit_keys"],
          ["call", "q1", "sort", [{"fn": "neg_len"}]], ["get", "q1", "hit_keys"], ["call", "q1", "sort", [{"fn": "tuple_key"}, True]], ["get", "q1", "hit_keys"],
          ["call", "q1", "sort", [{"fn": "id"}, True, False], "sorted"], ["get", "sorted", "hit_keys"], ["get", "q1", "hit_keys"], ["get", "sorted", "program"], ["in", "q1", "altB1"],
          ["call", "q1", "append", [{"ref": "t4"}]], ["call", "q1", "append", [{"ref": "t4"}]], ["call", "q1", "append", [{"ref": "x1"}]], ["get", "q1", "hit_keys"],
          ["setitem", "q1", "hitB", {"ref": "t4"}], ["get", "q1", "items"], ["in", "q1", "altB1"], ["setitem", "q1", "hitB", {"ref": "t2"}], ["in", "q1", "altB1"], ["setitem", "q1", "altB1", {"ref": "t1"}], ["get", "q1", "items"],
          ["delitem", "q1", "nope"], ["delitem", "q1", "altB2"], ["get", "q1", "hit_keys"], ["delitem", "q1", 0], ["get", "q1", "hit_keys"], ["delitem", "q1", {"slice": [None, 1, None]}], ["get", "q1", "hit_keys"], ["delitem", "q1", 9],
          ["call", "q1", "pop", []], ["call", "q1", "pop", ["nope"]], ["call", "q1", "pop", ["nope", "fallback"]], ["call", "q1", "pop", ["nope", None]], ["call", "q1", "pop", [0]], ["get", "q1", "hit_keys"],
          ["call", "q1", "pop", []], ["call", "q1", "pop", []], ["call", "q1", "pop", []], ["call", "q1", "pop", []], ["call", "q1", "pop", ["x"]], ["str", "q1"], ["get", "q1", "id"], ["bool", "q1"]]
program("qresult", steps)
steps = hit("t1", 2, "hitA") + hit("t2", 1, "hitB") + [["set", "t2", "_id_alt", ["altB"]], ["qr", "q1", ["t1", "t2"]]]
for attr, value in (("id", "ni"), ("description", "nd"), ("hits", []), ("hit_keys", []), ("program", "p")):
    steps += [["set", "q1", attr, value], ["get", "q1", attr], ["get", "t1", "query_id"], ["get", "t2", "query_description"], ["get", "t1h0", "query_id"], ["get", "t1f1", "query_description"], ["get", "t1f0", "query"], ["repr", "q1"]]
steps += [["call", "q1", "pop", ["altB"]], ["get", "q1", "hit_keys"], ["in", "q1", "altB"], ["call", "q1", "iterhits", []], ["call", "q1", "iterhit_keys", []], ["call", "q1", "iteritems", []]]
program("qresult", steps)

# ---------------------------------------------------------------------------------------------- at random
rng = random.Random(20261128)
IDS = ["hitA", "hitB", "hitC"]
def random_program():
    steps, frags, hsps, hits, qrs = [], [], [], [], []
    for i in range(rng.randrange(3, 8)):
        hid, qid = rng.choice(IDS), rng.choice(["q", "q", "q", "q2"])
        n = rng.randrange(4, 9)
        seq = "".join(rng.choice("ACGT-") for _ in range(n))
        kwargs = {"hit_id": hid, "query_id": qid}
        if rng.random() < 0.8: kwargs["hit"] = seq
        if rng.random() < 0.8: kwargs["query"] = seq[::-1]
        name = f"f{i}"
        steps.append(["frag", name, kwargs]); frags.append(name)
        for attr in ("hit_start", "query_start"):
            if rng.random() < 0.6:
                start = rng.randrange(0, 50)
                steps += [["set", name, attr, start], ["set", name, attr.replace("start", "end"), start + rng.randrange(0, 12)]]
        if rng.random() < 0.4: steps.append(["set", name, rng.choice(["hit_strand", "query_strand"]), rng.choice([-1, 0, 1, None])])
        if rng.random() < 0.3: steps.append(["set", name, rng.choice(["hit_frame", "query_frame"]), rng.choice([-2, 0, 3, None])])
    for i in range(rng.randrange(2, 6)):
        name = f"h{i}"
        steps.append(["hsp", name, rng.sample(frags, rng.randrange(1, min(3, len(frags)) + 1)), rng.randrange(-1, 9)]); hsps.append(name)
        if rng.random() < 0.7: steps.append(["set", name, "evalue", rng.choice([1e-50, 0.001, 0.5, 4.0])])
        if rng.random() < 0.5: steps.append(["set", name, "bitscore", rng.choice([12.0, 345.678, 80.25])])
    for i in range(rng.randrange(1, 4)):
        name = f"t{i}"
        steps.append(["hit", name, rng.sample(hsps, rng.randrange(0, min(3, len(hsps)) + 1))] + ([rng.choice(IDS), "q"] if rng.random() < 0.3 else [])); hits.append(name)
        if rng.random() < 0.3: steps.append(["set", name, "_id_alt", [rng.choice(["alt1", "alt2", "hitB"])]])
    for i in range(rng.randrange(1, 3)):
        name = f"q{i + 1}"
        steps.append(["qr", name, rng.sample(hits, rng.randrange(0, len(hits) + 1))]); qrs.append(name)
    everything = [("frag", frags, FRAG_ATTRS), ("hsp", hsps, HSP_ATTRS), ("hit", hits, HIT_ATTRS), ("qr", qrs, QR_ATTRS)]
    slices = [{"slice": [None, None, None]}, {"slice": [1, None, None]}, {"slice": [None, 1, None]}, {"slice": [None, None, -1]}, {"slice": [None, None, 2]}]
    for _ in range(rng.randrange(25, 60)):
        kind, names, attrs = rng.choice(everything)
        name = rng.choice(names)
        r = rng.random()
        if r < 0.3:
            steps.append(["get", name, rng.choice(attrs)])
        elif r < 0.45:
            steps.append([rng.choice(["len", "str", "repr", "iter", "bool"]) if kind != "frag" else rng.choice(["len", "str", "repr"]), name])
        elif r < 0.6:
            key = rng.choice([0, 1, -1, 2] + slices + (IDS + ["alt1"] if kind == "qr" else []))
            steps.append(["item", name, key, rng.choice(names) if rng.random() < 0.3 else None])
        elif r < 0.75:
            attr = rng.choice(["id", "description", "query_id", "query_description"] if kind in ("hit", "qr") else ["hit_id", "query_id", "hit_description", "query_description", "molecule_type"])
            if kind == "qr" and attr.startswith("query_"): attr = attr[6:]
            steps.append(["set", name, attr, rng.choice(IDS + ["q", "q2", "a description", None])])
        elif kind == "qr":
            method, args = rng.choice([("append", [{"ref": rng.choice(hits)}]), ("absorb", [{"ref": rng.choice(hits)}]), ("pop", []), ("pop", [rng.choice(IDS + [0, 5])]), ("index", [rng.choice(IDS)]),
                                       ("sort", [{"fn": "id"}, rng.random() < 0.5]), ("sort", [None, True]), ("hit_filter", [{"fn": "len_gt1"}]), ("hsp_filter", [{"fn": "evalue_small"}]), ("hit_map", []), ("hsp_map", [])])
            steps.append(["call", name, method, args, rng.choice(names) if rng.random() < 0.3 else None])
        elif kind == "hit":
            method, args = rng.choice([("append", [{"ref": rng.choice(hsps)}]), ("pop", []), ("pop", [rng.choice([0, 3])]), ("index", [{"ref": rng.choice(hsps)}]), ("filter", [{"fn": "evalue_small"}]),
                                       ("map", [{"fn": "first_fragment"}]), ("sort", [{"fn": "output_index"}]), ("sort", [{"fn": "aln_span"}, True, False])])
            steps.append(["call", name, method, args, rng.choice(names) if rng.random() < 0.3 else None])
        elif kind == "hsp":
            steps.append(rng.choice([["setitem", name, 0, {"ref": rng.choice(frags)}], ["delitem", name, rng.choice([0, 1])], ["in", name, {"ref": rng.choice(frags)}]]))
        else:
            steps.append(["set", name, rng.choice(["hit", "query"]), rng.choice(["ACGT", "ACGTAC", None])])
    return steps
for _ in range(400):
    program("random", random_program())

os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump({"biopython": Bio.__version__, "used": sorted(USED), "programs": programs}, open(OUT, "w"), ensure_ascii=True, separators=(",", ":"))
import collections
n = sum(len(p["steps"]) for p in programs)
print(len(programs), "programs,", n, "steps", dict(collections.Counter(p["kind"] for p in programs)), "->", OUT)
print(collections.Counter((r.get("exc") or {}).get("type") for p in programs for r in p["results"]).most_common(12))
