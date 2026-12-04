"""Golden cases for Bio.ExPASy's four flat-file parsers -> packages/expasy/test/golden/*.json

ENZYME, PROSITE, the PROSITE documentation (Prodoc) and Cellosaurus are each a text file of records made of
two-letter line codes. Biopython is given hand-written files here, whole and edited a line or a character at
a time, and asked for every record with `parse` and for the only record with `read`; for the two record
classes that have them, the `str()` and `repr()` of each record are recorded as well.

The files are written for this generator in the layout of the databases; nothing is fetched from ExPASy.
"""
import os, random

from Bio.ExPASy import Enzyme, Prodoc, Prosite, cellosaurus
from textcases import Handles, call, collect, jsonable, mutants, write

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "packages", "expasy", "test", "golden")
rnd = random.Random(1993)
handles = Handles()

ENZYME = """CC   -----------------------------------------------------------------------
CC
CC   ENZYME nomenclature database
CC
CC   -----------------------------------------------------------------------
//
ID   1.1.1.1
DE   alcohol dehydrogenase.
AN   aldehyde reductase.
AN   ADH
AN   continued name.
CA   (1) a primary alcohol + NAD(+) = an aldehyde + NADH + H(+)
CA   (2) a secondary alcohol + NAD(+) = a ketone + NADH + H(+)
CF   Zn(2+) or Fe cation.
CF   Second cofactor line.
CC   -!- Acts on primary or secondary alcohols or hemi-acetals with very
CC       broad specificity.
CC   -!- The animal, but not the yeast, enzyme acts also on cyclic secondary
CC       alcohols.
PR   PROSITE; PDOC00058;
PR   PROSITE; PDOC00059;
DR   P07327, ADH1A_HUMAN;  P28469, ADH1A_MACMU;  Q5RBP7, ADH1A_PONAB;
DR   P25405, ADH1A_SAAHA;  P00325, ADH1B_HUMAN;
//
ID   1.1.1.2
DE   alcohol dehydrogenase
DE   (NADP(+)).
CA   an alcohol + NADP(+) = an aldehyde + NADPH + H(+).
DR   Q6AZW2, A1A1A_DANRE;
//
ID   3.4.21.4
//
"""

CELLOSAURUS = """----------------------------------------------------------------------------
        Cellosaurus: a knowledge resource on cell lines
----------------------------------------------------------------------------
ID   #15310-LN
AC   CVCL_E548
AS   CVCL_KA96
SY   15310-LN
DR   dbMTB; MTB:10142
DR   Wikidata; Q54398957
RX   PubMed=15677628;
WW   http://example.org/cell/15310
CC   Derived from metastatic site: Lymph node.
CC   Part of: Cancer panel.
ST   Source(s): PubMed=25877200
ST   Amelogenin: X
DI   NCIt; C4017; Breast ductal carcinoma
OX   NCBI_TaxID=9606; ! Homo sapiens
HI   CVCL_E549 ! 15310MT
OI   CVCL_E550 ! 15310-PT
SX   Female
AG   Age unspecified
CA   Cancer cell line
DT   Created: 22-10-12; Last updated: 05-10-23; Version: 9
//
ID   #W7079
AC   CVCL_
AC   R374
OX   NCBI_TaxID=9606; ! Homo sapiens
CA   Transformed
CA    cell line
//
ID   XP3OS
//
"""

PRODOC = """{PDOC00100}
{PS00107; PROTEIN_KINASE_ATP}
{PS00108; PROTEIN_KINASE_ST}
{BEGIN}
******************************************
* Protein kinases signatures and profile *
******************************************

Eukaryotic  protein kinases [1 to 5]  are  enzymes  that  belong  to  a  very
extensive family of proteins.

-Consensus pattern: [LIV]-G-{P}-G-{P}-[FYWMGSTNH]-[SGA]
-Last update: April 2006 / Pattern revised.

[ 1] Hanks S.K., Hunter T.
     "Protein kinases 6. The eukaryotic protein kinase superfamily."
     FASEB J. 9:576-596(1995).
     PubMed=7768349
[ 2] Hunter T.,
     Cooper J.A.
     "Protein kinase classification."
     Meth. Enzymol. 200:3-37(1991).
[E1] https://example.org/kinase/

+------------------------------------------------------------------------+
PROSITE is copyrighted, see prosite_license.html.
+------------------------------------------------------------------------+
{END}

{PDOC00113}
{PS00123; ALKALINE_PHOSPHATASE}
{BEGIN}
Text only.
{END}
//
{PDOC00999}
{BEGIN}
[ 1] Solo A.
     Journal.

Trailing text after the references is not kept.
{END}
"""

PROSITE = """CC   ***********************************************************************
CC   PROSITE protein domain and family database
CC   ***********************************************************************
//
ID   ASN_GLYCOSYLATION; PATTERN.
AC   PS00001;
DT   01-APR-1990 CREATED; 01-APR-1990 DATA UPDATE; 01-APR-1990 INFO UPDATE.
DE   N-glycosylation site.
PA   N-{P}-[ST]-
PA   {P}.
CC   /SITE=1,carbohydrate; /SKIP-FLAG=TRUE; /VERSION=1;
PR   PRU00498;
DO   PDOC00001;
//
ID   ADH_ZINC; PATTERN.
AC   PS00059;
DT   APR-1990 (CREATED); DEC-2004 (DATA UPDATE); MAR-2006 (INFO UPDATE).
DE   Zinc-containing alcohol dehydrogenases signature.
PA   G-H-E-x-{EL}-G-{AP}-x(4)-[GA]-x(2)-[IVSAC].
NR   /RELEASE=49.3,212425;
NR   /TOTAL=233(233); /POSITIVE=228(228); /UNKNOWN=0(0); /FALSE_POS=5(5);
NR   /FALSE_NEG=20; /PARTIAL=3;
CC   /TAXO-RANGE=A?EP?; /MAX-REPEAT=1;
CC   /SITE=2,zinc; /AUTHOR=K_Hofmann; N_Hulo
CC   Automatic scaling using reversed database
DR   P07327, ADH1A_HUMAN, T; P28469, ADH1A_MACMU, T; Q5RBP7, ADH1A_PONAB, T;
DR   P80222, ADH1_ALLMI , P; P20368, ADH1_ZYMMO , N; Q07288, ADH_FRAAN  , F;
DR   Q9S270, YHG1_STRCO , ?;
3D   1A4U; 1A71; 1A72;
RU   Rule text
PP   one;two
DO   PDOC00058;
//
ID   AAA; MATRIX.
AC   PS50293;
DT   01-JUN-2002 CREATED; 01-JUN-2002 DATA UPDATE; 12-OCT-2022 INFO UPDATE.
DE   TPR repeat region circular profile.
MA   /GENERAL_SPEC: ALPHABET='ABCDEFGHIKLMNPQRSTVWYZ'; LENGTH=34;
MA   /DISJOINT: DEFINITION=PROTECT; N1=6; N2=29;
CC   /MATRIX_TYPE=protein_domain; /SCALING_DB=reversed; /FT_KEY=REPEAT; /FT_DESC=TPR;
DO   PDOC50005;
//
"""

FILES = {
    "enzyme": {"all": ENZYME, "one": ENZYME.split("//\n")[1] + "//\n", "none": ENZYME.split("//\n")[0] + "//\n",
               "crlf": ENZYME.replace("\n", "\r\n"), "empty": ""},
    "cellosaurus": {"all": CELLOSAURUS, "one": "ID   A\nAC   CVCL_1\n//\n", "none": CELLOSAURUS[: CELLOSAURUS.index("ID ")],
                    "crlf": CELLOSAURUS.replace("\n", "\r\n"), "empty": ""},
    "prodoc": {"all": PRODOC, "one": PRODOC[: PRODOC.index("{END}") + 6], "blank": "\n//\n\n", "crlf": PRODOC.replace("\n", "\r\n"),
               "empty": "", "trail": PRODOC[: PRODOC.index("{END}") + 6] + "\n"},
    "prosite": {"all": PROSITE, "one": "//\n".join(PROSITE.split("//\n")[1:2]) + "//\n", "none": PROSITE.split("//\n")[0] + "//\n",
                "crlf": PROSITE.replace("\n", "\r\n"), "empty": "", "trail": "ID   A; RULE.\n//\n \n"},
}

JUNK = {
    "enzyme": [
        "", "//", "ID   9.9.9.9", "DE   more.", "AN   name without stop", "AN   name.", "CA   more", "CF   more", "CC   -!- comment",
        "CC       continued", "CC   plain", "CC", "PR   PROSITE; PDOC1;", "PR   OTHER; X;", "PR", "DR   A, B;", "DR   A, B", "DR   A;", "DR",
        "DR   A, B, C;", "DR   ;", "DR   A, B;;;", "XX   unknown", "ID", "I", "DR   A,B;  C , D ;", "PR   PROSITE; PDOC1;;", "AN", "CC   -!-",
        "CC   -!- ", "CC      three", "//x", "ID    ", "DE   x\t ", "DR   A , B\x85;",
    ],
    "cellosaurus": [
        "", "//", "ID   NEW", "AC   CVCL_2", "AS   X", "SY   s; t", "DR   db; id", "DR   db", "DR   a; b; c", "DR", "DR    db ;  id  ", "RX   r",
        "WW   w", "CC   c", "ST   s", "DI   d", "OX   o", "HI   h", "OI   o", "SX   s", "AG   a", "CA   c", "DT   d", "XX   unknown", "ID", "I",
        "//x", "DR   ;", "AC", "CC", "ID    ", "DR   a ;\x85b",
    ],
    "prodoc": [
        "", "//", "{PDOC00001}", "{PDOC00001", "{PS00001; NAME}", "{PS00001; NAME", "{PS00001}", "{PS00001; A; B}", "{BEGIN}", "{END}", "{END} x",
        "[ 3] Author A.,", "[ 3] Author A.", "[E2] http://example.org", "     continued", "    four", "+----", "+---", "text", "[", "[ 3", "[ 3]",
        "[ 3]x", "[ 3]  ", "[E", " ", "{PDOC}", "{", "{PS}", "x{PDOC00001}", "{PDOC00001} ", "     ", "[ 3] A,", "[E2]", "{BEGIN", "{PS00001; NAME} ",
        "[ 3]\tA", "{PS }",
    ],
    "prosite": [
        "", "//", "ID   NEW; PATTERN.", "ID   NEW", "ID   A; B; C.", "ID   NEW; RULE...", "AC   PS1;;", "DT   a CREATED; b DATA UPDATE; c INFO UPDATE.",
        "DT   a (CREATED); b (DATA UPDATE); c (INFO UPDATE)", "DT   a CREATED; b DATA UPDATE.", "DT   a CREATED.", "DT   x; y; z.", "DT   a CREATED; y; z.",
        "DT   a CREATED; b DATA UPDATE; z.", "DT   CREATED; DATA UPDATE; INFO UPDATE.", "DT   a b CREATED; c d DATA UPDATE; e f INFO UPDATE; more.", "DT",
        "DE   d", "PA   x", "MA   m", "PP   a;b;;c", "RU   r", "NR   /RELEASE=1,2;", "NR   /RELEASE=1;", "NR   /RELEASE=1,2,3;", "NR   /RELEASE=1,x;",
        "NR   /FALSE_NEG=x;", "NR   /FALSE_NEG= 7 ;", "NR   /PARTIAL=1_0;", "NR   /TOTAL=1(2);", "NR   /TOTAL=1;", "NR   /TOTAL=1(2)x;", "NR   /TOTAL= 1(2);",
        "NR   /OTHER=1;", "NR   /TOTAL;", "NR   /TOTAL=1=2;", "NR   =;", "NR   ;;", "NR", "NR   /POSITIVE=٣(4);", "NR   /UNKNOWN=3(4); /FALSE_POS=5(6)",
        "CC   /TAXO-RANGE=x; /MAX-REPEAT=2;", "CC   /SITE=1,a;", "CC   /SITE=1;", "CC   /SITE=x,a;", "CC   /SITE=1,a,b;", "CC   /OTHER=1;", "CC   /A=1=2;",
        "CC   no qualifier; /VERSION=2;", "CC   Automatic scaling", "CC   /SKIP-FLAG=FALSE", "CC   /MATRIX_TYPE=m; /SCALING_DB=s; /AUTHOR=a; /FT_KEY=k; /FT_DESC=d;",
        "CC", "DR   A, B, T;", "DR   A, B, X;", "DR   A, B;", "DR   A, B, T, U;", "DR   A, B, ?; C, D, P; E, F, N; G, H, F", "DR   ;;", "DR", "3D   1ABC; 2DEF;;",
        "3D", "PR   a;b;", "DO   PDOC1;;", "XX   unknown", "ID", "I", "//x", "  ", "CC   /SITE= 4 ,x;", "CC    /VERSION=1;", "DR    A\x85, B , T ;", "DT   .",
        "NR   /TOTAL=12(34)(5);", "CC   /SITE=1_0,a;",
    ],
}
CHARS = [" ", ";", ",", "=", "x", "/", ".", "(", ")", "}", "{", "]", "[", "\t", "", "-", "E", "0", " ", "\r", "+", "  "]
COUNT = {"enzyme": 420, "cellosaurus": 380, "prodoc": 480, "prosite": 620}


def enc_dict(record):
    """An ENZYME or Cellosaurus record: its keys and values in order, and its two string forms."""
    if record is None:
        return None
    return {"items": [[k, jsonable(v)] for k, v in record.items()], "str": str(record), "repr": repr(record)}


def enc_prodoc(record):
    """A Prodoc record, with its references."""
    if record is None:
        return None
    out = jsonable(vars(record))
    out["references"] = [jsonable(vars(r)) for r in record.references]
    return out


def enc_prosite(record):
    """A PROSITE record: every attribute it has, which for the comment qualifiers is only those the file gave."""
    return None if record is None else jsonable(vars(record))


MODULES = {
    "enzyme": (Enzyme, enc_dict, ["parse", "read", "Record.__init__", "Record.__repr__", "Record.__str__"]),
    "cellosaurus": (cellosaurus, enc_dict, ["parse", "read", "Record.__init__", "Record.__repr__", "Record.__str__"]),
    "prodoc": (Prodoc, enc_prodoc, ["parse", "read", "Record.__init__", "Reference.__init__"]),
    "prosite": (Prosite, enc_prosite, ["parse", "read", "Record.__init__"]),
}

for name, (mod, enc, used) in MODULES.items():
    cases = []

    def add(src, text):
        """One case: every record `parse` gives, and what `read` makes of the same file."""
        def parsed():
            with handles.open(text) as h:
                yield from mod.parse(h)

        def only():
            with handles.open(text) as h:
                return mod.read(h)

        cases.append({"src": src, "parse": collect(parsed, enc), "read": call(only, enc)})

    for key, text in FILES[name].items():
        add([key], text)
    for src, text in mutants(rnd, "all", FILES[name]["all"], JUNK[name], CHARS, COUNT[name]):
        add(src, text)
    for src, text in mutants(rnd, "one", FILES[name]["one"], JUNK[name], CHARS, COUNT[name] // 3):
        add(src, text)
    for src, text in mutants(rnd, "crlf", FILES[name]["crlf"], JUNK[name], CHARS, 40):
        add(src, text)
    write(os.path.join(OUT, f"{name}.json"), {"files": FILES[name], "cases": cases, "used": used})
    excs = {}
    for c in cases:
        for k in ("parse", "read"):
            if "exc" in c[k]:
                e = c[k]["exc"]
                excs.setdefault((e[0], e[1].split("\n")[0][:60]), 0)
                excs[(e[0], e[1].split("\n")[0][:60])] += 1
    print(f"{name}: {len(cases)} cases")
    if os.environ.get("SHOW"):
        for k, v in sorted(excs.items(), key=lambda kv: -kv[1]):
            print("   ", v, k)
