"""Golden cases for pydna's recombinases -> packages/recombination/test/golden/recombination.json

A recombinase is two recognition sites that share a core, and everything here is built on finding those
sites: Cre on lox sites, the Gateway clonase on att sites, any phage integrase whose sites are known,
and Cas9 aimed by a guide RNA. These cases record every layer, so that a difference shows up where it
starts:

- the patterns a site is turned into, and what they match on linear and circular molecules;
- the tables themselves -- the lox consensus and the Gateway att sites -- which a port has to copy
  exactly and which nothing else would catch;
- `Recombinase` and `RecombinaseCollection`: the overlaps found, the sites located, the features
  written, the reverse recombinase, and what each refuses;
- Cas9: where it cuts, what a guide construct holds, and how it prints itself.

Everything comes from fixed lists and a seeded generator; nothing iterates a set.
"""
import itertools, json, os, random, warnings
from pydna.dseqrecord import Dseqrecord
from pydna import cre_lox as CL
from pydna import gateway as GW
from pydna import crispr as CR
from pydna import sequence_regex as SR
from pydna.recombinase import Recombinase, RecombinaseCollection
from pydna.recombinase import _recombinase_homology_offset_and_length as homology_offset

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "packages", "recombination", "test", "golden",
                   "recombination.json")
rng = random.Random(20261222)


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


def spec(watson, circular=False, name="name", features=()):
    """A molecule, as the JSON both sides build it from."""
    return {"watson": watson, "circular": circular, "name": name, "features": [list(f) for f in features]}


def build(s):
    """The pydna object a spec stands for."""
    r = Dseqrecord(s["watson"], circular=s["circular"], id=s["name"], name=s["name"])
    for start, end, strand, type_, label in s["features"]:
        r.add_feature(start, end, type_=type_, strand=strand, label=[label])
    return r


def feat(sf):
    """One feature."""
    return {"loc": str(sf.location), "type": sf.type,
            "qualifiers": {k: v for k, v in sorted(sf.qualifiers.items())}}


def found(sites):
    """What a `find` returned: locations as text, by site name, in the order the names were added."""
    return [[name, [str(loc) for loc in locs]] for name, locs in sites.items()]


def matches(pattern, record):
    """Every match of a pattern on a molecule, as the port records them."""
    return [[m.start(), m.end(), m.group()] for m in SR.dseqrecord_finditer(pattern, record)]


cases = {"regex": [], "tables": [], "recombinase": [], "collection": [], "crelox": [], "gateway": [],
         "crispr": []}

# ------------------------------------------------------------------------------------------ patterns
SITES = ["ATAACTTCGTATANNNTANNNTATACGAAGTTAT", "CHWVTWTgtacaaaAAANNNG", "ATGCCCTAAaaTT", "acgt", "ACGTN",
         "NNNN", "RYMKSWHBVD", "ATGCCCTAAaaTTTTTTTCCCT", "X", "", "gatc"]
for site in SITES:
    cases["regex"].append({"fn": "compute_regex_site", "site": site,
                           "result": guard(lambda: SR.compute_regex_site(site))})

FINDITER = [
    (spec("aaa" + CL.LOXP_SEQUENCE + "ccc"), CL.loxP_regex[0]),
    (spec("aaa" + CL.LOXP_SEQUENCE + "ccc", circular=True), CL.loxP_regex[0]),
    (spec(CL.LOXP_SEQUENCE[20:] + "ccccc" + CL.LOXP_SEQUENCE[:20], circular=True), CL.loxP_regex[0]),
    (spec(CL.LOXP_SEQUENCE[20:] + "ccccc" + CL.LOXP_SEQUENCE[:20]), CL.loxP_regex[0]),
    (spec("ACGTACGTACGT"), SR.compute_regex_site("ACGT")),
    (spec("ACGTACGTACGT", circular=True), SR.compute_regex_site("ACGT")),
    (spec("acgtACGTacgt"), SR.compute_regex_site("NCGT")),
    (spec("AAAA"), SR.compute_regex_site("AAAAAAAA")),
    (spec("AAAA", circular=True), SR.compute_regex_site("AAAAAAAA")),
    (spec("TTTTTT", circular=True), SR.compute_regex_site("TTT")),
]
for s, pattern in FINDITER:
    record = build(s)
    cases["regex"].append({"fn": "dseqrecord_finditer", "seq": s, "pattern": pattern,
                           "result": guard(lambda: matches(pattern, record))})

# ------------------------------------------------------------------------------------- the tables
# A port has to copy these; nothing else here would notice if one base were wrong.
cases["tables"].append({"name": "loxP", "result": guard(lambda: {
    "LOXP_SEQUENCE": CL.LOXP_SEQUENCE, "loxP_sequences": list(CL.loxP_sequences),
    "loxP_consensus": CL.loxP_consensus, "loxP_regex": list(CL.loxP_regex), "loxP_dict": dict(CL.loxP_dict),
    "ambiguous_base_dict": dict(CL.ambiguous_base_dict),
    "regex_dict": {k: dict(v) for k, v in CL.get_regex_dict(CL.loxP_dict).items()},
})})
cases["tables"].append({"name": "gateway", "result": guard(lambda: {
    reaction: {mode: [[r.site1, r.site2, r.site1_name, r.site2_name, r.name]
                      for r in GW.recombinase_dict[reaction][mode].recombinases]
               for mode in ("conservative", "greedy")}
    for reaction in ("BP", "LR")})})
cases["tables"].append({"name": "cas9", "result": guard(lambda: {
    "scaffold": CR.cas9.scaffold, "pam": CR.cas9.pam, "size": CR.cas9.size, "fst5": CR.cas9.fst5,
    "fst3": CR.cas9.fst3, "ovhg": CR.cas9.ovhg})})

# ------------------------------------------------------------------------------------- Recombinase
BAD_SITES = [("ATGCCCTAATT", "AAaaTTTTTTTCCCT"), ("ATGCCCTAAaaTT", "AAaaTT"), ("ATGCCCTAAaaTT", "AAccTTTTTTTCCCT"),
             ("aaa", "AAaaTT"), ("ATGaaGTA", "ATG"), ("ATG1aaGTA", "ATGaaGTA"), ("", "ATGaaGTA"),
             ("ATGaaGTAaaTT", "ATGaaGTA")]
PAIRS = [("ATGCCCTAAaaTT", "AAaaTTTTTTTCCCT"), ("ATGaaGTA", "ATGaaGTA"), ("ATGNNNaaTT", "CCNNaaTTGG"),
         ("AAAcgCG", "TTAcgATGA"), ("AAaaTTC", "CCaaTTC"), ("GAccACC", "TCccAAC")]
for site1, site2 in BAD_SITES + PAIRS:
    cases["recombinase"].append({"site1": site1, "site2": site2, "fn": "init",
                                 "result": guard(lambda: repr(Recombinase(site1, site2, "s1", "s2")))})
for site in ["ATGCCCTAAaaTT", "ATGaaGTA", "ATGCCCTAATT", "aaTT", "ATGaa"]:
    cases["recombinase"].append({"site1": site, "fn": "homology",
                                 "result": guard(lambda: list(homology_offset(site)))})
for site1, site2 in PAIRS:
    for name in ("", "phiC31"):
        cases["recombinase"].append({"site1": site1, "site2": site2, "name": name, "fn": "model",
                                     "result": guard(lambda: [m.model_dump() for m in
                                                              Recombinase(site1, site2, "s1", "s2", name)
                                                              .to_opencloning_model()])})
    for names in (("site1", "site2"), ("attB", "attP"), ("attP", "attB"), ("attL", "attR"), ("attR", "attL")):
        cases["recombinase"].append({"site1": site1, "site2": site2, "names": list(names), "fn": "reverse",
                                     "result": guard(lambda: repr(Recombinase(site1, site2, *names)
                                                                  .get_reverse_recombinase()))})
    cases["recombinase"].append({"site1": site1, "site2": site2, "names": ["a", "b"], "fn": "reverse_named",
                                 "result": guard(lambda: repr(Recombinase(site1, site2, "attB", "attP")
                                                              .get_reverse_recombinase("x", "y")))})

# overlaps, on molecules built to carry the sites
def carrying(site, before, after, circular=False, name="s"):
    """A molecule with a site in it, the ambiguous positions filled in."""
    filled = "".join(rng.choice("ACGT") if ch in "NWSMKRYBVDH" else ch for ch in site.upper())
    return spec(dna(before) + filled + dna(after), circular=circular, name=name)


REC_CASES = []
for site1, site2 in PAIRS:
    rec = Recombinase(site1, site2, "s1", "s2")
    x = carrying(site1, 6, 5, name="x")
    y = carrying(site2, 0, 5, circular=True, name="y")
    REC_CASES += [(site1, site2, x, y), (site1, site2, y, x), (site1, site2, x, x),
                  (site1, site2, carrying(site2, 4, 4, name="x2"), carrying(site1, 3, 7, name="y2")),
                  (site1, site2, spec(dna(30), name="none"), y)]
# a site across the origin of a circle, and one on the lower strand
loop = Recombinase("ATGCCCTAAaaTT", "AAaaTTTTTTTCCCT")
across = spec("TAAaaTT" + dna(20) + "ATGCCC", circular=True, name="across")
REC_CASES.append(("ATGCCCTAAaaTT", "AAaaTTTTTTTCCCT", across, carrying("AAaaTTTTTTTCCCT", 3, 3, name="y")))
rcd = spec(dna(5) + str(Dseqrecord("ATGCCCTAAaaTT".upper()).reverse_complement().seq) + dna(5), name="rc")
REC_CASES.append(("ATGCCCTAAaaTT", "AAaaTTTTTTTCCCT", rcd, carrying("AAaaTTTTTTTCCCT", 3, 3, name="y")))

for site1, site2, x, y in REC_CASES:
    bx, by = build(x), build(y)
    rec = Recombinase(site1, site2, "s1", "s2")
    cases["recombinase"].append({
        "site1": site1, "site2": site2, "x": x, "y": y, "fn": "overlap",
        "result": guard(lambda: [list(m) for m in rec.overlap(bx, by)]),
        "find": guard(lambda: found(rec.find(bx))),
        "annotate": guard(lambda: [feat(f) for f in rec.annotate(bx).features]),
        "annotate_twice": guard(lambda: [feat(f) for f in rec.annotate(rec.annotate(bx)).features]),
        "untouched": guard(lambda: [feat(f) for f in bx.features]),
    })

# a molecule that already carries the feature, so that annotate must not add it twice
already = build(spec(dna(5) + "ATGCCCTAAAATT" + dna(5), name="already"))
already = loop.annotate(already)
cases["recombinase"].append({"site1": "ATGCCCTAAaaTT", "site2": "AAaaTTTTTTTCCCT", "fn": "annotate_existing",
                             "x": spec(str(already.seq), name="already"),
                             "result": guard(lambda: [feat(f) for f in loop.annotate(already).features])})

# ------------------------------------------------------------------------------ RecombinaseCollection
cases["collection"].append({"fn": "init", "bad": "empty", "result": guard(lambda: RecombinaseCollection([]))})
cases["collection"].append({"fn": "init", "bad": "not_a_list",
                            "result": guard(lambda: RecombinaseCollection(Recombinase("AAaaTTC", "CCaaTTC")))})
cases["collection"].append({"fn": "init", "bad": "not_recombinases",
                            "result": guard(lambda: RecombinaseCollection(["AAaaTTC"]))})
COLLECTION = [("AAaaTTC", "CCaaTTC", "s1", "s2"), ("GAccACC", "TCccAAC", "s3", "s4")]
collection = RecombinaseCollection([Recombinase(*one) for one in COLLECTION])
COLL_SEQS = [spec("gggAAAATTCTtttGACCACCTttt", name="both"), spec("gggAAAATTCTttt", name="one"),
             spec(dna(20), name="none"), spec("GACCACCT" + dna(10) + "AAAATTCT", circular=True, name="circle")]
cases["collection"].append({"fn": "model", "sites": [list(one) for one in COLLECTION],
                            "result": guard(lambda: [m.model_dump() for m in collection.to_opencloning_model()])})
for s in COLL_SEQS:
    record = build(s)
    other = build(spec("tttCCAATTCggg", name="partner"))
    cases["collection"].append({"fn": "run", "sites": [list(one) for one in COLLECTION], "seq": s,
                                "overlap": guard(lambda: [list(m) for m in collection.overlap(record, other)]),
                                "find": guard(lambda: found(collection.find(record))),
                                "annotate": guard(lambda: [feat(f) for f in collection.annotate(record).features])})

# ------------------------------------------------------------------------------------------ cre-lox
LOX = CL.LOXP_SEQUENCE
LOX66 = "ATAACTTCGTATAGCATACATTATACGAACGGTA"
LOX71 = "TACCGTTCGTATAGCATACATTATACGAAGTTAT"
LOX_MUT = "TACCGTTCGTATAGCATACATTATACGAACGGTA"
OTHER_CORE = "ATAACTTCGTATAGGGTAGGGTATACGAAGTTAT"
CRELOX = [
    (spec("cccccc" + LOX + "aaaaa", name="genome"), spec(LOX + "bbbbb", circular=True, name="plasmid")),
    (spec("cccccc" + LOX66 + "aaaaa", name="genome"), spec(LOX71 + "bbbbb", circular=True, name="plasmid")),
    (spec("cccccc" + LOX + "aaaaa", name="genome"), spec(OTHER_CORE + "bbbbb", circular=True, name="other")),
    (spec("cccccc" + LOX + "aaaaa" + LOX + "ttttt", name="two"), spec(LOX + "bbbbb", circular=True, name="plasmid")),
    (spec(dna(10) + LOX + dna(10), name="x"), spec(dna(10) + LOX_MUT + dna(10), name="y")),
    (spec(dna(10) + LOX + dna(10), name="x"),
     spec(str(Dseqrecord(LOX).reverse_complement().seq) + dna(10), name="rc")),
    (spec(LOX[20:] + dna(10) + LOX[:20], circular=True, name="across"), spec(LOX + "bbbbb", name="plasmid")),
    (spec(dna(20), name="none"), spec(LOX + "bbbbb", name="plasmid")),
]
for x, y in CRELOX:
    bx, by = build(x), build(y)
    cases["crelox"].append({"x": x, "y": y,
                            "overlap": guard(lambda: [list(m) for m in CL.cre_loxP_overlap(bx, by)]),
                            "reverse": guard(lambda: [list(m) for m in CL.cre_loxP_overlap(by, bx)]),
                            "find": guard(lambda: found(CL.find_loxP_sites(bx))),
                            "annotate": guard(lambda: [feat(f) for f in CL.annotate_loxP_sites(build(x)).features])})

# ------------------------------------------------------------------------------------------ Gateway
attB1 = "ACAACTTTGTACAAAAAAGCAGAAG"
attP1 = ("AAAATAATGATTTTATTTGACTGATAGTGACCTGTTCGTTGCAACAAATTGATGAGCAATGCTTTTTTATAATGCCAACTTTGTACAAAAAAGCTGAACGA"
         "GAAGCGTAAAATGATATAAATATCAATATATTAAATTAGATTTTGCATAAAAAACAGACTACATAATACTGTAAAACACAACATATCCAGTCACTATGAATC"
         "AACTACTTAGATGGTATTAGTGACCTGTA")
attR1 = ("ACAACTTTGTACAAAAAAGCTGAACGAGAAACGTAAAATGATATAAATATCAATATATTAAATTAGATTTTGCATAAAAAACAGACTACATAATACTGTAAA"
         "ACACAACATATGCAGTCACTATG")
attL1 = "CAAATAATGATTTTATTTTGACTGATAGTGACCTGTTCGTTGCAACAAATTGATAAGCAATGCTTTCTTATAATGCCAACTTTGTACAAAAAAGCAGGCT"
attL2 = "aaataatgattttattttgactgatagtgacctgttcgttgcaacaaattgataagcaatgctttcttataatgccaactttgtacaagaaagctg"
attR2 = ("accactttgtacaagaaagctgaacgagaaacgtaaaatgatataaatatcaatatattaaattagattttgcataaaaaacagactacataatactgtaaa"
         "acacaacatatccagtcactatg")
GATEWAY = [
    (spec("aaa" + attB1 + "ccc", name="b"), spec("aaa" + attP1 + "ccc", name="p"), "BP"),
    (spec("aaa" + attR1 + "ccc", name="r"), spec("aaa" + attL1 + "ccc", name="l"), "LR"),
    (spec("aaa" + attB1 + "ccc", name="b"), spec("aaa" + attP1 + "ccc", name="p"), "LR"),
    (spec("cccccc" + attL1 + "ccc" + attL2 + "cccccc", circular=True, name="insert"),
     spec("ttttt" + attR1 + "aaa" + attR2, circular=True, name="backbone"), "LR"),
    (spec(dna(30), name="none"), spec("aaa" + attP1 + "ccc", name="p"), "BP"),
]
for x, y, reaction in GATEWAY:
    bx, by = build(x), build(y)
    for greedy in (False, True):
        cases["gateway"].append({
            "x": x, "y": y, "reaction": reaction, "greedy": greedy,
            "overlap": guard(lambda: [list(m) for m in GW.gateway_overlap(bx, by, reaction, greedy)]),
            "find": guard(lambda: found(GW.find_gateway_sites(bx, greedy))),
            "annotate": guard(lambda: [feat(f) for f in GW.annotate_gateway_sites(bx, greedy).features]),
        })

# ------------------------------------------------------------------------------------------ Cas9
GUIDES = ["ttcaatgcaaacagtaatga", "TTCAATGCAAACAGTAATGA", "aaccggttcaatgcaaacag", "acgtacgtacgtacgtacgt",
          "ttcaatgcaaacagtaatgaTTT", "ttc"]
TARGETS = [spec("aaccggttcaatgcaaacagtaatgatggatgacattcaaagcac", name="genome"),
           spec("aaccggttcaatgcaaacagtaatgatggatgacattcaaagcac", circular=True, name="circle"),
           spec("tggatgacattcaaagcacaaccggttcaatgcaaacagtaatga", circular=True, name="across"),
           spec(dna(40), name="none"),
           spec("aaccggttcaatgcaaacagtaatgatggatgacattcaaagcac"
                + "aaccggttcaatgcaaacagtaatgatgg", name="twice")]
for guide in GUIDES:
    enzyme = CR.cas9(guide)
    cases["crispr"].append({"guide": guide, "fn": "enzyme",
                            "result": guard(lambda: {"repr": repr(enzyme), "str": str(enzyme),
                                                     "compsite": enzyme.compsite,
                                                     "protospacer": enzyme.protospacer})})
    for s in TARGETS:
        record = build(s)
        cases["crispr"].append({
            "guide": guide, "seq": s, "fn": "search",
            "linear": guard(lambda: CR.cas9(guide).search(record.seq, linear=True)),
            "circular": guard(lambda: CR.cas9(guide).search(record.seq, linear=False)),
            "cutsites": guard(lambda: [[list(cut), str(enz)] for cut, enz in
                                       record.seq.get_cutsites(CR.cas9(guide))]),
        })
cases["crispr"].append({"fn": "search_not_a_sequence",
                        "result": guard(lambda: CR.cas9("ttcaatgcaaacagtaatga").search("ACGT"))})

SCAFFOLD = CR.cas9.scaffold
CONSTRUCTS = [spec(dna(10) + "ACGTACGTACGTACGTACGT" + SCAFFOLD + dna(10), name="one"),
              spec(dna(10) + "ACGTACGTACGTACGTACGT" + SCAFFOLD + dna(10), circular=True, name="one_c"),
              spec("ACGTACGTACGTACGTACGT" + SCAFFOLD, name="bare"),
              spec(SCAFFOLD + dna(5), name="short"),
              spec(dna(30), name="none"),
              spec(dna(6) + SCAFFOLD[-10:], circular=True, name="across")]
for s in CONSTRUCTS:
    record = build(s)
    cases["crispr"].append({"construct": s, "fn": "protospacer",
                            "result": guard(lambda: CR.protospacer(record))})

os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump(cases, open(OUT, "w"), indent=0, sort_keys=True)
print({k: len(v) for k, v in cases.items()}, "->", os.path.relpath(OUT), os.path.getsize(OUT) // 1024, "kB")
