"""Golden cases for pydna's recombination reactions -> packages/assembly2/test/golden/recombination.json

The reactions an enzyme decides where to make, rather than a ligase or a polymerase: Gateway, Cre-lox,
homologous recombination, any recombinase given its two sites, and CRISPR. Each is the assembly engine
again with a recombinase's sites as its overlap rule, so what these cases pin down is the part that is
not the engine: which assemblies count as an integration, which as an excision or an inversion, what is
filtered out, what is warned about, and the provenance each product carries.

A product is recorded as the molecule it is plus that provenance, reduced to what the reaction itself
decides: which inputs, which way round, and the stretch of each shared with its neighbours. A CRISPR
product also carries the guides that cut for it, which are inputs with no place in the molecule, so the
fields an assembly fragment would have are recorded as missing rather than assumed.

Everything comes from fixed lists and a seeded generator; nothing iterates a set.
"""
import itertools, json, os, random, warnings
from pydna import assembly2 as A
from pydna.cre_lox import LOXP_SEQUENCE
from pydna.dseq import Dseq
from pydna.dseqrecord import Dseqrecord
from pydna.primer import Primer
from pydna.recombinase import Recombinase, RecombinaseCollection

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "packages", "assembly2", "test", "golden",
                   "recombination.json")
rng = random.Random(20261223)

#: The lox sites, as whole sequences rather than consensuses.
LOX = LOXP_SEQUENCE
LOX66 = "ATAACTTCGTATAGCATACATTATACGAACGGTA"
LOX71 = "TACCGTTCGTATAGCATACATTATACGAAGTTAT"

#: Gateway att sites, from pydna's own worked example.
ATTB1 = "ACAACTTTGTACAAAAAAGCAGAAG"
ATTP1 = ("AAAATAATGATTTTATTTGACTGATAGTGACCTGTTCGTTGCAACAAATTGATGAGCAATGCTTTTTTATAATGCCAACTTTGTACAAAAAAGCTGAACGA"
         "GAAGCGTAAAATGATATAAATATCAATATATTAAATTAGATTTTGCATAAAAAACAGACTACATAATACTGTAAAACACAACATATCCAGTCACTATGAATC"
         "AACTACTTAGATGGTATTAGTGACCTGTA")
ATTR1 = ("ACAACTTTGTACAAAAAAGCTGAACGAGAAACGTAAAATGATATAAATATCAATATATTAAATTAGATTTTGCATAAAAAACAGACTACATAATACTGTAAA"
         "ACACAACATATGCAGTCACTATG")
ATTL1 = "CAAATAATGATTTTATTTTGACTGATAGTGACCTGTTCGTTGCAACAAATTGATAAGCAATGCTTTCTTATAATGCCAACTTTGTACAAAAAAGCAGGCT"
ATTL2 = "aaataatgattttattttgactgatagtgacctgttcgttgcaacaaattgataagcaatgctttcttataatgccaactttgtacaagaaagctg"
ATTR2 = ("accactttgtacaagaaagctgaacgagaaacgtaaaatgatataaatatcaatatattaaattagattttgcataaaaaacagactacataatactgtaaa"
         "acacaacatatccagtcactatg")


def dna(n):
    """`n` random bases."""
    return "".join(rng.choice("ACGT") for _ in range(n))


def guard(fn):
    """Run something, giving its value or the error it raised, with any warnings."""
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        try:
            out = {"value": fn()}
        except Exception as e:
            out = {"exc": {"type": type(e).__name__, "msg": str(e)}}
    if caught:
        out["warnings"] = [[type(w.message).__name__, str(w.message)] for w in caught]
    return out


def spec(watson, circular=False, name="name", features=(), primer=False):
    """A fragment, as the JSON both sides build it from."""
    if primer:
        return {"primer": watson, "name": name}
    return {"watson": watson, "circular": circular, "name": name, "features": [list(f) for f in features]}


def build(s):
    """The pydna object a spec stands for."""
    if "primer" in s:
        return Primer(s["primer"], id=s["name"], name=s["name"])
    r = Dseqrecord(s["watson"], circular=s["circular"], id=s["name"], name=s["name"])
    for start, end, strand, type_, label in s["features"]:
        r.add_feature(start, end, type_=type_, strand=strand, label=[label])
    return r


def loc(l):
    """A location as text, or None."""
    return None if l is None else str(l)


def feat(sf):
    """One feature."""
    return {"loc": loc(sf.location), "type": sf.type,
            "qualifiers": {k: v for k, v in sorted(sf.qualifiers.items())}}


def index_of(obj, frags):
    """Which input an object is, by identity first and then by what it is."""
    found = next((i for i, f in enumerate(frags) if f is obj), None)
    if found is not None:
        return found
    same = (str(obj.seq), obj.id, obj.name, type(obj).__name__)
    return next((i for i, f in enumerate(frags)
                 if (str(f.seq), f.id, f.name, type(f).__name__) == same), None)


def source(src, frags):
    """The part of a product's provenance the reaction decides.

    A CRISPR product's guides are plain inputs: they have a sequence and nothing else, where a fragment
    of the molecule also records which way round it went in and what it shared with its neighbours. The
    missing fields are recorded as missing, which is what the port has to produce for them too.
    """
    if src is None:
        return None
    return {"type": type(src).__name__, "circular": src.circular,
            "input": [{"sequence": index_of(i.sequence, frags),
                       "rc": getattr(i, "reverse_complemented", None),
                       "left": loc(getattr(i, "left_location", None)),
                       "right": loc(getattr(i, "right_location", None))} for i in src.input]}


def snap(r, frags):
    """Enough of a product to pin it down."""
    return {"watson": r.seq.watson, "crick": r.seq.crick, "ovhg": r.seq.ovhg, "circular": bool(r.circular),
            "code": r.seq._data.decode("ascii"), "id": r.id, "name": r.name, "description": r.description,
            "features": [feat(f) for f in r.features], "source": source(r.source, frags)}


cases = {"gateway": [], "homologous": [], "crelox": [], "recombinase": [], "crispr": [], "helpers": []}


# --------------------------------------------------------------------------------------- Gateway
def gateway(frag_specs, reaction, **kw):
    """One Gateway reaction, recorded with its products."""
    frags = [build(s) for s in frag_specs]
    cases["gateway"].append({"frags": frag_specs, "reaction": reaction, "kwargs": kw,
                             "result": guard(lambda: [snap(p, frags)
                                                      for p in A.gateway_assembly(frags, reaction, **kw)])})


GATEWAY_SETS = [
    ([spec("aaa" + ATTB1 + "ccc", name="b"), spec("aaa" + ATTP1 + "ccc", name="p")], "BP"),
    ([spec("aaa" + ATTR1 + "ccc", name="r"), spec("aaa" + ATTL1 + "ccc", name="l")], "LR"),
    ([spec("aaa" + ATTP1 + "ccc", name="p"), spec("aaa" + ATTB1 + "ccc", name="b")], "BP"),
    ([spec("cccccc" + ATTL1 + "ccc" + ATTL2 + "cccccc", circular=True, name="insert"),
      spec("ttttt" + ATTR1 + "aaa" + ATTR2, circular=True, name="backbone")], "LR"),
    ([spec("aaa" + ATTB1 + "ccc", name="b"), spec("aaa" + ATTP1 + "ccc", name="p")], "LR"),
    ([spec(dna(30), name="plain"), spec("aaa" + ATTP1 + "ccc", name="p")], "BP"),
    ([spec("aaa" + ATTB1 + "ccc", name="b")], "BP"),
    ([spec("aaa" + ATTB1 + "ccc" + ATTB1 + "ggg", name="twice"),
      spec("aaa" + ATTP1 + "ccc", name="p")], "BP"),
]
for frag_specs, reaction in GATEWAY_SETS:
    for greedy, circular_only, multi_site_only in itertools.product((False, True), repeat=3):
        gateway(frag_specs, reaction, greedy=greedy, circular_only=circular_only,
                multi_site_only=multi_site_only)
for bad in ("PB", "bp", "", "LRR"):
    gateway([spec("aaa" + ATTB1 + "ccc", name="b")], bad)

# Features, to follow them through a reaction.
featured = dict(spec("cccccc" + ATTL1 + "ccc" + ATTL2 + "cccccc", circular=True, name="insert"),
                features=[[6, 6 + len(ATTL1), 1, "misc_feature", "left_site"],
                          [0, 6, 1, "gene", "before"]])
gateway([featured, spec("ttttt" + ATTR1 + "aaa" + ATTR2, circular=True, name="backbone")], "LR",
        multi_site_only=True)


# ------------------------------------------------------------------- homologous recombination
HOMOLOGY = "AAGTCCGTTCGTTTTACCTG"
HOMOLOGY2 = "ATTACAGCATGGGAAGAAAGA"


def reaction(group, name, args, **kw):
    """One reaction of any kind, recorded with its products.

    `args` is what the function takes before the keyword arguments, each entry either a fragment spec or
    a list of them, so that a genome and its inserts are both built the same way.
    """
    built = []
    frags = []
    for arg in args:
        if isinstance(arg, list):
            made = [build(s) for s in arg]
            built.append(made)
            frags += made
        else:
            made = build(arg)
            built.append(made)
            frags.append(made)
    cases[group].append({"fn": name, "args": args, "kwargs": kw,
                         "result": guard(lambda: [snap(p, frags)
                                                  for p in getattr(A, name)(*built, **kw)])})


GENOME = f"aaaaaa{HOMOLOGY}ccccc{HOMOLOGY}aaaaaa"
INSERT = f"{HOMOLOGY}gggg{HOMOLOGY}"
HOMOLOGOUS = [
    (spec(GENOME, name="genome"), [spec(INSERT, name="insert")], 20),
    (spec(GENOME, name="genome"), [spec(f"{HOMOLOGY}gggg{HOMOLOGY2}", name="insert1"),
                                   spec(f"{HOMOLOGY2}cccc{HOMOLOGY}", name="insert2")], 20),
    (spec(GENOME, name="genome"), [spec(INSERT, name="insert")], 40),
    (spec(GENOME, circular=True, name="circular"), [spec(INSERT, name="insert")], 20),
    (spec(dna(40), name="nothing"), [spec(INSERT, name="insert")], 20),
    (spec(GENOME, name="genome"), [spec(f"{HOMOLOGY}gggg", name="one_arm")], 20),
]
for genome, inserts, limit in HOMOLOGOUS:
    reaction("homologous", "homologous_recombination_integration", [genome, inserts], limit=limit)
for genome, _, limit in HOMOLOGOUS:
    reaction("homologous", "homologous_recombination_excision_or_inversion", [genome], limit=limit)
    reaction("homologous", "homologous_recombination_excision", [genome], limit=limit)
# A pair of arms facing each other, which inverts what lies between them.
inverted = spec(f"aaaaaa{HOMOLOGY}ccccc{str(Dseqrecord(HOMOLOGY).reverse_complement().seq)}aaaaaa",
                name="inverted")
reaction("homologous", "homologous_recombination_excision_or_inversion", [inverted], limit=20)
reaction("homologous", "homologous_recombination_excision_or_inversion",
         [dict(spec(GENOME, name="featured"),
               features=[[6, 26, 1, "misc_feature", "left_arm"], [31, 51, 1, "misc_feature", "right_arm"],
                         [26, 31, 1, "gene", "looped_out"]])], limit=20)
# What the argument checks refuse.
for genome, inserts in ((spec(GENOME, name="genome"), []),
                        (spec(GENOME, name="genome"), [spec(INSERT, name="insert"), spec(dna(10), name="other")])):
    reaction("homologous", "homologous_recombination_integration", [genome, inserts], limit=20)
cases["homologous"].append({"fn": "common_handle_insertion_fragments", "bad": "genome_not_a_record",
                            "result": guard(lambda: A.common_handle_insertion_fragments("ACGT", [Dseqrecord("ACGT")]))})
cases["homologous"].append({"fn": "common_handle_insertion_fragments", "bad": "inserts_not_a_list",
                            "result": guard(lambda: A.common_handle_insertion_fragments(Dseqrecord("ACGT"), Dseqrecord("ACGT")))})
cases["homologous"].append({"fn": "common_handle_insertion_fragments", "bad": "inserts_not_records",
                            "result": guard(lambda: A.common_handle_insertion_fragments(Dseqrecord("ACGT"), ["ACGT"]))})
cases["homologous"].append({"fn": "common_handle_insertion_fragments", "bad": "inserts_empty",
                            "result": guard(lambda: A.common_handle_insertion_fragments(Dseqrecord("ACGT"), []))})


# ------------------------------------------------------------------------------------- Cre-lox
CRELOX = [
    (spec(f"cccccc{LOX}aaaaa", name="genome"), [spec(f"{LOX}bbbbb", circular=True, name="plasmid")]),
    (spec(f"cccccc{LOX66}aaaaa", name="genome"), [spec(f"{LOX71}bbbbb", circular=True, name="plasmid")]),
    (spec(f"cccccc{LOX}aaaaa", name="genome"), [spec(f"{LOX}bbbbb", name="linear")]),
    (spec(f"cccccc{LOX}aaaaa", circular=True, name="circular"), [spec(f"{LOX}bbbbb", circular=True, name="plasmid")]),
    (spec(f"cccccc{LOX}aaaaa", name="genome"), [spec(dna(20), name="plain")]),
    (spec(f"cccccc{LOX}aaaaa", name="genome"),
     [spec(f"{LOX}bbbbb", circular=True, name="p1"), spec(f"{LOX}ccccc", circular=True, name="p2")]),
]
for genome, inserts in CRELOX:
    reaction("crelox", "cre_lox_integration", [genome, inserts])
# The product of an integration, excised again: the reaction is reversible, which is the point.
integrated = A.cre_lox_integration(Dseqrecord(f"cccccc{LOX}aaaaa"),
                                   [Dseqrecord(f"{LOX}bbbbb", circular=True)])
for one in (spec(str(integrated[0].seq), name="integrated"),
            spec(f"cccccc{LOX}aaaaa{LOX}ttttt", name="two_sites"),
            spec(f"cccccc{LOX}aaaaa{LOX}ttttt", circular=True, name="two_sites_c"),
            spec(f"cccccc{LOX}aaaaa{str(Dseqrecord(LOX).reverse_complement().seq)}ttttt", name="facing"),
            spec(f"cccccc{LOX}aaaaa", name="one_site"),
            spec(dna(40), name="none")):
    reaction("crelox", "cre_lox_excision_or_inversion", [one])
    reaction("crelox", "cre_lox_excision", [one])


# --------------------------------------------------------------------------------- recombinases
#: The recombinases the cases use, by the name a case refers to them by.
RECOMBINASES = {
    "simple": [["ATGCCCTAAaaCT", "CAaaTTTTTTTCCCT", "s1", "s2"]],
    "same": [["ATGaaGTA", "ATGaaGTA", "s1", "s2"]],
    "ambiguous": [["ATGNNNaaTT", "CCNNaaTTGG", "s1", "s2"]],
    "pair": [["AAaaTTC", "CCaaTTC", "s1", "s2"], ["GAccACC", "TCccAAC", "s3", "s4"]],
}


def recombinase_of(key):
    """The recombinase a case names: one on its own, or several as a collection."""
    made = [Recombinase(*one) for one in RECOMBINASES[key]]
    return made[0] if len(made) == 1 else RecombinaseCollection(made)


def recombinase_case(name, key, args, **kw):
    """One recombinase reaction, recorded with its products."""
    built = []
    frags = []
    for arg in args:
        if isinstance(arg, list):
            made = [build(s) for s in arg]
            built.append(made)
            frags += made
        else:
            made = build(arg)
            built.append(made)
            frags.append(made)
    recombinase = recombinase_of(key)
    order = [*built, recombinase] if name != "recombinase_integration" else [*built, recombinase]
    cases["recombinase"].append({
        "fn": name, "args": args, "recombinase": key, "kwargs": kw,
        "result": guard(lambda: [snap(p, frags) for p in getattr(A, name)(*order, **kw)])})


SITE1, SITE2 = "ATGCCCTAAaaCT", "CAaaTTTTTTTCCCT"
REC_SETS = [
    ("simple", spec("ccccccATGCCCTAAAACTaaaaa", name="genome"),
     [spec("CAAATTTTTTTCCCTbbbbb", circular=True, name="insert")]),
    ("same", spec("ccccccATGAAGTAAAAA", name="genome"),
     [spec("ATGAAGTAbbbbb", circular=True, name="insert")]),
    ("simple", spec("ccccccATGCCCTAAAACTaaaaa", circular=True, name="circular"),
     [spec("CAAATTTTTTTCCCTbbbbb", circular=True, name="insert")]),
    ("simple", spec(dna(30), name="plain"),
     [spec("CAAATTTTTTTCCCTbbbbb", circular=True, name="insert")]),
    ("pair", spec("gggAAAATTCTtttGACCACCTttt", name="genome"),
     [spec("CCAATTCbbbbb", circular=True, name="insert")]),
]
for key, genome, inserts in REC_SETS:
    recombinase_case("recombinase_integration", key, [genome, inserts])
for key, genome, _ in REC_SETS:
    recombinase_case("recombinase_excision_or_inversion", key, [genome])
    recombinase_case("recombinase_excision", key, [genome])
# A molecule carrying both sites, which can lose what lies between them.
both = spec("ccccccATGCCCTAAAACTaaaaaCAAATTTTTTTCCCTggggg", name="both")
recombinase_case("recombinase_excision_or_inversion", "simple", [both])
recombinase_case("recombinase_excision_or_inversion", "same",
                 [spec("ccccccATGAAGTAaaaaaATGAAGTAggggg", name="both_same")])
for circular_only in (False, True):
    recombinase_case("recombinase_assembly", "simple",
                     [[spec("aaaATGCCCTAAAACTtt", name="a"), spec("tataCAAATTTTTTTCCCTaaa", name="b")]],
                     circular_only=circular_only)
    recombinase_case("recombinase_assembly", "same",
                     [[spec("aaaATGAAGTAtt", name="a"), spec("tataATGAAGTAaaa", name="b")]],
                     circular_only=circular_only)
recombinase_case("recombinase_assembly", "simple", [[spec(dna(20), name="none")]])


# -------------------------------------------------------------------------------------- CRISPR
def crispr(genome, inserts, guides, limit):
    """One CRISPR integration, recorded with its products."""
    bg = build(genome)
    bi = [build(s) for s in inserts]
    bp = [build(s) for s in guides]
    frags = [bg, *bi, *bp]
    cases["crispr"].append({"genome": genome, "inserts": inserts, "guides": guides, "limit": limit,
                            "result": guard(lambda: [snap(p, frags)
                                                     for p in A.crispr_integration(bg, bi, bp, limit)])})


CRISPR_GENOME = "aaccggttcaatgcaaacagtaatgatggatgacattcaaagcac"
CRISPR_INSERT = "aaccggttAAAAAAAAAttcaaagcac"
GUIDE = "ttcaatgcaaacagtaatga"
crispr(spec(CRISPR_GENOME, name="genome"), [spec(CRISPR_INSERT, name="insert")],
       [spec(GUIDE, primer=True, name="guide")], 8)
crispr(spec(CRISPR_GENOME, name="genome"), [spec(CRISPR_INSERT, name="insert")], [], 8)
crispr(spec(CRISPR_GENOME, name="genome"), [spec(CRISPR_INSERT, name="insert")],
       [spec("acgtacgtacgtacgtacgt", primer=True, name="absent")], 8)
crispr(spec(CRISPR_GENOME, name="genome"), [spec(CRISPR_INSERT, name="insert")],
       [spec(GUIDE, primer=True, name="guide"), spec("aaccggttcaatgcaaacag", primer=True, name="guide2")], 8)
crispr(spec(CRISPR_GENOME, name="genome"), [spec(CRISPR_INSERT, name="insert")],
       [spec(GUIDE, primer=True, name="guide")], 20)
crispr(spec(CRISPR_GENOME, circular=True, name="circular"), [spec(CRISPR_INSERT, name="insert")],
       [spec(GUIDE, primer=True, name="guide")], 8)
# Two places the insert could go, with the guide cutting in only one of them: the other product needs a
# break nothing made, so it is dropped and the reaction says so.
TARGET = "TTCAATGCAAACAGTAATGATGG"
crispr(spec(f"aaaa{HOMOLOGY}{TARGET}ccc{HOMOLOGY2}tttttttt{HOMOLOGY}ggggggg{HOMOLOGY2}aaaa", name="two_sites"),
       [spec(f"{HOMOLOGY}aaaaa{HOMOLOGY2}", name="insert")], [spec(GUIDE, primer=True, name="guide")], 20)
# A genome with the same target twice, where a guide cuts outside the stretch being repaired as well.
twice = CRISPR_GENOME + "ttttt" + CRISPR_GENOME
crispr(spec(twice, name="twice"), [spec(CRISPR_INSERT, name="insert")],
       [spec(GUIDE, primer=True, name="guide")], 8)


# -------------------------------------------------------------------------------------- helpers
# `assembly_is_multi_site` and the two common functions, driven directly. The assemblies come from a real
# graph, so the locations are ones the engine itself would have made.
MULTI = [
    ([spec("cccccc" + ATTL1 + "ccc" + ATTL2 + "cccccc", circular=True, name="insert"),
      spec("ttttt" + ATTR1 + "aaa" + ATTR2, circular=True, name="backbone")], "LR"),
    ([spec("aaa" + ATTB1 + "ccc", name="b"), spec("aaa" + ATTP1 + "ccc", name="p")], "BP"),
]
for frag_specs, which in MULTI:
    frags = [build(s) for s in frag_specs]

    def algorithm(x, y, _l, which=which):
        return A.gateway_overlap(x, y, which, False)

    asm = A.Assembly(frags, None, algorithm, use_fragment_order=False, use_all_fragments=True)
    for kind in ("linear", "circular", "insertion"):
        for assembly in getattr(asm, f"get_{kind}_assemblies")()[:4]:
            cases["helpers"].append({
                "fn": "assembly_is_multi_site", "frags": frag_specs, "reaction": which, "kind": kind,
                "assembly": [[u, v, loc(lu), loc(lv)] for u, v, lu, lv in assembly],
                "result": guard(lambda: A.assembly_is_multi_site(assembly))})
cases["helpers"].append({"fn": "assembly_is_multi_site", "frags": [], "reaction": "LR", "kind": "empty",
                         "assembly": [], "result": guard(lambda: A.assembly_is_multi_site([]))})

for frag_specs, limit in (([spec(GENOME, name="genome"), spec(INSERT, name="insert")], 20),
                          ([spec(GENOME, circular=True, name="circular"), spec(INSERT, name="insert")], 20),
                          ([spec(GENOME, name="genome")], 20),
                          ([spec(INSERT, name="insert"), spec(GENOME, name="genome")], 20)):
    frags = [build(s) for s in frag_specs]
    cases["helpers"].append({"fn": "common_function_integration_products", "frags": frag_specs, "limit": limit,
                             "result": guard(lambda: [snap(p, frags) for p in
                                                      A.common_function_integration_products(
                                                          frags, limit, A.common_sub_strings)])})
for s, limit in ((spec(GENOME, name="genome"), 20), (spec(inverted["watson"], name="inverted"), 20),
                 (spec(dna(40), name="none"), 20), (spec(GENOME, circular=True, name="circular"), 20)):
    frags = [build(s)]
    cases["helpers"].append({"fn": "common_function_excision_or_inversion_products", "frags": [s], "limit": limit,
                             "result": guard(lambda: [snap(p, frags) for p in
                                                      A.common_function_excision_or_inversion_products(
                                                          frags[0], limit, A.common_sub_strings)])})

os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump(cases, open(OUT, "w"), indent=0, sort_keys=True)
print({k: len(v) for k, v in cases.items()}, "->", os.path.relpath(OUT), os.path.getsize(OUT) // 1024, "kB")
