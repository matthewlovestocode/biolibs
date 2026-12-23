"""Golden cases for Bio.codonalign (codon alignments and what they say about selection).

Seven groups, covering the module's whole surface:

* `seq`: `CodonSeq` -- its reading-frame table, codon indexing, both translations, `ungap`, `from_seq`,
  and the places where an odd length or an unknown codon raises.
* `codonlist`: `_get_codon_list`, the gap-aware codon split the counters work from.
* `dnds`: `cal_dn_ds` by all four methods, with other tables, other `k`, and every argument error.
* `aln`: `CodonAlignment` -- its text, its indexing, addition, conversion and `from_msa`.
* `matrix`: `get_dn_ds_matrix` and `get_dn_ds_tree`, which reach into Bio.Phylo.
* `build`: `build()` through each way of pairing protein to nucleotide, including mismatches that warn,
  a frameshift that has to be found, and the argument errors.
* `mk`: `mktest`, whose Prim step depends on set iteration order.
* `regex`: `_get_aa_regex` and `_codons2re`, recorded as sorted letters per position, since the patterns
  themselves are built from Python sets and come out in a different order every run.

Every case is evaluated under several hash seeds and kept only where they all agree, as
gen_analysis_cases.py does, because the patterns and the Prim step both go through sets.

-> packages/codonalign/test/golden/codonalign.json
"""
import contextlib, io, json, math, os, random, subprocess, sys, warnings
from Bio import BiopythonExperimentalWarning
warnings.simplefilter("ignore", BiopythonExperimentalWarning)
from Bio.Align import MultipleSeqAlignment
from Bio.codonalign import build
from Bio.codonalign.codonalignment import CodonAlignment, mktest
from Bio.codonalign.codonseq import CodonSeq, _get_codon_list, cal_dn_ds
from Bio.codonalign.__init__ import _codons2re, _get_aa_regex
from Bio.Data import CodonTable
from Bio.Seq import Seq
from Bio.SeqRecord import SeqRecord

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "packages", "codonalign", "test", "golden", "codonalign.json")


def tname(e):
    """The exception name a port raises: JavaScript answers a missing attribute with its own TypeError."""
    return "TypeError" if type(e).__name__ == "AttributeError" else type(e).__name__


def emsg(e):
    """The message to compare, or None where the wording is the interpreter's own."""
    if type(e).__name__ == "AttributeError":
        return None
    if isinstance(e, KeyError) and e.args:
        return str(e.args[0])
    return str(e)


def tag(v):
    """A number with its Python kind, so that `3` and `3.0` stay apart in JSON."""
    if isinstance(v, bool):
        return ["i", int(v)]
    if isinstance(v, int):
        return ["i", v]
    if isinstance(v, float):
        return ["f", None if math.isnan(v) else v]
    return ["s", str(v)]


def enc_seq(seq):
    """A CodonSeq as text, reading-frame table and gap character."""
    return {"str": str(seq), "rf": [tag(v) for v in seq.rf_table], "gap": seq.gap_char}


def enc_rec(rec):
    """One row of a codon alignment."""
    return {"id": rec.id, "seq": enc_seq(rec.seq)}


def enc_aln(aln):
    """A codon alignment as its text and its rows."""
    return {"str": str(aln), "rows": [enc_rec(r) for r in aln], "len": aln.get_alignment_length(), "codons": aln.get_aln_length()}


def enc_matrix(m):
    """A distance matrix, as the phylo tests encode one."""
    return {"names": list(m.names), "matrix": [[tag(v) for v in row] for row in m.matrix]}


def guard(fn):
    """Run `fn`, recording its value or the exception, with any warnings and anything it printed.

    `build` prints the offending id and calls `exit(1)` when a protein is missing from `corr_dict`, so both
    the line and the SystemExit are part of what a port has to answer for -- and the line has to be kept out
    of this script's own output, which is the JSON.
    """
    buf = io.StringIO()
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        warnings.simplefilter("ignore", BiopythonExperimentalWarning)
        try:
            with contextlib.redirect_stdout(buf):
                out = {"value": fn()}
        except BaseException as e:  # noqa: BLE001 - the exception is the measurement
            out = {"exc": {"type": tname(e), "msg": emsg(e)}}
    out["warnings"] = [{"category": w.category.__name__, "message": str(w.message)} for w in caught]
    if buf.getvalue():
        out["stdout"] = buf.getvalue()
    return out


def table_of(tid):
    """The genetic code a case asks for."""
    return None if tid is None else CodonTable.generic_by_id[tid]


def seq_of(spec):
    """A CodonSeq from a case's spec, which may name a reading-frame table."""
    if spec.get("rf") is None:
        return CodonSeq(spec["data"], *( [spec["gap"]] if "gap" in spec else [] ))
    return CodonSeq(spec["data"], spec.get("gap", "-"), spec["rf"])


def aln_of(spec):
    """A CodonAlignment from a list of (id, data, rf) specs."""
    return CodonAlignment([SeqRecord(seq_of(s), id=s["id"]) for s in spec])


def msa_of(spec):
    """A plain protein or nucleotide alignment."""
    return MultipleSeqAlignment([SeqRecord(Seq(s["data"]), id=s["id"]) for s in spec])


def recs_of(spec):
    """Plain nucleotide records."""
    return [SeqRecord(Seq(s["data"]), id=s["id"]) for s in spec]


def run(case):
    """Evaluate one case, by kind."""
    k = case["kind"]
    if k == "seq":
        def go():
            seq = seq_of(case["seq"])
            op = case["op"]
            if op == "new":
                return enc_seq(seq)
            if op == "get_codon":
                got = seq.get_codon(case["index"] if not isinstance(case["index"], dict) else slice(case["index"].get("start"), case["index"].get("stop"), case["index"].get("step")))
                return {"str": str(got), "codonseq": isinstance(got, CodonSeq)}
            if op == "codon_num":
                return seq.get_codon_num()
            if op == "translate":
                return seq.translate(table_of(case.get("table")), case.get("stop", "*"), case.get("rf_table"), case.get("ungap", True))
            if op == "full_translate":
                return seq.full_translate(table_of(case.get("table")), case.get("stop", "*"))
            if op == "full_rf_table":
                return [tag(v) for v in seq.get_full_rf_table()]
            if op == "to_seq":
                return str(seq.toSeq())
            if op == "ungap":
                return enc_seq(seq.ungap(case.get("gap", "-")))
            if op == "from_seq":
                return enc_seq(CodonSeq.from_seq(Seq(case["seq"]["data"]), case.get("rf_table")))
            raise AssertionError(op)
        return guard(go)
    if k == "codonlist":
        return guard(lambda: [str(c) for c in _get_codon_list(seq_of(case["seq"]))])
    if k == "dnds":
        def go():
            a, b = seq_of(case["a"]), seq_of(case["b"])
            if case.get("records"):
                a, b = SeqRecord(a, id="a"), SeqRecord(b, id="b")
            elif case.get("plain"):
                a, b = Seq(str(a)), Seq(str(b))
            kw = {}
            if case.get("k") is not None:
                kw["k"] = case["k"]
            if "cfreq" in case:
                kw["cfreq"] = case["cfreq"]
            dn, ds = cal_dn_ds(a, b, method=case["method"], codon_table=table_of(case.get("table")), **kw)
            return [dn, ds]
        return guard(go)
    if k == "aln":
        def go():
            op = case["op"]
            if op == "new":
                return enc_aln(aln_of(case["rows"]))
            if op == "from_msa":
                return enc_aln(CodonAlignment.from_msa(msa_of(case["rows"])))
            if op == "to_msa":
                return [{"id": r.id, "str": str(r.seq)} for r in aln_of(case["rows"]).toMultipleSeqAlignment()]
            if op == "getitem":
                idx = case["index"]
                if isinstance(idx, list):
                    idx = tuple(i if not isinstance(i, dict) else slice(i.get("start"), i.get("stop"), i.get("step")) for i in idx)
                elif isinstance(idx, dict):
                    idx = slice(idx.get("start"), idx.get("stop"), idx.get("step"))
                got = aln_of(case["rows"])[idx]
                if isinstance(got, CodonAlignment):
                    return {"aln": enc_aln(got)}
                if isinstance(got, MultipleSeqAlignment):
                    return {"msa": [{"id": r.id, "str": str(r.seq)} for r in got]}
                if isinstance(got, SeqRecord):
                    return {"rec": enc_rec(got)}
                return {"str": str(got)}
            if op == "add":
                left = aln_of(case["rows"])
                right = aln_of(case["other"]) if case.get("other_codon", True) else msa_of(case["other"])
                got = left + right
                return {"codon": isinstance(got, CodonAlignment), "rows": [{"id": r.id, "str": str(r.seq)} for r in got]}
            if op == "add_bad":
                return str(aln_of(case["rows"]) + case["other"])
            raise AssertionError(op)
        return guard(go)
    if k == "matrix":
        def go():
            aln = aln_of(case["rows"])
            if case["op"] == "matrix":
                dn, ds = aln.get_dn_ds_matrix(method=case["method"], codon_table=table_of(case.get("table")))
                return [enc_matrix(dn), enc_matrix(ds)]
            dn, ds = aln.get_dn_ds_tree(dn_ds_method=case["method"], tree_method=case["tree"], codon_table=table_of(case.get("table")))
            return [format(dn, "newick").strip(), format(ds, "newick").strip()]
        return guard(go)
    if k == "build":
        def go():
            pro = msa_of(case["pro"])
            if case.get("nucl_map"):
                nucl = {r.id: r for r in recs_of(case["nucl"])}
            elif case.get("nucl_iter"):
                nucl = iter(recs_of(case["nucl"]))
            elif case.get("nucl_bad"):
                nucl = case["nucl_bad"]
            else:
                nucl = recs_of(case["nucl"])
            kw = {}
            for name in ("gap_char", "unknown", "complete_protein", "anchor_len", "max_score"):
                if name in case:
                    kw[name] = case[name]
            if case.get("corr_dict") is not None:
                kw["corr_dict"] = case["corr_dict"]
            if case.get("corr_bad"):
                kw["corr_dict"] = case["corr_bad"]
            return enc_aln(build(pro, nucl, codon_table=table_of(case.get("table")), **kw))
        return guard(go)
    if k == "mk":
        return guard(lambda: mktest([aln_of(rows) for rows in case["alns"]], table_of(case.get("table")), case.get("alpha", 0.05)))
    if k == "regex":
        def go():
            if case["op"] == "codons2re":
                return sorted_classes(_codons2re(case["codons"]))
            table = table_of(case.get("table")) if case.get("table") is not None else CodonTable.generic_by_id[1]
            aa2re = _get_aa_regex(table, case.get("stop", "*"), case.get("unknown", "X"))
            return {aa: sorted_classes(re) for aa, re in sorted(aa2re.items())}
        return guard(go)
    raise AssertionError(k)


def sorted_classes(pattern):
    """A codon pattern as one sorted string of letters per position, which does not depend on set order."""
    out, in_class = [], False
    for ch in pattern:
        if ch == "[":
            in_class = True
            out.append("")
        elif ch == "]":
            in_class = False
        elif in_class:
            out[-1] += ch
        else:
            out.append(ch)
    return ["".join(sorted(p)) for p in out]


if os.environ.get("EVAL_CASES"):
    json.dump([run(c) for c in json.load(sys.stdin)], sys.stdout)
    sys.exit(0)

rnd = random.Random(4242)
SENSE = [a + b + c for a in "ACGT" for b in "ACGT" for c in "ACGT" if a + b + c not in ("TAA", "TAG", "TGA")]
coding = lambda n: "".join(rnd.choice(SENSE) for _ in range(n))


def mutate(s, rate):
    """A copy with each base changed at `rate`, stop codons turned back into CCC."""
    out = "".join(rnd.choice("ACGT") if rnd.random() < rate else c for c in s)
    return "".join(c if c not in ("TAA", "TAG", "TGA") else "CCC" for c in [out[i:i + 3] for i in range(0, len(out), 3)])


cases = []
S = lambda data, rf=None, gap=None, sid=None: {k: v for k, v in (("data", data), ("rf", rf), ("gap", gap), ("id", sid)) if v is not None}

# --- CodonSeq itself ------------------------------------------------------------------------------------
SEQS = [
    S("AAATTTGGGCCAAATTT", [0, 3, 6, 8, 11, 14]),
    S("AAATTTCCCGG-TGGGTTTAA", [0, 3, 6, 9, 11, 14, 17]),
    S("AAATTTCCCGGGAA-TTTTAA", [0, 3, 6, 9, 14, 17]),
    S("AAA------------TAA", [0, 3]),
    S("ATGAAACCCTTTGGG"),
    S("ATG---CCCTTT"),
    S("---------"),
    S(""),
    S("ATGAAA", gap="."),
    S("atgaaaccc"),
    S("ATGAAATT"),            # not a whole number of codons: the constructor raises
    S("ATGAAACCC", [0, 3, 6, 9, 12]),
    S("ATGAAACCC", []),
    S("ATGAAACCC", [1, 4, 7]),
    S("ATGNNNCCC"),
    S("ATGTAACCC"),
    S("AUGAAACCC"),
]
for spec in SEQS:
    cases.append({"kind": "seq", "op": "new", "seq": spec})
    cases.append({"kind": "seq", "op": "codon_num", "seq": spec})
    cases.append({"kind": "seq", "op": "full_rf_table", "seq": spec})
    cases.append({"kind": "seq", "op": "to_seq", "seq": spec})
    cases.append({"kind": "seq", "op": "translate", "seq": spec})
    cases.append({"kind": "seq", "op": "translate", "seq": spec, "table": 2})
    cases.append({"kind": "seq", "op": "translate", "seq": spec, "stop": "@"})
    cases.append({"kind": "seq", "op": "translate", "seq": spec, "ungap": False})
    cases.append({"kind": "seq", "op": "full_translate", "seq": spec})
    cases.append({"kind": "seq", "op": "full_translate", "seq": spec, "table": 11})
    cases.append({"kind": "seq", "op": "ungap", "seq": spec})
    cases.append({"kind": "seq", "op": "ungap", "seq": spec, "gap": "A"})
    cases.append({"kind": "seq", "op": "ungap", "seq": spec, "gap": "--"})
    cases.append({"kind": "seq", "op": "from_seq", "seq": spec})
    cases.append({"kind": "codonlist", "seq": spec})
    for index in (0, 1, -1, 2, 10, {"start": 0, "stop": 2}, {"start": 1}, {"step": -1}, {"start": 0, "stop": 3, "step": 2}):
        cases.append({"kind": "seq", "op": "get_codon", "seq": spec, "index": index})
cases.append({"kind": "seq", "op": "from_seq", "seq": S("ATGAAACCC"), "rf_table": [0, 4]})
cases.append({"kind": "seq", "op": "translate", "seq": S("ATGAAACCC"), "rf_table": [0, 3, 6]})
cases.append({"kind": "seq", "op": "translate", "seq": S("ATG---AAA"), "rf_table": [0, 3, 6], "ungap": False})
cases.append({"kind": "seq", "op": "translate", "seq": S("ATGAAACCC"), "rf_table": []})

# --- cal_dn_ds ------------------------------------------------------------------------------------------
for ncod in (4, 8, 20):
    for rate in (0.0, 0.1, 0.3, 0.6):
        a = coding(ncod)
        b = mutate(a, rate)
        for method in ("NG86", "LWL85"):
            cases.append({"kind": "dnds", "method": method, "a": S(a), "b": S(b)})
        cases.append({"kind": "dnds", "method": "NG86", "a": S(a), "b": S(b), "k": 2.0})
        cases.append({"kind": "dnds", "method": "NG86", "a": S(a), "b": S(b), "table": 2})
        cases.append({"kind": "dnds", "method": "NG86", "a": S(a), "b": S(b), "records": True})
for ncod, rate in ((40, 0.05), (40, 0.15), (60, 0.1)):
    a = coding(ncod)
    b = mutate(a, rate)
    cases.append({"kind": "dnds", "method": "YN00", "a": S(a), "b": S(b)})
    cases.append({"kind": "dnds", "method": "YN00", "a": S(a), "b": S(b), "table": 2})
for ncod, rate in ((5, 0.1), (8, 0.2)):
    a = coding(ncod)
    b = mutate(a, rate)
    cases.append({"kind": "dnds", "method": "ML", "a": S(a), "b": S(b)})
    cases.append({"kind": "dnds", "method": "ML", "a": S(a), "b": S(b), "cfreq": "F1x4"})
    cases.append({"kind": "dnds", "method": "ML", "a": S(a), "b": S(b), "cfreq": "F61"})
    cases.append({"kind": "dnds", "method": "ML", "a": S(a), "b": S(b), "cfreq": "nonsense"})
pa, pb = coding(6), coding(6)
cases += [
    {"kind": "dnds", "method": "bogus", "a": S(pa), "b": S(pb)},
    {"kind": "dnds", "method": "NG86", "a": S(pa), "b": S(pb), "cfreq": "F3x4"},
    {"kind": "dnds", "method": "NG86", "a": S(pa), "b": S(pb), "plain": True},
    {"kind": "dnds", "method": "NG86", "a": S("ATG---AAACCC"), "b": S("ATGAAACCCTTT")},
    {"kind": "dnds", "method": "NG86", "a": S("ATG---AAACCC"), "b": S("ATGAAA---CCC")},
    {"kind": "dnds", "method": "NG86", "a": S("ATGAAA"), "b": S("ATGAAACCC")},
    {"kind": "dnds", "method": "NG86", "a": S("ATGNNN"), "b": S("ATGAAA")},
    {"kind": "dnds", "method": "NG86", "a": S("ATGTAA"), "b": S("ATGAAA")},
    {"kind": "dnds", "method": "LWL85", "a": S("ATGTAA"), "b": S("ATGAAA")},
    {"kind": "dnds", "method": "NG86", "a": S("ATGAAA"), "b": S("ATGAAA")},
    {"kind": "dnds", "method": "YN00", "a": S("ATGAAA"), "b": S("ATGAAG")},
    {"kind": "dnds", "method": "NG86", "a": S("AUGAAA"), "b": S("AUGAAG")},
]

# --- CodonAlignment -------------------------------------------------------------------------------------
ROWS = [S("AAAACGTCG", sid="Alpha"), S("AAA---TCG", sid="Beta"), S("AAAAGGTGG", sid="Gamma")]
BAD_ROWS = [S("AAAACGTC", sid="Alpha")]
cases += [
    {"kind": "aln", "op": "new", "rows": ROWS},
    {"kind": "aln", "op": "new", "rows": ROWS[:1]},
    {"kind": "aln", "op": "new", "rows": []},
    {"kind": "aln", "op": "new", "rows": BAD_ROWS},
    {"kind": "aln", "op": "from_msa", "rows": [S("AAAACGTCG", sid="a"), S("AAA---TCG", sid="b")]},
    {"kind": "aln", "op": "from_msa", "rows": [S("AAAACGTC", sid="a")]},
    {"kind": "aln", "op": "to_msa", "rows": ROWS},
    {"kind": "aln", "op": "add", "rows": ROWS, "other": ROWS},
    {"kind": "aln", "op": "add", "rows": ROWS, "other": ROWS[:2]},
    {"kind": "aln", "op": "add", "rows": ROWS, "other": [S("AAA", sid="x"), S("TTT", sid="y"), S("GGG", sid="z")]},
    {"kind": "aln", "op": "add", "rows": ROWS, "other": [{"data": "AAA", "id": "x"}, {"data": "TTT", "id": "y"}, {"data": "GGG", "id": "z"}], "other_codon": False},
    {"kind": "aln", "op": "add_bad", "rows": ROWS, "other": "AAA"},
]
for index in (0, 2, -1, 5, {"start": 0, "stop": 2}, {"start": 1}, {"step": -1}, [0, 1], [0, {"start": 0, "stop": 3}], [{"start": 0, "stop": 2}, 1], [{"start": 0, "stop": 2}, {"start": 0, "stop": 3}]):
    cases.append({"kind": "aln", "op": "getitem", "rows": ROWS, "index": index})

# --- matrices and trees ---------------------------------------------------------------------------------
for n in (2, 3, 4):
    base = coding(6)
    rows = [S(mutate(base, 0.05 * (i + 1)), sid="s%d" % i) for i in range(n)]
    cases.append({"kind": "matrix", "op": "matrix", "method": "NG86", "rows": rows})
    cases.append({"kind": "matrix", "op": "matrix", "method": "LWL85", "rows": rows})
    cases.append({"kind": "matrix", "op": "matrix", "method": "NG86", "rows": rows, "table": 2})
    if n >= 3:
        cases.append({"kind": "matrix", "op": "tree", "method": "NG86", "tree": "UPGMA", "rows": rows})
        cases.append({"kind": "matrix", "op": "tree", "method": "NG86", "tree": "NJ", "rows": rows})
        cases.append({"kind": "matrix", "op": "tree", "method": "NG86", "tree": "bogus", "rows": rows})

# --- build ----------------------------------------------------------------------------------------------
def pro_nucl(nres, mismatch=0, frameshift=0):
    """A protein and the nucleotides behind it, optionally with mismatching codons or an inserted base."""
    codons = [rnd.choice(SENSE) for _ in range(nres)]
    nucl = "".join(codons)
    pro = str(Seq(nucl).translate())
    if mismatch:
        for i in rnd.sample(range(nres), mismatch):
            other = rnd.choice([c for c in SENSE if str(Seq(c).translate()) != pro[i]])
            codons[i] = other
        nucl = "".join(codons)
    if frameshift:
        cut = 3 * (nres // 2)
        nucl = nucl[:cut] + "A" * frameshift + nucl[cut:]
    return pro, nucl

for nres in (3, 6, 12, 25):
    pro, nucl = pro_nucl(nres)
    cases.append({"kind": "build", "pro": [{"data": pro, "id": "p1"}], "nucl": [{"data": nucl, "id": "n1"}]})
    cases.append({"kind": "build", "pro": [{"data": pro, "id": "p1"}], "nucl": [{"data": nucl, "id": "p1"}], "nucl_map": True})
    cases.append({"kind": "build", "pro": [{"data": pro, "id": "p1"}], "nucl": [{"data": nucl, "id": "n1"}], "nucl_iter": True})
    cases.append({"kind": "build", "pro": [{"data": pro, "id": "p1"}], "nucl": [{"data": nucl, "id": "n1"}], "corr_dict": {"p1": "n1"}})
    cases.append({"kind": "build", "pro": [{"data": "-" + pro[1:], "id": "p1"}], "nucl": [{"data": nucl, "id": "n1"}]})
    cases.append({"kind": "build", "pro": [{"data": pro, "id": "p1"}], "nucl": [{"data": nucl, "id": "n1"}], "complete_protein": True})
    cases.append({"kind": "build", "pro": [{"data": pro, "id": "p1"}], "nucl": [{"data": nucl, "id": "n1"}], "table": 2})
    cases.append({"kind": "build", "pro": [{"data": pro, "id": "p1"}], "nucl": [{"data": nucl, "id": "n1"}], "anchor_len": 4})
# a two-row alignment with a gap column, which is the example from the docstring
cases.append({"kind": "build", "pro": [{"data": "MSR", "id": "pro1"}, {"data": "M-R", "id": "pro2"}],
              "nucl": [{"data": "ATGTCTCGT", "id": "pro1"}, {"data": "ATGCGT", "id": "pro2"}]})
# mismatches: these warn, and with the tolerance turned down they stop the build
for nres, mm in ((12, 1), (12, 3), (25, 5)):
    pro, nucl = pro_nucl(nres, mismatch=mm)
    cases.append({"kind": "build", "pro": [{"data": pro, "id": "p1"}], "nucl": [{"data": nucl, "id": "n1"}]})
    cases.append({"kind": "build", "pro": [{"data": pro, "id": "p1"}], "nucl": [{"data": nucl, "id": "n1"}], "max_score": 2})
    cases.append({"kind": "build", "pro": [{"data": pro, "id": "p1"}], "nucl": [{"data": nucl, "id": "n1"}], "anchor_len": 5})
# frameshifts
for nres, fs in ((12, 1), (12, 2), (25, 1), (25, 2)):
    pro, nucl = pro_nucl(nres, frameshift=fs)
    cases.append({"kind": "build", "pro": [{"data": pro, "id": "p1"}], "nucl": [{"data": nucl, "id": "n1"}]})
    cases.append({"kind": "build", "pro": [{"data": pro, "id": "p1"}], "nucl": [{"data": nucl, "id": "n1"}], "anchor_len": 5})
# argument errors
pro, nucl = pro_nucl(12)
cases += [
    {"kind": "build", "pro": [{"data": pro, "id": "p1"}, {"data": pro, "id": "p2"}], "nucl": [{"data": nucl, "id": "n1"}]},
    {"kind": "build", "pro": [{"data": pro, "id": "p1"}], "nucl": [{"data": nucl, "id": "other"}], "nucl_map": True},
    {"kind": "build", "pro": [{"data": pro, "id": "p1"}], "nucl": [{"data": nucl, "id": "n1"}], "corr_dict": {}},
    {"kind": "build", "pro": [{"data": pro, "id": "p1"}], "nucl": [{"data": nucl, "id": "n1"}], "corr_dict": {"other": "n1"}},
    {"kind": "build", "pro": [{"data": pro, "id": "p1"}], "nucl": [{"data": nucl, "id": "n1"}, {"data": nucl, "id": "n1"}], "corr_dict": {"p1": "n1", "x": "n1"}},
    {"kind": "build", "pro": [{"data": pro, "id": "p1"}], "nucl": [{"data": nucl, "id": "n1"}], "corr_bad": "n1"},
    {"kind": "build", "pro": [{"data": pro, "id": "p1"}], "nucl_bad": 7, "nucl": []},
    {"kind": "build", "pro": [{"data": "MM", "id": "p1"}], "nucl": [{"data": "ATGATG", "id": "n1"}]},
    {"kind": "build", "pro": [{"data": pro, "id": "p1"}], "nucl": [{"data": coding(12), "id": "n1"}], "max_score": 1},
]

# --- mktest ---------------------------------------------------------------------------------------------
for nsp in (2, 3):
    for per in (2, 3):
        for rate in (0.05, 0.2):
            base = coding(10)
            alns = []
            for s in range(nsp):
                anc = mutate(base, rate)
                alns.append([S(mutate(anc, 0.03), sid="s%d_%d" % (s, j)) for j in range(per)])
            cases.append({"kind": "mk", "alns": alns})
            cases.append({"kind": "mk", "alns": alns, "table": 2})
cases += [
    {"kind": "mk", "alns": [[S("ATGAAA", sid="a")], [S("ATGAAG", sid="b")]]},
    {"kind": "mk", "alns": [[S("ATGAAA", sid="a")], [S("ATGAAA", sid="b")]]},
    {"kind": "mk", "alns": [[S("ATGAAA", sid="a")], [S("ATGAAACCC", sid="b")]]},
    {"kind": "mk", "alns": [[S("ATG---", sid="a")], [S("ATGAAA", sid="b")]]},
]

# --- the patterns ---------------------------------------------------------------------------------------
cases += [
    {"kind": "regex", "op": "aa_regex"},
    {"kind": "regex", "op": "aa_regex", "table": 2},
    {"kind": "regex", "op": "aa_regex", "table": 11},
    {"kind": "regex", "op": "aa_regex", "stop": "#", "unknown": "?"},
    {"kind": "regex", "op": "codons2re", "codons": ["GCT", "GCC", "GCA", "GCG"]},
    {"kind": "regex", "op": "codons2re", "codons": ["TAA", "TAG", "TGA"]},
    {"kind": "regex", "op": "codons2re", "codons": ["ATG"]},
    {"kind": "regex", "op": "codons2re", "codons": []},
]


def evaluate(items, seed):
    """Run the cases in a fresh interpreter with the given hash seed."""
    env = dict(os.environ, PYTHONHASHSEED=str(seed), EVAL_CASES="1")
    p = subprocess.run([sys.executable, __file__], input=json.dumps(items), env=env, capture_output=True, text=True, check=True)
    return json.loads(p.stdout)


def keep(items, seeds=(1, 2, 3, 4)):
    """Only the cases every hash seed agrees on, since the patterns and Prim's step both go through sets."""
    runs = [evaluate(items, seed) for seed in seeds]
    return [dict(c, **res[0]) for c, *res in zip(items, *runs) if all(r == res[0] for r in res)]


kept = keep(cases)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump(kept, open(OUT, "w"), indent=0)
print(len(kept), "of", len(cases), "codonalign cases")
