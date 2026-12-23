"""Golden cases for Bio.SCOP (the Structural Classification of Proteins).

Nine groups, covering all three of the module's jobs -- the parsable files, the hierarchy they build,
and the ASTRAL database beside it:

* `residues`: `Residues`, a domain definition read and written back.
* `records`: the CLA, DES, DOM and HIE records: every field, the string form, and each way a line can
  be malformed.
* `index`: `Cla.Index` and `Raf.SeqMapIndex`, which record a byte offset per line and re-read it.
* `raf`: `SeqMap` -- the header, the residues, `index`, slicing, `extend` and `+` (which shares a list
  with the map on its left), and `getAtoms` against a PDB file.
* `scop`: the hierarchy built from the three files: every accessor, every ascendent and descendent, the
  three files written back out, and the ways building it fails.
* `sccs`: `cmp_sccs` and `parse_domain`, SCOP's shorthand ordered and read.
* `astral`: the sequences and the clusterings, from a FASTA file and from a directory.
* `sql`: the MySQL backend of both classes, against a stub handle that answers from the same mini
  hierarchy. Each case records every statement in order, the rows handed back, and what was built from
  them, so a port is held to Biopython's own SQL and its own order of asking.
* `files`: the names Biopython builds for the parsable files and the ASTRAL files of a release.

Nothing here goes through a Python set, so the cases need no hash-seed sweep.

-> packages/scop/test/golden/scop.json
"""
import io, json, os, tempfile, warnings

from Bio import SCOP
from Bio.SCOP import Astral, Cla, Des, Dom, Hie, Raf, Residues, Scop, cmp_sccs, parse_domain

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "packages", "scop", "test", "golden", "scop.json")

# --- the mini SCOP release every hierarchy case is built from -------------------------------------
# Real identifiers and descriptions from SCOP 1.75: two classes, seven levels, four domains.

DES_TEXT = "\n".join([
    "# dir.des.scop.txt_1.75",
    "46456\tcl\ta\t-\tAll alpha proteins",
    "46457\tcf\ta.1\t-\tGlobin-like",
    "46458\tsf\ta.1.1\t-\tGlobin-like",
    "46459\tfa\ta.1.1.1\t-\tTruncated hemoglobin",
    "46460\tdm\ta.1.1.1\t-\tProtozoan/bacterial hemoglobin",
    "46461\tsp\ta.1.1.1\t-\tParamecium caudatum",
    "14982\tpx\ta.1.1.1\td1dlwa_\t1dlw A:",
    "46462\tsp\ta.1.1.1\t-\tMycobacterium tuberculosis, HbN",
    "14983\tpx\ta.1.1.1\td1idra_\t1idr A:",
    "46463\tfa\ta.1.1.2\t-\tGlobins",
    "46464\tdm\ta.1.1.2\t-\tHemoglobin, alpha-chain",
    "46465\tsp\ta.1.1.2\t-\tHorse (Equus caballus)",
    "14984\tpx\ta.1.1.2\td1hdab_\t1hda B:",
    "48724\tcl\tb\t-\tAll beta proteins",
    "48725\tcf\tb.1\t-\tImmunoglobulin-like beta-sandwich",
    "49265\tsf\tb.1.2\t-\tFibronectin type III",
    "49266\tfa\tb.1.2.1\t-\tFibronectin type III",
    "49267\tdm\tb.1.2.1\t-\tFibronectin type III",
    "49268\tsp\tb.1.2.1\t-\tHuman (Homo sapiens)",
    "21953\tpx\tb.1.2.1\td1dan.1\t1dan T:,U:91-106",
]) + "\n"

HIE_TEXT = "\n".join([
    "# dir.hie.scop.txt_1.75",
    "0\t-\t46456,48724",
    "46456\t0\t46457",
    "46457\t46456\t46458",
    "46458\t46457\t46459,46463",
    "46459\t46458\t46460",
    "46460\t46459\t46461,46462",
    "46461\t46460\t14982",
    "14982\t46461\t-",
    "46462\t46460\t14983",
    "14983\t46462\t-",
    "46463\t46458\t46464",
    "46464\t46463\t46465",
    "46465\t46464\t14984",
    "14984\t46465\t-",
    "48724\t0\t48725",
    "48725\t48724\t49265",
    "49265\t48725\t49266",
    "49266\t49265\t49267",
    "49267\t49266\t49268",
    "49268\t49267\t21953",
    "21953\t49268\t-",
]) + "\n"

CLA_TEXT = "\n".join([
    "# dir.cla.scop.txt_1.75",
    "d1dlwa_\t1dlw\tA:\ta.1.1.1\t14982\tcl=46456,cf=46457,sf=46458,fa=46459,dm=46460,sp=46461,px=14982",
    "d1idra_\t1idr\tA:\ta.1.1.1\t14983\tcl=46456,cf=46457,sf=46458,fa=46459,dm=46460,sp=46462,px=14983",
    "d1hdab_\t1hda\tB:\ta.1.1.2\t14984\tcl=46456,cf=46457,sf=46458,fa=46463,dm=46464,sp=46465,px=14984",
    "d1dan.1\t1dan\tT:,U:91-106\tb.1.2.1\t21953\tcl=48724,cf=48725,sf=49265,fa=49266,dm=49267,sp=49268,px=21953",
]) + "\n"

DOM_TEXT = "\n".join([
    "d1sctg_\t1sct\tg:\t1.001.001.001.001.001",
    "d1scth_\t1sct\th:\t1.001.001.001.001.001",
    "d1flp__\t1flp\t-\t1.001.001.001.001.002",
    "d1moh__\t1moh\t-\t1.001.001.001.001.002",
]) + "\n"

ASTRAL_FASTA = "\n".join([
    ">d1dlwa_ a.1.1.1 (A:) Protozoan/bacterial hemoglobin {Paramecium caudatum}",
    "SLFEQLGGQAAVQAVTAQFYANIQADATVATFFNGIDMPNQTNKTAAFLCAALGGPNAWTGRNLKEVHANMGVSNAQFTTVIGHLRSALTGAGVAAALVEQTVAVAETVRGDVVTV",
    ">d1idra_ a.1.1.1 (A:) Protozoan/bacterial hemoglobin {Mycobacterium tuberculosis, HbN}",
    "PEQKTLIQESWHRIAGHQEDYGAEVLTRMFSAFPSTKTYFPHFDLHHDSEQIRHHGKKVVTALGEAVKHLDDLSTLNDTLSELSELHCDKLHVDPENFRLLGNVLVCVLAHHFGKEFTPPVQAAYQKVVAGVANALAHKYH",
    ">d1hdab_ a.1.1.2 (B:) Hemoglobin, alpha-chain {Horse (Equus caballus)}",
    "VQLSGEEKAAVLALWDKVNEEEVGGEALGRLLVVYPWTQRFFDSFGDLSNPGAVMGNPKVKAHGKKVLHSFGEGVHHLDNLKGTFAALSELHCDKLHVDPENFRLLGNVLVVVLARHFGKDFTPELQASYQKVVAGVANALAHKYH",
    ">d1dan.1 b.1.2.1 (T:,U:91-106) Fibronectin type III {Human (Homo sapiens)}",
    "ALRPSSFTNKITFAEVDQAALLQALQRYTNAFSSVLKRTCDHKPTHSEVT",
]) + "\n"

# The ASTRAL clusterings, as `.id` files of SCOP identifiers. Every level a release ships gets one, so
# that `writeToSQL`, which walks all of them, has a whole directory to walk.
ID40_TEXT = "d1dlwa_\nd1hdab_\nd1dan.1\n"
EV5_TEXT = "d1dlwa_\nd1idra_\n"
ALL_SIDS = "d1dlwa_\nd1idra_\nd1hdab_\nd1dan.1\n"

DIR_PATH = "/data/scop"
VERSION = "1.75"
SEQ_DIR = f"{DIR_PATH}/scopseq-{VERSION}"
DIR_FILES = {
    f"{DIR_PATH}/dir.cla.scop.txt_{VERSION}": CLA_TEXT,
    f"{DIR_PATH}/dir.des.scop.txt_{VERSION}": DES_TEXT,
    f"{DIR_PATH}/dir.hie.scop.txt_{VERSION}": HIE_TEXT,
    f"{SEQ_DIR}/astral-scopdom-seqres-all-{VERSION}.fa": ASTRAL_FASTA,
    **{f"{SEQ_DIR}/astral-scopdom-seqres-sel-gs-bib-{i}-{VERSION}.id":
       (ID40_TEXT if i == 40 else ALL_SIDS) for i in SCOP.astralBibIds},
    **{f"{SEQ_DIR}/astral-scopdom-seqres-sel-gs-e100m-{SCOP.astralEv_to_file[e]}-{VERSION}.id":
       (EV5_TEXT if e == 1e-5 else ALL_SIDS) for e in SCOP.astralEvs},
}

# A PDB fragment for getAtoms: three residues of chain A of 1dlw, and one of chain B.
PDB_TEXT = "\n".join([
    "HEADER    OXYGEN TRANSPORT                        1DLW",
    "ATOM      1  N   SER A   1      10.000  10.000  10.000  1.00 20.00           N",
    "ATOM      2  CA  SER A   1      11.000  10.000  10.000  1.00 20.00           C",
    "ATOM      3  N   LEU A   2      12.000  10.000  10.000  1.00 20.00           N",
    "ATOM      4  N   PHE A   3      13.000  10.000  10.000  1.00 20.00           N",
    "ATOM      5  N   GLY B   1      14.000  10.000  10.000  1.00 20.00           N",
    "HETATM    6  O   HOH A   4      15.000  10.000  10.000  1.00 20.00           O",
    "END",
]) + "\n"


def raf_line(pdbid="1dlw", chain="A", version="0.01", date="010101", flags="000000",
             res=(("1", "s", "s"), ("2", "l", "l"), ("3", "f", "f"))):
    """One RAF record, laid out as the format has it: a 38 character header, then 7 per residue."""
    head = f"{pdbid}{chain} {version}    {date} {flags}".ljust(38)
    assert len(head) == 38, len(head)
    return head + "".join(f"{r[0]:>5}{r[1]}{r[2]}" for r in res)


RAF_TEXT = "\n".join([
    raf_line("1dlw", "A"),
    raf_line("1dlw", "B", res=(("1", "g", "g"), ("2", "a", "a"))),
    raf_line("1idr", "A", res=(("1", "p", "p"), ("2", "e", "e"), ("3", "q", "q"), ("4", ".", "k"))),
    raf_line("1dan", "T", res=(("1", "a", "a"), ("2", "l", "l"))),
]) + "\n"


# --- encoders -------------------------------------------------------------------------------------

def tname(e):
    """The exception name a port raises. @biolibs/core has an AttributeError of its own, so where
    Bio.SCOP reaches for an attribute that was never set the port raises that, message and all."""
    return type(e).__name__


def emsg(e):
    """The message to compare. A KeyError's is the key itself, as Python's own `args` has it."""
    if isinstance(e, KeyError) and e.args:
        return str(e.args[0])
    return str(e)


def enc_residues(r):
    """A Residues object: its PDB id, its fragments, and the definition written back out."""
    if r is None:
        return None
    return {"pdbid": r.pdbid, "fragments": [list(f) for f in r.fragments], "str": str(r)}


def enc_cla(rec):
    """One CLA record."""
    return {"sid": rec.sid, "residues": enc_residues(rec.residues), "sccs": rec.sccs,
            "sunid": rec.sunid, "hierarchy": {k: str(v) for k, v in rec.hierarchy.items()},
            "str": str(rec)}


def enc_des(rec):
    """One DES record."""
    return {"sunid": rec.sunid, "nodetype": rec.nodetype, "sccs": rec.sccs, "name": rec.name,
            "description": rec.description, "str": str(rec)}


def enc_dom(rec):
    """One DOM record. Its `residues` starts life as an empty list rather than a Residues."""
    residues = enc_residues(rec.residues) if isinstance(rec.residues, Residues.Residues) else None
    return {"sid": rec.sid, "residues": residues, "hierarchy": rec.hierarchy, "str": str(rec)}


def enc_hie(rec):
    """One HIE record."""
    return {"sunid": str(rec.sunid), "parent": str(rec.parent),
            "children": [str(c) for c in rec.children], "str": str(rec)}


def enc_seqmap(sm):
    """One RAF sequence map: its header and every residue of it."""
    if sm is None:
        return None
    return {"pdbid": sm.pdbid, "datestamp": sm.pdb_datestamp, "version": sm.version, "flags": sm.flags,
            "res": [[r.chainid, r.resid, r.atom, r.seqres] for r in sm.res]}


def enc_node(n):
    """One node of the hierarchy, with its relatives named by sunid rather than followed."""
    if n is None:
        return None
    out = {"sunid": str(n.sunid), "sccs": n.sccs, "type": n.type, "description": n.description,
           "str": str(n)}
    parent = n.parent
    out["parent"] = None if parent is None or parent == "" else str(
        parent.sunid if hasattr(parent, "sunid") else parent)
    out["children"] = [str(c.sunid if hasattr(c, "sunid") else c) for c in n.children]
    if hasattr(n, "sid"):
        out["sid"] = n.sid
        out["residues"] = enc_residues(n.residues)
    return out


SCRUB = []


def _scrub(text):
    """Rewrite a temporary path as the one the test uses, so the golden file is the same every run."""
    if text is None:
        return None
    for actual, stand_in in SCRUB:
        text = text.replace(actual, stand_in)
    return text


def guard(fn):
    """Run a case, recording either what it answered or the exception it raised, plus anything printed."""
    out = {}
    buf = io.StringIO()
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        try:
            import contextlib
            with contextlib.redirect_stdout(buf):
                out["value"] = fn()
        except Exception as e:  # noqa: BLE001 -- every failure is part of the recorded behaviour
            out["error"] = tname(e)
            out["message"] = emsg(e)
    if "message" in out:
        out["message"] = _scrub(out["message"])
    # ResourceWarnings are Python's own, raised whenever the collector gets round to a file Biopython
    # left open; they say nothing about what the library does and do not arrive at a fixed point.
    kept = [w for w in caught if w.category.__name__ != "ResourceWarning"]
    if kept:
        out["warnings"] = [[w.category.__name__, _scrub(str(w.message))] for w in kept]
    if buf.getvalue():
        out["stdout"] = buf.getvalue()
    return out


CASES = []

# The statements the last case sent through the database stub, picked up by `case`.
LAST_SQL = []


def case(kind, name, fn, **extra):
    """Record one case under a group, with the statements it sent if it went through the stub."""
    global LAST_SQL
    LAST_SQL = []
    record = {"kind": kind, "name": name, **extra, **guard(fn)}
    if kind == "sql":
        record["sql"] = LAST_SQL
    CASES.append(record)


# --- helpers the cases call -----------------------------------------------------------------------

def _pdbid_after():
    """A definition with its PDB id filled in afterwards, as every file reader does."""
    r = Residues.Residues("A:1-100")
    r.pdbid = "1bba"
    return r


def _raf_seqmap_object():
    """getSeqMap handed a Residues object rather than a string."""
    with tempfile.NamedTemporaryFile("w", suffix=".raf", delete=False) as f:
        f.write(RAF_TEXT)
        path = f.name
    try:
        index = Raf.SeqMapIndex(path)
        return enc_seqmap(index.getSeqMap(Residues.Residues("1dlw A:1-2")))
    finally:
        os.unlink(path)


def _slice_original():
    """Slicing leaves the map it came from alone; the two no longer share a residue list."""
    a = Raf.SeqMap(raf_line())
    s = a[0:2]
    return {"left": enc_seqmap(a), "slice": enc_seqmap(s), "shared": s.res is a.res}


def _append_res():
    """A residue appended by hand, which is how a map is built without a line."""
    a = Raf.SeqMap(raf_line())
    r = Raf.Res()
    r.chainid, r.resid, r.atom, r.seqres = "A", "4", "G", "G"
    a.append(r)
    return enc_seqmap(a)


def _extend(left, right):
    """`extend` in place, with both maps recorded afterwards."""
    a, b = Raf.SeqMap(left), Raf.SeqMap(right)
    a.extend(b)
    return {"left": enc_seqmap(a), "right": enc_seqmap(b)}


def _add(left, right):
    """`+`, which copies the left map by sharing its residue list and then extends that list."""
    a, b = Raf.SeqMap(left), Raf.SeqMap(right)
    c = a + b
    return {"left": enc_seqmap(a), "right": enc_seqmap(b), "sum": enc_seqmap(c),
            "shared": c.res is a.res}


def _extend_other(left, other):
    """`extend` given something that is not a sequence map."""
    a = Raf.SeqMap(left)
    a.extend(other)
    return enc_seqmap(a)


def _add_self(line):
    """A map added to itself."""
    a = Raf.SeqMap(line)
    c = a + a
    return {"left": enc_seqmap(a), "sum": enc_seqmap(c)}


def _iadd(left, right):
    """`+=`, which is `extend` with the map handed back."""
    a, b = Raf.SeqMap(left), Raf.SeqMap(right)
    a += b
    return enc_seqmap(a)


def _get_atoms(line):
    """The ATOM and HETATM records a map pulls out of a PDB file."""
    out = io.StringIO()
    Raf.SeqMap(line).getAtoms(io.StringIO(PDB_TEXT), out)
    return out.getvalue()


def _write(which):
    """One of the three files written back out of the mini hierarchy."""
    out = io.StringIO()
    getattr(built(), f"write_{which}")(out)
    return out.getvalue()


# --- residues -------------------------------------------------------------------------------------

RESIDUE_STRINGS = [
    "", "-", "(-)", "1bba", "1bba -", "1bba (-)", "A:", "A:1-100", "1bba A:1-100",
    "(1bba A:10-20,B:)", "1bba A:10-20,B:", "T:,U:91-106", "1dan T:,U:91-106", "-1-100",
    "1bba A:-1-100", "A:1a-100b", "1bba_A:1-100", "1bba_", "155c_", "  1bba A:1-10  ",
    "1-70", "d1tpt_1", "A:,B:,C:", "1bba A:1-100,A:200-300", "1000-2000", "A:1000a-2000b",
    "X:", "x:", "1BBA A:1-10", "1bba  A:1-10", "(A:1-10)", "((A:1-10))", "A:1-10)", "A::1-10",
    "A:1-10,", ",A:1-10", "1bba A:1-10,,B:", "AA:1-10", "1:", "1bba 1:1-10",
]

for text in RESIDUE_STRINGS:
    case("residues", f"parse {text!r}", lambda t=text: enc_residues(Residues.Residues(t)),
         op="parse", args=[text])

case("residues", "no argument", lambda: enc_residues(Residues.Residues()), op="empty", args=[])
case("residues", "None", lambda: enc_residues(Residues.Residues(None)), op="none", args=[])
case("residues", "pdbid set after", lambda: enc_residues(_pdbid_after()), op="pdbid-after", args=[])


# --- the four record files ------------------------------------------------------------------------

CLA_LINES = [
    "d1dlwa_\t1dlw\tA:\ta.1.1.1\t14982\tcl=46456,cf=46457,sf=46458,fa=46459,dm=46460,sp=46461,px=14982",
    "d1dan.1\t1dan\tT:,U:91-106\tb.1.2.1\t21953\tcl=48724,px=21953",
    "d1dlwa_\t1dlw\tA:\ta.1.1.1\t14982\tcl=46456\n",
    "d1dlwa_\t1dlw\t-\ta.1.1.1\t14982\tcl=46456",
    "too\tfew\tfields",
    "a\tb\tc\td\te\tf\tg",
    "d1dlwa_\t1dlw\tA:\ta.1.1.1\tnotanumber\tcl=46456",
    "d1dlwa_\t1dlw\tA:\ta.1.1.1\t14982\tcl=notanumber",
    "d1dlwa_\t1dlw\tA:\ta.1.1.1\t14982\tcl",
    "d1dlwa_\t1dlw\tA:\ta.1.1.1\t14982\tcl=1=2",
    "d1dlwa_\t1dlw\tA::1\ta.1.1.1\t14982\tcl=46456",
    "d1dlwa_\t1dlw\tA:\ta.1.1.1\t14982\t",
]
for line in CLA_LINES:
    case("records", f"cla {line!r}", lambda l=line: enc_cla(Cla.Record(l)), op="cla", args=[line])
case("records", "cla empty", lambda: enc_cla(Cla.Record()), op="cla-empty", args=[])
case("records", "cla None", lambda: enc_cla(Cla.Record(None)), op="cla-empty", args=[])
case("records", "cla parse file", lambda: [enc_cla(r) for r in Cla.parse(io.StringIO(CLA_TEXT))],
     op="cla-parse", args=["cla"])
case("records", "cla empty file", lambda: [enc_cla(r) for r in Cla.parse(io.StringIO(""))],
     op="cla-parse", args=["empty"])

DES_LINES = [
    "21953\tpx\tb.1.2.1\td1dan.1\t1dan T:,U:91-106",
    "48724\tcl\tb\t-\tAll beta proteins",
    "49265\tsf\tb.1.2\t-\tFibronectin type III\n",
    "49266\tfa\tb.1.2.1\t-\t",
    "too\tfew\tfields\there",
    "a\tb\tc\td\te\tf",
    "notanumber\tcl\tb\t-\tAll beta proteins",
    "48724\tcl\tb\t-\tAll beta proteins\twith an extra field",
    "1\tpx\ta\t-\td",
]
for line in DES_LINES:
    case("records", f"des {line!r}", lambda l=line: enc_des(Des.Record(l)), op="des", args=[line])
case("records", "des empty", lambda: enc_des(Des.Record()), op="des-empty", args=[])
case("records", "des parse file", lambda: [enc_des(r) for r in Des.parse(io.StringIO(DES_TEXT))],
     op="des-parse", args=["des"])

DOM_LINES = [
    "d1sctg_\t1sct\tg:\t1.001.001.001.001.001",
    "d1flp__\t1flp\t-\t1.001.001.001.001.002",
    "d1dan.1\t1dan\tT:,U:91-106\t1.001.001.001.001.003\n",
    "too\tfew",
    "a\tb\tc\td\te",
    "d1sctg_\t1sct\tg::\t1.001",
]
for line in DOM_LINES:
    case("records", f"dom {line!r}", lambda l=line: enc_dom(Dom.Record(l)), op="dom", args=[line])
case("records", "dom empty", lambda: enc_dom(Dom.Record()), op="dom-empty", args=[])
case("records", "dom parse file", lambda: [enc_dom(r) for r in Dom.parse(io.StringIO(DOM_TEXT))],
     op="dom-parse", args=["dom"])

HIE_LINES = [
    "0\t-\t46456,48724",
    "21953\t49268\t-",
    "49267\t49266\t49268,49269",
    "-\t-\t-",
    "-\t0\t1,2",
    "0\t-\t-\n",
    "too\tfew",
    "a\tb\tc\td",
    "notanumber\t0\t-",
    "1\tnotanumber\t-",
    "1\t0\tnotanumber",
    "1\t0\t2,",
]
for line in HIE_LINES:
    case("records", f"hie {line!r}", lambda l=line: enc_hie(Hie.Record(l)), op="hie", args=[line])
case("records", "hie empty", lambda: enc_hie(Hie.Record()), op="hie-empty", args=[])
case("records", "hie parse file", lambda: [enc_hie(r) for r in Hie.parse(io.StringIO(HIE_TEXT))],
     op="hie-parse", args=["hie"])
case("records", "hie comment only",
     lambda: [enc_hie(r) for r in Hie.parse(io.StringIO("# just a comment\n"))],
     op="hie-parse", args=["comment"])


# --- the indexes ------------------------------------------------------------------------------------

def _cla_index(text, keys):
    """A CLA index over a temporary file: its offsets, then what each key reads back."""
    with tempfile.NamedTemporaryFile("w", suffix=".cla", delete=False) as f:
        f.write(text)
        path = f.name
    try:
        index = Cla.Index(path)
        out = {"positions": {k: v for k, v in index.items()}, "records": {}}
        for k in keys:
            try:
                out["records"][k] = enc_cla(index[k])
            except Exception as e:  # noqa: BLE001
                out["records"][k] = {"error": tname(e), "message": emsg(e)}
        return out
    finally:
        os.unlink(path)


def _raf_index(text, keys, seqmaps):
    """A RAF index over a temporary file: its offsets, the records, and `getSeqMap` for each definition."""
    with tempfile.NamedTemporaryFile("w", suffix=".raf", delete=False) as f:
        f.write(text)
        path = f.name
    try:
        index = Raf.SeqMapIndex(path)
        out = {"positions": {k: v for k, v in index.items()}, "records": {}, "maps": {}}
        for k in keys:
            try:
                out["records"][k] = enc_seqmap(index[k])
            except Exception as e:  # noqa: BLE001
                out["records"][k] = {"error": tname(e), "message": emsg(e)}
        for definition in seqmaps:
            try:
                out["maps"][definition] = enc_seqmap(index.getSeqMap(definition))
            except Exception as e:  # noqa: BLE001
                out["maps"][definition] = {"error": tname(e), "message": emsg(e)}
        return out
    finally:
        os.unlink(path)


CLA_INDEX_KEYS = ["d1dlwa_", "d1hdab_", "d1dan.1", "nope"]
case("index", "cla index", lambda: _cla_index(CLA_TEXT, CLA_INDEX_KEYS),
     op="cla-index", args=["cla"], keys=CLA_INDEX_KEYS)
case("index", "cla index without comments",
     lambda: _cla_index(CLA_TEXT.split("\n", 1)[1], ["d1dlwa_"]),
     op="cla-index", args=["cla-no-comments"], keys=["d1dlwa_"])

RAF_INDEX_KEYS = ["1dlwA", "1dlwB", "1idrA", "1danT", "nope!"]
RAF_INDEX_MAPS = ["1dlw A:", "1dlw A:1-2", "1dlw A:2-3", "1dlw A:,B:", "1dlw", "1dlw -", "1idr A:1-4",
                  "1dlw A:1-9", "1dlw C:", "1dan T:1-2", "1dlw A:1-2,B:1-2"]
case("index", "raf index", lambda: _raf_index(RAF_TEXT, RAF_INDEX_KEYS, RAF_INDEX_MAPS),
     op="raf-index", args=["raf"], keys=RAF_INDEX_KEYS, maps=RAF_INDEX_MAPS)
case("index", "raf getSeqMap from Residues", lambda: _raf_seqmap_object(),
     op="raf-getseqmap-object", args=["1dlw A:1-2"])


# --- RAF sequence maps ----------------------------------------------------------------------------

RAF_LINES = [
    raf_line(),
    raf_line("1idr", "A", res=(("1", "p", "p"), ("2", ".", "k"))),
    raf_line("155c", "_", res=(("1", "a", "a"),)),
    raf_line(version="0.02"),
    raf_line(version="0.03"),
    raf_line("1dlw", "A", res=(("10A", "s", "s"), ("-1", "l", "l"), ("1010b", "f", "f"))),
    raf_line()[:30],
    raf_line() + "xyz",
    raf_line(res=()),
]
for line in RAF_LINES:
    case("raf", f"seqmap {line!r}", lambda l=line: enc_seqmap(Raf.SeqMap(l)), op="seqmap", args=[line])
case("raf", "seqmap empty", lambda: enc_seqmap(Raf.SeqMap()), op="seqmap-empty", args=[])
case("raf", "parse file", lambda: [enc_seqmap(sm) for sm in Raf.parse(io.StringIO(RAF_TEXT))],
     op="parse", args=["raf"])

for letter in [".", "a", "A", "x", "X", "-", "1"]:
    case("raf", f"normalize_letters {letter!r}", lambda l=letter: Raf.normalize_letters(l),
         op="normalize", args=[letter])

for resid, chainid in [("1", "A"), ("3", "A"), ("1", "_"), ("9", "A"), ("1", "B"), ("", "A")]:
    case("raf", f"index {resid!r} {chainid!r}",
         lambda r=resid, c=chainid: Raf.SeqMap(raf_line()).index(r, c),
         op="index", args=[raf_line(), resid, chainid])
case("raf", "index default chain", lambda: Raf.SeqMap(raf_line(chain="_")).index("1"),
     op="index-default", args=[raf_line(chain="_"), "1"])

case("raf", "slice", lambda: enc_seqmap(Raf.SeqMap(raf_line())[0:2]), op="slice", args=[raf_line(), 0, 2])
case("raf", "slice from one", lambda: enc_seqmap(Raf.SeqMap(raf_line())[1:]),
     op="slice", args=[raf_line(), 1, None])
case("raf", "slice empty", lambda: enc_seqmap(Raf.SeqMap(raf_line())[2:1]),
     op="slice", args=[raf_line(), 2, 1])
case("raf", "single index", lambda: enc_seqmap(Raf.SeqMap(raf_line())[0]),
     op="single-index", args=[raf_line(), 0])
case("raf", "slice leaves original", lambda: _slice_original(), op="slice-original", args=[raf_line()])
case("raf", "append", lambda: _append_res(), op="append", args=[raf_line()])

EXTEND_PAIRS = [
    ("same", raf_line("1dlw", "A"), raf_line("1dlw", "B", res=(("4", "g", "g"),))),
    ("other protein", raf_line("1dlw", "A"), raf_line("1idr", "A")),
    ("other version", raf_line("1dlw", "A"), raf_line("1dlw", "B", version="0.02")),
    ("other date", raf_line("1dlw", "A"), raf_line("1dlw", "B", date="020202")),
    ("other flags", raf_line("1dlw", "A"), raf_line("1dlw", "B", flags="000001")),
]
for name, left, right in EXTEND_PAIRS:
    case("raf", f"extend {name}", lambda l=left, r=right: _extend(l, r), op="extend", args=[left, right])
    case("raf", f"add {name}", lambda l=left, r=right: _add(l, r), op="add", args=[left, right])
case("raf", "extend a string", lambda: _extend_other(raf_line("1dlw", "A"), "not a seqmap"),
     op="extend-other", args=[raf_line("1dlw", "A"), "not a seqmap"])
case("raf", "add to itself", lambda: _add_self(raf_line("1dlw", "A")),
     op="add-self", args=[raf_line("1dlw", "A")])
case("raf", "iadd", lambda: _iadd(raf_line("1dlw", "A"), raf_line("1dlw", "B", res=(("4", "g", "g"),))),
     op="iadd", args=[raf_line("1dlw", "A"), raf_line("1dlw", "B", res=(("4", "g", "g"),))])

GET_ATOM_LINES = [
    ("plain", raf_line("1dlw", "A")),
    ("with an unknown residue", raf_line("1dlw", "A", res=(("1", "s", "s"), ("2", ".", "l")))),
    ("missing a residue", raf_line("1dlw", "A", res=(("1", "s", "s"), ("9", "l", "l")))),
    ("with the wrong residue type", raf_line("1dlw", "A", res=(("1", "g", "g"),))),
    ("blank chain", raf_line("1dlw", "_", res=(("1", "s", "s"),))),
    ("hetatm", raf_line("1dlw", "A", res=(("4", "x", "x"),))),
]
for name, line in GET_ATOM_LINES:
    case("raf", f"getAtoms {name}", lambda l=line: _get_atoms(l), op="getatoms", args=[line])


# --- the hierarchy --------------------------------------------------------------------------------

def built():
    """The mini hierarchy, built from the three files."""
    return Scop(cla_handle=io.StringIO(CLA_TEXT), des_handle=io.StringIO(DES_TEXT),
                hie_handle=io.StringIO(HIE_TEXT))


def _subject(scop, which):
    """The node a case works on: the root, a sunid, or `sid:` and a domain identifier."""
    if which == "root":
        return scop.getRoot()
    if isinstance(which, str) and which.startswith("sid:"):
        return scop.getDomainBySid(which[4:])
    return scop.getNodeBySunid(which)


case("scop", "root", lambda: enc_node(built().getRoot()), op="root", args=[])
case("scop", "domains", lambda: [enc_node(d) for d in built().getDomains()], op="domains", args=[])
for sid in ["d1dlwa_", "d1idra_", "d1hdab_", "d1dan.1", "nope"]:
    case("scop", f"getDomainBySid {sid}", lambda s=sid: enc_node(built().getDomainBySid(s)),
         op="domain-by-sid", args=[sid])
for sunid in [0, 46456, 46458, 14982, 21953, 99999]:
    case("scop", f"getNodeBySunid {sunid}", lambda s=sunid: enc_node(built().getNodeBySunid(s)),
         op="node-by-sunid", args=[sunid])

for which in [46457, "root", "sid:d1dlwa_", "sid:d1dan.1"]:
    case("scop", f"str of {which}", lambda w=which: str(_subject(built(), w)), op="str", args=[which])

for which in [0, 46456, 46458, 46461, 14982, 21953]:
    case("scop", f"toHieRecord {which}",
         lambda w=which: enc_hie(_subject(built(), w).toHieRecord()), op="to-hie", args=[which])
    case("scop", f"toDesRecord {which}",
         lambda w=which: enc_des(_subject(built(), w).toDesRecord()), op="to-des", args=[which])
for sid in ["d1dlwa_", "d1dan.1"]:
    case("scop", f"toClaRecord {sid}",
         lambda s=sid: enc_cla(built().getDomainBySid(s).toClaRecord()), op="to-cla", args=[sid])

NODE_TYPES = ["ro", "cl", "cf", "sf", "fa", "dm", "sp", "px", "class", "fold", "superfamily",
              "family", "protein", "species", "domain", "xx"]
for t in NODE_TYPES:
    for which in ["root", 46458, "sid:d1dlwa_"]:
        case("scop", f"{which} getDescendents {t}",
             lambda w=which, x=t: [enc_node(n) for n in _subject(built(), w).getDescendents(x)],
             op="descendents", args=[which, t])
        case("scop", f"{which} getAscendent {t}",
             lambda w=which, x=t: enc_node(_subject(built(), w).getAscendent(x)),
             op="ascendent", args=[which, t])

case("scop", "getChildren", lambda: [enc_node(n) for n in built().getNodeBySunid(46460).getChildren()],
     op="children", args=[46460])
case("scop", "getParent", lambda: enc_node(built().getNodeBySunid(46460).getParent()),
     op="parent", args=[46460])
case("scop", "getParent of root", lambda: enc_node(built().getRoot().getParent()),
     op="parent", args=["root"])

for which in ["hie", "des", "cla"]:
    case("scop", f"write_{which}", lambda w=which: _write(w), op="write", args=[which])

case("scop", "empty root", lambda: enc_node(Scop().getRoot()), op="empty", args=["root"])
case("scop", "empty getDomainBySid", lambda: enc_node(Scop().getDomainBySid("d1dlwa_")),
     op="empty", args=["domain-by-sid"])
case("scop", "empty getNodeBySunid", lambda: enc_node(Scop().getNodeBySunid(0)),
     op="empty", args=["node-by-sunid"])
case("scop", "empty getDomains", lambda: Scop().getDomains(), op="empty", args=["domains"])

BAD_BUILDS = [
    ("cla only", CLA_TEXT, None, None),
    ("des and hie only", None, DES_TEXT, HIE_TEXT),
    ("hie only", None, None, HIE_TEXT),
    ("incomplete hie parent", CLA_TEXT, DES_TEXT, "46456\t99999\t-\n"),
    ("incomplete hie child", CLA_TEXT, DES_TEXT, "46456\t0\t99999\n"),
    ("hie names an unknown node", CLA_TEXT, DES_TEXT, "99999\t-\t-\n"),
    ("cla disagrees with des", "d1dlwa_\t1dlw\tA:\tz.9.9.9\t14982\tcl=46456", DES_TEXT, HIE_TEXT),
    ("cla names an unknown domain", "d9999__\t9999\tA:\ta.1.1.1\t99999\tcl=46456", DES_TEXT, HIE_TEXT),
]
for name, cla, des, hie in BAD_BUILDS:
    case("scop", f"build: {name}",
         lambda c=cla, d=des, h=hie: enc_node(Scop(
             cla_handle=io.StringIO(c) if c is not None else None,
             des_handle=io.StringIO(d) if d is not None else None,
             hie_handle=io.StringIO(h) if h is not None else None).getRoot()),
         op="build", args=[cla, des, hie])


# --- a directory of parsable files ----------------------------------------------------------------

def _lay_out(d):
    """Write the mini release into a directory, and have its name scrubbed out of any message."""
    for path, text in DIR_FILES.items():
        full = os.path.join(d, os.path.relpath(path, DIR_PATH))
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "w") as f:
            f.write(text)
    # The entry is never taken off again: a case that raises is scrubbed after the directory is gone,
    # and each temporary name is used once, so nothing later can match it by accident.
    SCRUB.append((d, DIR_PATH))


def _scop_dir(**kwargs):
    """A hierarchy built from a directory, laid out on disk the way a release unpacks."""
    with tempfile.TemporaryDirectory() as d:
        _lay_out(d)
        scop = Scop(dir_path=d, **kwargs)
        return [enc_node(x) for x in scop.getDomains()]


case("scop", "from a directory", lambda: _scop_dir(version=VERSION), op="dir", args=[VERSION])
case("scop", "directory without a version", lambda: _scop_dir(), op="dir", args=[None])
case("scop", "directory and a file as well",
     lambda: _scop_dir(version=VERSION, cla_handle=io.StringIO(CLA_TEXT)),
     op="dir-and-file", args=[VERSION])
case("scop", "directory with nothing in it",
     lambda: [enc_node(x) for x in Scop(dir_path="/nope", version=VERSION).getDomains()],
     op="dir-missing", args=[VERSION])


# --- sccs -----------------------------------------------------------------------------------------

SCCS_PAIRS = [
    ("a.4.5.1", "a.4.5.11"), ("a.4.5.11", "a.4.5.1"), ("a.4.5.1", "a.4.5.1"),
    ("a.4.5.11", "b.1.1.1"), ("b.1.1.1", "a.4.5.11"), ("a.1", "a.1.1.1"), ("a.1.1.1", "a.1"),
    ("a", "b"), ("a", "a"), ("a.10", "a.9"), ("a.9", "a.10"), ("a.1.1.1", "a.1.1.2"),
    ("", ""), ("a.1.1.1", "a.1.1.x"), ("a.1.1.x", "a.1.1.1"), ("zz.1", "a.1"),
]
for one, two in SCCS_PAIRS:
    case("sccs", f"cmp {one} {two}", lambda a=one, b=two: cmp_sccs(a, b), op="cmp", args=[one, two])

DOMAIN_HEADERS = [
    ">d1tpt_1 a.46.2.1 (1-70) Thymidine phosphorylase {Escherichia coli}",
    "d1tpt_1 a.46.2.1 (1-70) Thymidine phosphorylase {Escherichia coli}",
    ">d1dlwa_ a.1.1.1 (A:) Protozoan/bacterial hemoglobin {Paramecium caudatum}",
    ">d1dan.1 b.1.2.1 (1dan T:,U:91-106) Fibronectin type III {Human (Homo sapiens)}",
    ">d1dlwa_ a.1.1.1 (A:)   spaces around the description   ",
    ">d1dlwa_ a.1.1.1 (A:)",
    "no brackets here",
    ">d1dlwa_ a.1.1.1 A: description",
    ">d1dlwa_ a.1.1.1 () empty",
]
for header in DOMAIN_HEADERS:
    case("sccs", f"parse_domain {header!r}", lambda h=header: enc_node(parse_domain(h)),
         op="parse-domain", args=[header])
case("sccs", "parse_domain str round trip",
     lambda: str(parse_domain(">d1tpt_1 a.46.2.1 (1-70) Thymidine phosphorylase {Escherichia coli}")),
     op="parse-domain-str", args=[">d1tpt_1 a.46.2.1 (1-70) Thymidine phosphorylase {Escherichia coli}"])


# --- the names of a release's files -----------------------------------------------------------------

case("files", "scop file names",
     lambda: {t: f"dir.{t}.scop.txt_{VERSION}" for t in ("cla", "des", "hie")},
     op="scop-names", args=[VERSION])
case("files", "astral file names", lambda: {
    "all": f"astral-scopdom-seqres-all-{VERSION}.fa",
    "bib": [f"astral-scopdom-seqres-sel-gs-bib-{i}-{VERSION}.id" for i in SCOP.astralBibIds],
    "ev": [f"astral-scopdom-seqres-sel-gs-e100m-{SCOP.astralEv_to_file[e]}-{VERSION}.id"
           for e in SCOP.astralEvs],
}, op="astral-names", args=[VERSION])
case("files", "node tables", lambda: {
    "nodeCodeDict": SCOP.nodeCodeDict,
    "nodeCodeOrder": SCOP.nodeCodeOrder,
    "astralBibIds": SCOP.astralBibIds,
    # As pairs rather than an object, since the keys are numbers and JSON has no number keys.
    "astralEv_to_file": [[k, v] for k, v in SCOP.astralEv_to_file.items()],
    "astralEv_to_sql": [[k, v] for k, v in SCOP.astralEv_to_sql.items()],
}, op="tables", args=[])


# --- ASTRAL -----------------------------------------------------------------------------------------

def _astral_file(fn, **kwargs):
    """An ASTRAL built from the FASTA file alone, over the mini hierarchy."""
    with tempfile.NamedTemporaryFile("w", suffix=".fa", delete=False) as f:
        f.write(ASTRAL_FASTA)
        path = f.name
    try:
        return fn(Astral(scop=built(), astral_file=path, **kwargs))
    finally:
        os.unlink(path)


def _astral_dir(fn):
    """An ASTRAL built from a directory, with the clusterings beside the sequences."""
    with tempfile.TemporaryDirectory() as d:
        _lay_out(d)
        return fn(Astral(scop=built(), dir_path=d, version=VERSION))


for sid in ["d1dlwa_", "d1hdab_", "d1dan.1", "nope"]:
    case("astral", f"getSeqBySid {sid}", lambda s=sid: _astral_file(lambda a: str(a.getSeqBySid(s))),
         op="seq-by-sid", args=[sid])
case("astral", "getSeq",
     lambda: _astral_file(lambda a: str(a.getSeq(a.scop.getDomainBySid("d1dlwa_")))),
     op="seq", args=["d1dlwa_"])
case("astral", "fasta_dict keys", lambda: _astral_file(lambda a: sorted(a.fasta_dict)),
     op="fasta-keys", args=[])
case("astral", "no scop", lambda: Astral(astral_file="/nope"), op="no-scop", args=[])
case("astral", "nothing at all", lambda: Astral(scop=built()), op="nothing", args=[])
case("astral", "directory without a version", lambda: Astral(scop=built(), dir_path="/nope"),
     op="dir-no-version", args=[])
case("astral", "clustered by id with no directory",
     lambda: _astral_file(lambda a: a.domainsClusteredById(40)), op="file-clustered-id", args=[40])
case("astral", "clustered by ev with no directory",
     lambda: _astral_file(lambda a: a.domainsClusteredByEv(1e-5)), op="file-clustered-ev", args=[1e-5])

for pid in [40, 95]:
    case("astral", f"clustered by id {pid}",
         lambda i=pid: _astral_dir(lambda a: [enc_node(d) for d in a.domainsClusteredById(i)]),
         op="clustered-id", args=[pid])
case("astral", "clustered by a level with no file",
     lambda: _astral_dir(lambda a: a.domainsClusteredById(33)), op="clustered-id", args=[33])
case("astral", "clustered by ev 1e-5",
     lambda: _astral_dir(lambda a: [enc_node(d) for d in a.domainsClusteredByEv(1e-5)]),
     op="clustered-ev", args=[1e-5])
case("astral", "clustered by id twice",
     lambda: _astral_dir(lambda a: [len(a.domainsClusteredById(40)), len(a.domainsClusteredById(40))]),
     op="clustered-id-twice", args=[40])
case("astral", "hashedDomainsById",
     lambda: _astral_dir(lambda a: sorted(d.sid for d in a.hashedDomainsById(40))),
     op="hashed-id", args=[40])
case("astral", "hashedDomainsByEv",
     lambda: _astral_dir(lambda a: sorted(d.sid for d in a.hashedDomainsByEv(1e-5))),
     op="hashed-ev", args=[1e-5])
ASTRAL_SIDS = ["d1dlwa_", "d1idra_", "d1hdab_", "d1dan.1"]
case("astral", "isDomainInId",
     lambda: _astral_dir(lambda a: [a.isDomainInId(a.scop.getDomainBySid(s), 40) for s in ASTRAL_SIDS]),
     op="in-id", args=[40], sids=ASTRAL_SIDS)
case("astral", "isDomainInEv",
     lambda: _astral_dir(lambda a: [a.isDomainInEv(a.scop.getDomainBySid(s), 1e-5) for s in ASTRAL_SIDS]),
     op="in-ev", args=[1e-5], sids=ASTRAL_SIDS)

DOMAIN_LISTS = [
    ("a list of sids", ID40_TEXT),
    ("a list with other lines", "d1dlwa_\n# a comment\nnot a domain\nd1hdab_\n"),
    ("a list with a blank line", "d1dlwa_\n\nd1hdab_\n"),
    ("a list naming a domain SCOP does not have", "d9999__\n"),
    ("an empty list", ""),
]
for name, text in DOMAIN_LISTS:
    case("astral", f"domains from {name}",
         lambda t=text: _astral_file(lambda a: [enc_node(d) for d in
                                                a.getAstralDomainsFromFile(file_handle=io.StringIO(t))]),
         op="domains-from-text", args=[text])
case("astral", "domains from nothing", lambda: _astral_file(lambda a: a.getAstralDomainsFromFile()),
     op="domains-from-nothing", args=[])


# --- the SQL backend ------------------------------------------------------------------------------
# A stub handle that answers the handful of statements Bio.SCOP sends, out of the same mini release.
# Every case records the statements in order with the rows handed back, so a port is held to the same
# SQL and the same order of asking, without either of us needing a database.

import re as _re


def _tables():
    """The mini release as the three SQL tables Bio.SCOP reads, built from the hierarchy itself."""
    # The columns a MySQL driver hands back as numbers are numbers here too, since Bio.SCOP's own
    # lookups turn on an integer sunid matching the integer keys of the dictionaries it fills.
    scop = built()
    des = [(n.sunid, n.type, n.sccs, n.description)
           for n in sorted(scop._sunidDict.values(), key=lambda x: x.sunid)]
    hie = []
    for n in sorted(scop._sunidDict.values(), key=lambda x: x.sunid):
        for c in n.children:
            hie.append((n.sunid, c.sunid))
    cla = []
    for n in sorted(scop._sidDict.values(), key=lambda x: x.sunid):
        rec = n.toClaRecord()
        cla.append({"sunid": n.sunid, "sid": n.sid, "pdbid": rec.residues.pdbid,
                    "residues": str(rec.residues), "sccs": n.sccs,
                    **{t: n.getAscendent(t).sunid for t in ("cl", "cf", "sf", "fa", "dm", "sp")},
                    "px": n.sunid})
    astral = {"d1dlwa_": ("SLFEQ", {"id40", "e_5"}), "d1idra_": ("PEQKT", {"e_5"}),
              "d1hdab_": ("VQLSG", {"id40"}), "d1dan.1": ("ALRPS", {"id40"})}
    return des, hie, cla, astral


DES_ROWS, HIE_ROWS, CLA_ROWS, ASTRAL_ROWS = _tables()


def _one(params):
    """The single parameter of a query; Bio.SCOP passes it bare rather than in a tuple."""
    if isinstance(params, (tuple, list)):
        return params[0]
    return params


def _answer(sql, params):
    """The rows the stub hands back for one statement."""
    p = _one(params)
    if sql == "SELECT sunid FROM cla WHERE sid=%s":
        return [(r["sunid"],) for r in CLA_ROWS if r["sid"] == p]
    if sql == "SELECT * FROM des WHERE sunid=%s":
        return [r for r in DES_ROWS if r[0] == p]
    if sql == "SELECT child FROM hie WHERE parent=%s":
        return [(c,) for (parent, c) in HIE_ROWS if parent == p]
    if sql == "SELECT parent FROM hie WHERE child=%s":
        return [(parent,) for (parent, c) in HIE_ROWS if c == p]
    if sql == "select sid, residues, pdbid from cla where sunid=%s":
        return [(r["sid"], r["residues"], r["pdbid"]) for r in CLA_ROWS if r["sunid"] == p]
    if sql == "SELECT seq FROM astral WHERE sid=%s":
        return [(ASTRAL_ROWS[p][0],)] if p in ASTRAL_ROWS else []
    m = _re.fullmatch(r"SELECT (\w+) from cla WHERE (\w+)=%s", sql)
    if m:
        want, given = m.group(1), m.group(2)
        # A column the table has not got -- `ro`, which the hierarchy has and the cla table does not --
        # answers with nothing, where a real server would refuse the statement.
        return [(r[want],) for r in CLA_ROWS if r.get(given) == p and want in r]
    m = _re.fullmatch(r"SELECT sid FROM astral WHERE (\w+)=1", sql)
    if m:
        return [(sid,) for sid, (_seq, flags) in ASTRAL_ROWS.items() if m.group(1) in flags]
    m = _re.fullmatch(r"SELECT DISTINCT des\.sunid,des\.type,des\.sccs,description FROM cla,des "
                      r"WHERE cla\.(\w+)=%s AND cla\.(\w+)=des\.sunid", sql)
    if m:
        given, want = m.group(1), m.group(2)
        wanted, seen = [], set()
        for r in CLA_ROWS:
            if r.get(given) != p:
                continue
            sunid = r[want]
            if sunid in seen:
                continue
            seen.add(sunid)
            for d in DES_ROWS:
                if d[0] == sunid:
                    wanted.append(d)
        return wanted
    m = _re.fullmatch(r"SELECT cla\.sunid,sid,pdbid,residues,cla\.sccs,type,description,sp FROM "
                      r"cla,des where cla\.sunid=des\.sunid and cla\.(\w+)=%s", sql)
    if m:
        given = m.group(1)
        wanted = []
        for r in CLA_ROWS:
            if r.get(given) != p:
                continue
            for d in DES_ROWS:
                if d[0] == r["sunid"]:
                    wanted.append((r["sunid"], r["sid"], r["pdbid"], r["residues"], r["sccs"],
                                   d[1], d[3], r["sp"]))
        return wanted
    if sql.split()[0] in ("DROP", "CREATE", "INSERT", "ALTER", "UPDATE", "insert"):
        return []
    raise AssertionError("the stub has no answer for: " + sql)


class _StubCursor:
    """A DB-API cursor over the stub, which writes down every statement it is given."""

    def __init__(self, log):
        self.log = log
        self.rows = []

    def execute(self, sql, params=None):
        """Run a statement: record it with its parameters and the rows it is answered with."""
        self.rows = [tuple(r) for r in _answer(sql, params)]
        self.log.append({"sql": sql, "params": _enc_params(params),
                         "rows": [[_enc_cell(c) for c in r] for r in self.rows]})

    def fetchone(self):
        """The first row of the last answer, or None."""
        return self.rows[0] if self.rows else None

    def fetchall(self):
        """Every row of the last answer."""
        return list(self.rows)


class _StubHandle:
    """A database handle that hands out {@link _StubCursor}s sharing one log."""

    def __init__(self):
        self.log = []

    def cursor(self):
        """A cursor on this handle."""
        return _StubCursor(self.log)


def _enc_cell(value):
    """One cell of a result row: a number stays a number, since Bio.SCOP's lookups turn on the type."""
    return value if isinstance(value, int) and not isinstance(value, bool) else str(value)


def _enc_params(params):
    """A statement's parameters, keeping Bio.SCOP's bare value and tuple forms apart."""
    if params is None:
        return None
    if isinstance(params, (tuple, list)):
        return [_enc_cell(x) for x in params]
    return [_enc_cell(params)]


def _sql(fn):
    """Run a case against the stub handle. The statements are picked up by `case`, from `LAST_SQL`, so
    that a case which raises part way through still records what it had sent by then."""
    global LAST_SQL
    handle = _StubHandle()
    LAST_SQL = handle.log
    return fn(handle)


case("sql", "getDomainBySid", lambda: _sql(
    lambda h: enc_node(Scop(db_handle=h).getDomainBySid("d1dlwa_"))), op="domain-by-sid", args=["d1dlwa_"])
case("sql", "getDomainBySid unknown", lambda: _sql(
    lambda h: enc_node(Scop(db_handle=h).getDomainBySid("nope"))), op="domain-by-sid", args=["nope"])
case("sql", "getNodeBySunid node", lambda: _sql(
    lambda h: enc_node(Scop(db_handle=h).getNodeBySunid(46458))), op="node-by-sunid", args=[46458])
case("sql", "getNodeBySunid root", lambda: _sql(
    lambda h: enc_node(Scop(db_handle=h).getNodeBySunid(0))), op="node-by-sunid", args=[0])
case("sql", "getNodeBySunid domain", lambda: _sql(
    lambda h: enc_node(Scop(db_handle=h).getNodeBySunid(14982))), op="node-by-sunid", args=[14982])
case("sql", "getNodeBySunid unknown", lambda: _sql(
    lambda h: enc_node(Scop(db_handle=h).getNodeBySunid(99999))), op="node-by-sunid", args=[99999])
case("sql", "getDomainFromSQL with neither", lambda: _sql(
    lambda h: Scop(db_handle=h).getDomainFromSQL()), op="from-sql-neither", args=[])
case("sql", "getRoot", lambda: _sql(lambda h: enc_node(Scop(db_handle=h).getRoot())), op="root", args=[])
case("sql", "getDomains", lambda: _sql(
    lambda h: [enc_node(d) for d in Scop(db_handle=h).getDomains()]), op="domains", args=[])
case("sql", "getChildren of a node", lambda: _sql(
    lambda h: [enc_node(c) for c in Scop(db_handle=h).getNodeBySunid(46458).getChildren()]), op="children", args=[46458])
case("sql", "getParent of a node", lambda: _sql(
    lambda h: enc_node(Scop(db_handle=h).getNodeBySunid(46458).getParent())), op="parent", args=[46458])

for t in ["cl", "cf", "sf", "fa", "dm", "sp", "px", "ro", "xx"]:
    case("sql", f"getAscendent {t}", lambda x=t: _sql(
        lambda h: enc_node(Scop(db_handle=h).getNodeBySunid(14982).getAscendent(x))),
         op="ascendent", args=[14982, t])
    case("sql", f"getDescendents {t}", lambda x=t: _sql(
        lambda h: [enc_node(n) for n in Scop(db_handle=h).getNodeBySunid(46458).getDescendents(x)]),
         op="descendents", args=[46458, t])
case("sql", "getDescendents from the root", lambda: _sql(
    lambda h: [enc_node(n) for n in Scop(db_handle=h).getRoot().getDescendents("cf")]),
     op="descendents", args=["root", "cf"])
case("sql", "getDescendents of a domain", lambda: _sql(
    lambda h: [enc_node(n) for n in Scop(db_handle=h).getNodeBySunid(14982).getDescendents("px")]),
     op="descendents", args=[14982, "px"])

case("sql", "write_hie_sql", lambda: _sql(lambda h: built().write_hie_sql(h)), op="write-sql", args=["hie"])
case("sql", "write_des_sql", lambda: _sql(lambda h: built().write_des_sql(h)), op="write-sql", args=["des"])
case("sql", "write_cla_sql", lambda: _sql(lambda h: built().write_cla_sql(h)), op="write-sql", args=["cla"])

case("sql", "astral getSeqBySid", lambda: _sql(
    lambda h: str(Astral(scop=built(), db_handle=h).getSeqBySid("d1dlwa_"))),
     op="astral-seq", args=["d1dlwa_"])
case("sql", "astral clustered by id", lambda: _sql(
    lambda h: [enc_node(d) for d in Astral(scop=built(), db_handle=h).domainsClusteredById(40)]),
     op="astral-clustered-id", args=[40])
case("sql", "astral clustered by ev", lambda: _sql(
    lambda h: [enc_node(d) for d in Astral(scop=built(), db_handle=h).domainsClusteredByEv(1e-5)]),
     op="astral-clustered-ev", args=[1e-5])
case("sql", "astral domains from a column", lambda: _sql(
    lambda h: [enc_node(d) for d in Astral(scop=built(), db_handle=h).getAstralDomainsFromSQL("id40")]),
     op="astral-column", args=["id40"])
case("sql", "astral writeToSQL", lambda: _sql(lambda h: _astral_dir(lambda a: a.writeToSQL(h))), op="astral-write", args=[])


# === the ordering pass and the write-out ==========================================================

def main():
    """Write the cases out, the fixtures first."""
    CASES.insert(0, {"kind": "fixtures", "name": "files", "value": {
        "cla": CLA_TEXT, "des": DES_TEXT, "hie": HIE_TEXT, "dom": DOM_TEXT, "raf": RAF_TEXT,
        "pdb": PDB_TEXT, "fasta": ASTRAL_FASTA, "dirPath": DIR_PATH, "version": VERSION,
        "dir": DIR_FILES,
    }})
    with open(OUT, "w") as f:
        json.dump(CASES, f, indent=1, sort_keys=False)
        f.write("\n")
    kinds = {}
    for c in CASES:
        kinds[c["kind"]] = kinds.get(c["kind"], 0) + 1
    print(f"{len(CASES)} scop cases: " + ", ".join(f"{k} {v}" for k, v in sorted(kinds.items())))
    errors = {}
    for c in CASES:
        if "error" in c:
            errors[c["error"]] = errors.get(c["error"], 0) + 1
    print("exceptions: " + ", ".join(f"{k} {v}" for k, v in sorted(errors.items())))


if __name__ == "__main__":
    main()
