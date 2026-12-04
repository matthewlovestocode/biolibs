"""Golden cases for Bio.KEGG's three flat-file parsers -> packages/kegg/test/golden/*.json

KEGG's compound, enzyme and gene entries are text records whose lines start with a keyword in a field twelve
characters wide, a line that starts with twelve spaces continuing the keyword above it. Biopython is given
hand-written files here, whole and edited a line or a character at a time, and asked for every record with
`parse`; for enzymes, also for the only record with `read`. Each record is recorded field by field and as the
text `str()` writes it back as.

`str()` wraps long values to KEGG's line width, and that code is exercised separately: records are built
directly, with values chosen to need wrapping in each of the ways the rules allow. For some values Biopython's
wrapping never finishes; those are recorded as hanging, which the port reports as an error.

The files are written for this generator in KEGG's layout; nothing is fetched from KEGG.
"""
import os, random

from Bio.KEGG import Compound, Enzyme, Gene
from textcases import Handles, Hang, call, exc, jsonable, mutants, timed, write

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "packages", "kegg", "test", "golden")
rnd = random.Random(1995)
handles = Handles()

COMPOUND = """ENTRY       C00023                      Compound
NAME        Iron;
            Fe2+;
            Fe(II);
            Ferrous ion
FORMULA     Fe
EXACT_MASS  55.9349
MOL_WEIGHT  55.845
PATHWAY     map00860  Porphyrin metabolism
            map02010  ABC transporters
ENZYME      1.1.3.22        1.13.11.4       1.13.11.5       1.14.11.2
            1.16.1.7        4.99.1.1
DBLINKS     CAS: 7439-89-6
            PubChem: 3325
            ChEBI: 18248 29033
            82664
///
ENTRY       C00017                      Compound
NAME        Protein
FORMULA     C2H4NO2R(C2H2NOR)n
MASS        74.0242
DBLINKS     PubChem: 3319
///
ENTRY       C00099
///
"""

ENZYME = """ENTRY       EC 1.1.1.1                  Enzyme
NAME        alcohol dehydrogenase;
            aldehyde reductase;
            ADH
CLASS       Oxidoreductases;
            Acting on the CH-OH group of donors;
            With NAD+ or NADP+ as acceptor
SYSNAME     alcohol:NAD+ oxidoreductase
REACTION    (1) a primary alcohol + NAD+ = an aldehyde + NADH + H+ [RN:R00623];
            (2) a secondary alcohol + NAD+ = a ketone + NADH + H+ [RN:R00624]
SUBSTRATE   primary alcohol [CPD:C00226];
            NAD+ [CPD:C00003]
PRODUCT     aldehyde [CPD:C00071];
            NADH [CPD:C00004]
INHIBITOR   pyrazole
COFACTOR    Zinc [CPD:C00038]
EFFECTOR    AMP;
COMMENT     A zinc protein. Acts on primary or secondary alcohols or hemi-acetals
            with very broad specificity.
PATHWAY     PATH: map00010  Glycolysis / Gluconeogenesis
            ec00071  Fatty acid degradation
GENES       HSA: 124(ADH1A) 125(ADH1B) 126(ADH1C)
            127(ADH4)
            PTR: 461394(ADH4)
            ECOLI: b0356(frmA)
DISEASE     MIM: 103700 Alcohol dehydrogenase
            deficiency
            OTHER: 1 Name
STRUCTURES  PDB: 1A4U  1A71  1A72
            1ADB  1ADC
DBLINKS     ExplorEnz - The Enzyme Database: 1.1.1.1
            IUBMB Enzyme Nomenclature: 1.1.1.1
            more
///
ENTRY       EC 1.1.1.62                 Enzyme
NAME        17beta-estradiol 17-dehydrogenase
CLASS       Oxidoreductases
///
"""

GENE = """ENTRY       b1174             CDS       E.coli
NAME        minE
DEFINITION  cell division topological specificity factor
ORTHOLOGY   K03608  cell division topological specificity factor
ORGANISM    eco  Escherichia coli K-12 MG1655
POSITION    complement(1224279..1224545)
MOTIF       Pfam: MinE
            PROSITE: PS1
DBLINKS     NCBI-GI: 16129137
            NCBI-GeneID: 945741
            UniProt: P0A734
            Q2MBH2
AASEQ       88
            MALLDFFLSRKKNTANIAKERLQIIVAERRRSDAEPHYLPQLRKDILEVICKYVQIDPEM
///
ENTRY       b1175             CDS       E.coli
NAME        minD; minB
DEFINITION  membrane ATPase of the MinC-MinD-MinE system
///
"""

FILES = {
    "compound": {"all": COMPOUND, "one": COMPOUND[: COMPOUND.index("///") + 4], "crlf": COMPOUND.replace("\n", "\r\n"), "empty": "", "open": "ENTRY       C1\n"},
    "enzyme": {"all": ENZYME, "one": ENZYME[: ENZYME.index("///") + 4], "crlf": ENZYME.replace("\n", "\r\n"), "empty": "", "open": "ENTRY       EC 1\n"},
    "gene": {"all": GENE, "one": GENE[: GENE.index("///") + 4], "crlf": GENE.replace("\n", "\r\n"), "empty": "", "open": "ENTRY       b1\n"},
}

COMMON = ["", "///", "/// more", "            ", "            continued", "           eleven", "ENTRY", "ENTRY       ", "ENTRY       X", "NAME        n;",
          "NAME        ;n;;", "UNKNOWN     x", "DBLINKS     DB: 1 2", "DBLINKS     nocolon", "DBLINKS     A: B: C", "DBLINKS     DB:1", "DBLINKS     :",
          "             x\x85", "ENTRY        ", "x", "            a  b"]
JUNK = {
    "compound": COMMON + ["ENTRY       C9    Compound", "PATHWAY     map1  Name", "PATHWAY     map1 Name", "PATHWAY     a  b  c", "PATHWAY     ",
                          "ENZYME      1.1.1.1         2.2.2.2", "ENZYME      1.1.1.1 2.2.2.2 3.3.3.3 4.4.4.4 5.5.5.5", "ENZYME      ", "FORMULA     H2O",
                          "MASS        1.0", "EXACT_MASS  2.0", "FORMULA", "MASS        "],
    "enzyme": COMMON + ["ENTRY       EC 9.9.9.9", "ENTRY       EC", "CLASS       c", "COFACTOR    c", "COMMENT     c", "DISEASE     DB: 1 name", "DISEASE     DB: 1",
                        "DISEASE     DB:", "DISEASE     more", "DISEASE     A: B: C", "EFFECTOR    e;", "GENES       HSA: 1(a) 2(b)", "GENES       ECOLI: 1(a)",
                        "GENES       1(a) 2", "GENES       TOOLONG: 1", "GENES       AB: 1", "GENES       HSA: 1(a)(b) (c)", "INHIBITOR   i;", "PATHWAY     PATH: map1  Name",
                        "PATHWAY     PATH: map1", "PATHWAY     ec1  Name here", "PATHWAY     ec1", "PATHWAY     ", "PATHWAY     PATH:map1 n", "PRODUCT     p;", "REACTION    r;",
                        "STRUCTURES  PDB: 1ABC  2DEF", "STRUCTURES  1ABC", "STRUCTURES  PDB:", "SUBSTRATE   s;", "SYSNAME     s;", "GENES       ", "DISEASE     ",
                        "GENES       HSA:1", "STRUCTURES  PDBX: 1"],
    "gene": COMMON + ["ENTRY       b9   CDS", "DEFINITION  d", "ORTHOLOGY   K1  name", "ORTHOLOGY   K1 name", "ORTHOLOGY   a  b  c", "ORGANISM    eco  E. coli",
                      "ORGANISM    eco", "POSITION    1..2", "MOTIF       Pfam: A B", "MOTIF       Pfam:A", "MOTIF       a: b: c", "MOTIF       ", "DBLINKS     DB:  1",
                      "DBLINKS     a: b: c", "ORTHOLOGY   ", "DBLINKS     DB:x"],
}
CHARS = [" ", ";", ":", "x", "(", "/", "\t", "", "  ", "E", " ", "\r", "1"]
COUNT = {"compound": 420, "enzyme": 620, "gene": 420}
MODULES = {"compound": Compound, "enzyme": Enzyme, "gene": Gene}


def text_of(record):
    """What `str()` writes a record as: {"v": text}, {"exc": ...}, or {"hang": true} if it never finishes."""
    try:
        return {"v": timed(lambda: str(record))}
    except Hang:
        return {"hang": True}
    except Exception as e:
        return {"exc": exc(e)}


def enc(record):
    """A record's attributes, and its text."""
    return {"fields": jsonable(vars(record)), "str": text_of(record)}


def collect(make):
    """Run a parser to its end, as textcases.collect does, with `enc`."""
    out = []
    try:
        for r in make():
            out.append(enc(r))
    except Exception as e:
        return {"out": out, "exc": exc(e)}
    return {"out": out}


# Values for the fields of records built directly, so that `str()` has wrapping to do.
WORDS = ["alpha", "beta-gamma", "N-acetyl-D-glucosamine", "x", "(2S)-2-amino-3-hydroxypropanoate", "+", "=", "a,b", "NAD+", "H2O", "poly(ribitol phosphate)"]


def sentence(n, sep=" "):
    """About `n` characters of words joined by `sep`."""
    out = rnd.choice(WORDS)
    while len(out) < n:
        out += sep + rnd.choice(WORDS)
    return out


def value():
    """A string for a field: short, long with spaces, long with hyphens only, long and unbroken, or odd."""
    kind = rnd.randrange(9)
    if kind == 0:
        return rnd.choice(WORDS)
    if kind == 1:
        return sentence(rnd.choice((60, 67, 68, 69, 75, 140, 300)))
    if kind == 2:
        return sentence(rnd.choice((70, 150)), "-")
    if kind == 3:
        return "Q" * rnd.choice((67, 68, 69, 70, 136, 137, 200))
    if kind == 4:
        return sentence(rnd.choice((80, 160)), " + ")
    if kind == 5:
        return sentence(40) + " = " + sentence(60, " + ")
    if kind == 6:
        return sentence(30) + "\n" + sentence(90) + "\r\n" + sentence(10)
    if kind == 7:
        return " " + sentence(80) + " "
    return sentence(50) + "W" * 80 + " " + sentence(40, "  ")


def ids(n):
    """A list of short identifiers."""
    return ["%s%05d" % (rnd.choice("ABCP"), rnd.randrange(100000)) for _ in range(n)]


def built(kind):
    """A record made directly and what was put in it, as (record, [[field, value], ...])."""
    mod = MODULES[kind]
    record, fields = mod.Record(), []

    def put(name, v):
        setattr(record, name, v)
        fields.append([name, jsonable(v)])

    put("entry", rnd.choice(["C00001", "1.1.1.1", "b0001", "", "x" * 90]))
    put("name", [value() for _ in range(rnd.randrange(4))])
    links = [(rnd.choice(["CAS", "PubChem", "A long database name"]), ids(rnd.choice((1, 2, 12, 30)))) for _ in range(rnd.randrange(3))]
    put("dblinks", links)
    if kind == "compound":
        put("formula", rnd.choice(["", "C6H12O6", "C" * 100]))
        put("mass", rnd.choice(["", "180.0634"]))
        put("pathway", [("PATH", "map%05d" % rnd.randrange(99999), value()) for _ in range(rnd.randrange(3))])
        put("enzyme", [value() for _ in range(rnd.randrange(3))])
        put("structures", [("PDB", ids(rnd.choice((1, 3, 20)))) for _ in range(rnd.randrange(3))])
    elif kind == "enzyme":
        for name in ("classname", "sysname", "reaction", "substrate", "product", "inhibitor", "cofactor", "effector", "comment"):
            put(name, [value() for _ in range(rnd.randrange(3))])
        put("pathway", [("PATH", "map%05d" % rnd.randrange(99999), value()) for _ in range(rnd.randrange(3))])
        put("genes", [(rnd.choice(["HSA", "ECOLI"]), ids(rnd.choice((1, 4, 25)))) for _ in range(rnd.randrange(3))])
        put("disease", [("MIM", "%06d" % rnd.randrange(999999), value()) for _ in range(rnd.randrange(3))])
        put("structures", [("PDB", ids(rnd.choice((1, 3, 20)))) for _ in range(rnd.randrange(3))])
    else:
        put("definition", value())
    return record, fields


for kind, mod in MODULES.items():
    cases = []

    def add(src, text):
        """One case: every record `parse` gives and, for enzymes, what `read` makes of the same file."""
        def parsed():
            with handles.open(text) as h:
                yield from mod.parse(h)

        case = {"src": src, "parse": collect(parsed)}
        if kind == "enzyme":
            def only():
                with handles.open(text) as h:
                    return mod.read(h)
            case["read"] = call(only, enc)
        cases.append(case)

    for key, text in FILES[kind].items():
        add([key], text)
    for src, text in mutants(rnd, "all", FILES[kind]["all"], JUNK[kind], CHARS, COUNT[kind]):
        add(src, text)
    for src, text in mutants(rnd, "one", FILES[kind]["one"], JUNK[kind], CHARS, COUNT[kind] // 4):
        add(src, text)
    for src, text in mutants(rnd, "crlf", FILES[kind]["crlf"], JUNK[kind], CHARS, 30):
        add(src, text)

    records = []
    for _ in range(260):
        record, fields = built(kind)
        records.append({"set": fields, "str": text_of(record)})
    empty = mod.Record()
    records.append({"set": [], "str": text_of(empty), "fields": jsonable(vars(empty))})

    used = ["parse", "Record.__init__", "Record.__str__"] + (["read"] if kind == "enzyme" else [])
    write(os.path.join(OUT, f"{kind}.json"), {"files": FILES[kind], "cases": cases, "records": records, "used": used})
    hangs = sum(1 for r in records if "hang" in r["str"]) + sum(1 for c in cases for r in c["parse"]["out"] if "hang" in r["str"])
    excs = {}
    for c in cases:
        for k in ("parse", "read"):
            if k in c and "exc" in c[k]:
                key = (c[k]["exc"][0], c[k]["exc"][1][:70])
                excs[key] = excs.get(key, 0) + 1
    print(f"{kind}: {len(cases)} files, {len(records)} built records, {hangs} whose text never finishes")
    if os.environ.get("SHOW"):
        for k, v in sorted(excs.items(), key=lambda kv: -kv[1]):
            print("   ", v, k)
