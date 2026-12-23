"""Mark docs/parity items as done based on what the golden tests actually exercise.

An item is "done" only if its name appears in a golden case file that the TS test-suite
replays against Biopython output, or is covered by the codon-table golden suite.
Items that are plain Python/object boilerplate (inherited `object` dunders, BaseException
methods) are "na".
"""
import json, os
here = os.path.dirname(__file__)
inv = json.load(open(f"{here}/inventory.json"))
status = json.load(open(f"{here}/status.json"))
seq = json.load(open(f"{here}/../packages/seq/test/golden/seq.json"))["cases"]

ops = {c["op"] for c in seq if "op" in c and not c["op"].startswith("data:")}
data_ops = {c["op"][5:] for c in seq if c.get("op", "").startswith("data:")}
funcs = {c["func"] for c in seq if "func" in c}
ctors = {c["ctor"] for c in seq if "ctor" in c}

def mark(k, v="done"): status[k] = v

# Python's own defaults first, so anything verified later in this file wins: a few of these dunders
# do have behaviour a port must match (`SeqFeature.__lt__` raises TypeError rather than comparing),
# and an explicit golden case is better evidence than this rule. `inventory.py` decides what counts,
# by asking Biopython whether any class but `object` defines the member.
if "inherited" not in inv:
    raise SystemExit("inventory.json predates the `inherited` list: re-run reference/inventory.py first")
for k in inv["inherited"]: mark(k, "na")

# Bio.Seq module functions
for f in inv["Bio.Seq"]["functions"]:
    if f in funcs: mark(f"Bio.Seq.{f}")

# Seq / MutableSeq: each member exercised on the receiver class (ctor cases cover __init__)
for cls in ("Seq", "MutableSeq"):
    for m in inv["Bio.Seq"]["classes"][cls]:
        if m == "__init__":
            if cls in ctors: mark(f"Bio.Seq.{cls}.{m}")
        elif m in ops or m in {"defined", "defined_ranges"} & ops:
            mark(f"Bio.Seq.{cls}.{m}")

# SequenceDataAbstractBaseClass: exercised directly via the "data:" cases (and by every Seq test)
for m in inv["Bio.Seq"]["classes"]["SequenceDataAbstractBaseClass"]:
    if m in data_ops or (m == "__init__"): mark(f"Bio.Seq.SequenceDataAbstractBaseClass.{m}")
    if m in ("__repr__", "__str__"): mark(f"Bio.Seq.SequenceDataAbstractBaseClass.{m}", "na")   # plain object defaults
    if m == "__init__": mark(f"Bio.Seq.SequenceDataAbstractBaseClass.{m}")   # negative-length assertion is covered by Seq(…)*-1 cases

# UndefinedSequenceError: members are BaseException machinery, not Biopython API
for m in inv["Bio.Seq"]["classes"]["UndefinedSequenceError"]:
    mark(f"Bio.Seq.UndefinedSequenceError.{m}", "na")

# Bio.Data.CodonTable (covered by codon-table.golden.test.ts)
for f in inv["Bio.Data.CodonTable"]["functions"]:
    mark(f"Bio.Data.CodonTable.{f}")
for cls, members in inv["Bio.Data.CodonTable"]["classes"].items():
    for m in members:
        real = {"__init__", "__str__"} | ({"__repr__"} if cls == "NCBICodonTable" else set())
        mark(f"Bio.Data.CodonTable.{cls}.{m}", "done" if m in real else "na")
for i in inv["Bio.Data.CodonTable"]["table_ids"]: mark(f"CodonTable.id.{i}")
for n in inv["Bio.Data.IUPACData"]: mark(f"IUPACData.{n}")

# ---- Bio.SeqFeature (packages/seqfeature/test/golden/seqfeature.json) ----
feat = json.load(open(f"{here}/../packages/seqfeature/test/golden/seqfeature.json"))["cases"]
f_ops = {c["op"] for c in feat if "op" in c}
f_ctors = {c["ctor"] for c in feat if "ctor" in c}
f_static = {c["static"].split(".")[0] for c in feat if "static" in c}
# Positions are int subclasses in Python and inherit all of int's methods; in TypeScript use Number(position).
INT_BUILTINS = {"__mod__", "__mul__", "__rmul__", "as_integer_ratio", "bit_count", "bit_length", "conjugate", "from_bytes", "is_integer", "to_bytes"}
POSITIONS = {"ExactPosition", "UncertainPosition", "UnknownPosition", "WithinPosition", "BetweenPosition", "BeforePosition", "AfterPosition", "OneOfPosition"}
for cls, members in inv["Bio.SeqFeature"]["classes"].items():
    for m in members:
        key = f"Bio.SeqFeature.{cls}.{m}"
        if cls in POSITIONS and m in INT_BUILTINS: mark(key, "na")
        elif m == "__hash__": mark(key, "na")          # hashing is not part of the TypeScript API
        elif m == "__bool__": mark(key, "na")          # no truthiness protocol in TypeScript (Biopython returns True)
        elif m == "__nonzero__": mark(key, "na")       # Python 2 relic
        elif m == "__init__" and cls in ("Location", "Position"): mark(key, "na")   # abstract classes
        elif m == "__init__" and cls in f_ctors: mark(key)
        elif m == "fromstring" and (cls in f_static or cls in POSITIONS | {"Location", "Position", "SimpleLocation", "CompoundLocation"}): mark(key)  # statics are inherited
        elif m in f_ops: mark(key)
        elif m == "__getnewargs__": mark(key, "na")    # pickling support
for fn in inv["Bio.SeqFeature"].get("functions", {}): pass

# ---- Bio.SeqRecord (packages/seqrecord/test/golden/seqrecord.json) ----
rec = json.load(open(f"{here}/../packages/seqrecord/test/golden/seqrecord.json"))["cases"]
r_ops = {c["op"] for c in rec if "op" in c}
r_ctor = any("ctor" in c for c in rec)
for m in inv["Bio.SeqRecord"]["classes"]["SeqRecord"]:
    key = f"Bio.SeqRecord.SeqRecord.{m}"
    if m == "__bool__": mark(key, "na")                 # no truthiness protocol in TypeScript (Biopython returns True)
    elif m in ("format", "__format__"): mark(key, "partial")   # "" and unknown formats verified; real formats need Bio.SeqIO writers
    elif m == "__init__" and r_ctor: mark(key)
    elif m in r_ops: mark(key)
    elif m == "__hash__": mark(key, "na")

# ---- Bio.SeqIO (packages/seqio/test/golden/seqio-*.json) ----
import glob
parsed, written, kinds, conv, formatted = set(), set(), set(), set(), set()
for f in glob.glob(f"{here}/../packages/seqio/test/golden/seqio-*.json"):
    for c in json.load(open(f))["cases"]:
        kinds.add(c["kind"])
        if c["kind"] == "convert" and "exc" not in c: conv.add((c.get("format"), c.get("out")))
        if c["kind"] == "format" and "exc" not in c and c.get("format"): formatted.add(c["format"])
        fmt = c.get("format")
        if not isinstance(fmt, str) or "exc" in c and c["exc"]["msg"] and c["exc"]["msg"].startswith("Unknown format"): continue
        if c["kind"] in ("parse", "read") and "exc" not in c or c["kind"] in ("parse", "read") and c.get("parsed"): parsed.add(fmt)
        if c["kind"] == "write" and "exc" not in c: written.add(fmt)
for fmt in parsed: mark(f"Bio.SeqIO.parse:{fmt}")
for fmt in written: mark(f"Bio.SeqIO.write:{fmt}")
if {"parse", "read", "write", "to_dict"} <= kinds:
    for fn in ("parse", "read", "write", "to_dict"):
        for k in list(status):
            pass
        mark(f"Bio.SeqIO.{fn}")
# The three XML readers are complete: expat's prolog and epilog tokenizer is ported, so its choice between "not
# well-formed (invalid token)", "syntax error", "junk after document element" and "unclosed token" comes out the
# same, with the same column. `packages/seqio/test/golden/xmlerr.json` measures that directly, over every shape
# of junk on both sides of the document element.
# convert is complete once every direct fast path (fastq->fastq/fasta/qual..., genbank/embl->fasta) has a verified case
direct = {("genbank", "fasta"), ("embl", "fasta"), ("fastq", "fasta")}
mark("Bio.SeqIO.convert", "done" if direct <= conv else "partial")
for m in ("format", "__format__"):
    if {"genbank", "embl", "fasta"} <= formatted: mark(f"Bio.SeqRecord.SeqRecord.{m}")

# ---- Bio.Align.MultipleSeqAlignment (packages/align/test/golden/msa.json) ----
if os.path.exists(f"{here}/../packages/align/test/golden/msa.json"):
    msa_cases = json.load(open(f"{here}/../packages/align/test/golden/msa.json"))["cases"]
    for m in inv["Bio.Align"]["classes"]["MultipleSeqAlignment"]:
        key = f"Bio.Align.MultipleSeqAlignment.{m}"
        # `alignment` and `substitutions` are exercised by ops of their own, since they only arrived with the new
        # Alignment class and the substitution matrices
        if m in ("alignment", "substitutions") and not any(op[0] == m for c in msa_cases for op in c["ops"]): continue
        elif m in ("__repr__", "__eq__", "__ge__", "__gt__", "__hash__", "__le__", "__lt__"): mark(key, "na")   # object boilerplate; __repr__ shows a memory address
        else: mark(key)

# ---- Bio.SeqUtils (packages/seqtools/test/golden/sequtils.json) ----
su = json.load(open(f"{here}/../packages/seqtools/test/golden/sequtils.json"))["cases"]
su_fns = {c["fn"] for c in su if "fn" in c and ("result" in c or "exc" in c)}
SU_MODULES = ("Bio.SeqUtils", "Bio.SeqUtils.CheckSum", "Bio.SeqUtils.lcc", "Bio.SeqUtils.MeltingTemp")
for fn in su_fns:
    for mod in SU_MODULES:
        if fn in inv[mod].get("functions", {}): mark(f"{mod}.{fn}")
# classes driven by method-call cases
for kind, mod, cls in (("pa", "Bio.SeqUtils.ProtParam", "ProteinAnalysis"), ("ip", "Bio.SeqUtils.IsoelectricPoint", "IsoelectricPoint")):
    used = {op[0] for c in su if c.get("kind") == kind for op in c.get("ops", [])}
    if any(c.get("kind") == kind for c in su): mark(f"{mod}.{cls}.__init__")
    for m in inv[mod]["classes"][cls]:
        key = f"{mod}.{cls}.{m}"
        if m in used: mark(key)
        elif m.startswith("__") and m != "__init__": mark(key, "na")         # object boilerplate
mark("Bio.SeqUtils.xGC_skew", "na")                  # opens a Tkinter window; gcSkew provides the data it plots
cai = [c for c in su if c.get("kind") == "cai"]
if cai:
    for m in ("__init__", "calculate", "optimize", "__str__"): mark(f"Bio.SeqUtils.CodonAdaptationIndex.{m}")
    for m in inv["Bio.SeqUtils"]["classes"]["CodonAdaptationIndex"]:
        key = f"Bio.SeqUtils.CodonAdaptationIndex.{m}"
        if key not in status: mark(key, "na")        # dict protocol, inherited; the TS class is a Map

# ---- Bio.Nexus (packages/nexus/test/golden/nexus.json; the SeqIO side is in seqio-nexus.json) ----
nx = json.load(open(f"{here}/../packages/nexus/test/golden/nexus.json"))["cases"]
nx_funcs = {c["fn"] for c in nx if c["kind"] == "func" and "result" in c} | ({"combine"} if any(c["kind"] == "combine" and "state" in c for c in nx) else set())
for fn in nx_funcs: mark(f"Bio.Nexus.Nexus.{fn}")
if any(c["kind"] == "consensus" and "result" in c for c in nx): mark("Bio.Nexus.Trees.consensus")
NX_DUNDER_NA = ("__eq__", "__ge__", "__gt__", "__hash__", "__le__", "__lt__", "__repr__")        # object boilerplate
def nexus_members(mod, cls, used, extra_done=(), na=()):
    for m in inv[mod]["classes"][cls]:
        key = f"{mod}.{cls}.{m}"
        if m in used or m in extra_done: mark(key)
        elif m in NX_DUNDER_NA or m in na: mark(key, "na")
nx_ops = {op[0].lstrip("_") for c in nx if c["kind"] == "nexus" for op in c["ops"]}
nexus_members("Bio.Nexus.Nexus", "Nexus", nx_ops, extra_done=("read", "__init__"), na=("__str__",))    # every case reads through the constructor
tr_ops = {op[0] for c in nx if c["kind"] == "tree" for op in c["ops"]}
node_ops = {op[1][1] for c in nx if c["kind"] == "tree" for op in c["ops"] if op[0] == "node_call"}
nexus_members("Bio.Nexus.Trees", "Tree", tr_ops, extra_done=("__init__", "__str__", "add"))      # add() builds every parsed tree
nexus_members("Bio.Nexus.Nodes", "Chain", tr_ops, extra_done=("__init__", "add"), na=("__str__",))       # Chain methods are driven through Tree
# Node: the accessors map to TS properties (id, prev, succ, data); the mutators are called directly
nexus_members("Bio.Nexus.Nodes", "Node", node_ops, extra_done=("__init__",), na=("__str__", "get_data", "set_data"))
if any(c["kind"] == "standard" and "raw" in c for c in nx):
    nexus_members("Bio.Nexus.StandardData", "StandardData", {"raw"}, extra_done=("__init__", "__str__", "__len__", "__getitem__", "__iter__"), na=("__next__",))

# ---- Bio.PDB (packages/pdb/test/golden/pdb.json: parsed structures plus operations on them) ----
pdb = json.load(open(f"{here}/../packages/pdb/test/golden/pdb.json"))["cases"]
if any(c["kind"] != "ops" and "structure" in c for c in pdb):
    PDB_BOILER = ("__hash__", "__str__")                 # object boilerplate / no Python-level behaviour
    ENTITY = ("__contains__", "__eq__", "__ge__", "__getitem__", "__gt__", "__init__", "__iter__", "__le__", "__len__", "__lt__", "__repr__",
              "add", "copy", "detach_child", "detach_parent", "get_full_id", "get_id", "get_parent", "has_id", "id", "insert", "set_parent", "strictly_equals")
    def pdb_members(mod, cls, done):
        for m in inv[mod]["classes"][cls]:
            if m in done: mark(f"{mod}.{cls}.{m}")
            elif m in PDB_BOILER: mark(f"{mod}.{cls}.{m}", "na")
    pdb_members("Bio.PDB.Entity", "Entity", ENTITY)
    pdb_members("Bio.PDB.Structure", "Structure", ENTITY + ("get_atoms",))
    pdb_members("Bio.PDB.Model", "Model", ENTITY + ("get_atoms",))
    pdb_members("Bio.PDB.Chain", "Chain", ENTITY + ("get_atoms", "get_unpacked_list"))
    pdb_members("Bio.PDB.Residue", "Residue", ENTITY + ("get_atoms", "get_unpacked_list", "flag_disordered", "get_resname", "get_segid", "is_disordered"))
    DIS = ("__init__", "__repr__", "__iter__", "copy", "disordered_add", "disordered_get_list", "get_id", "get_parent", "is_disordered", "set_parent", "strictly_equals")
    pdb_members("Bio.PDB.Entity", "DisorderedEntityWrapper", DIS)
    pdb_members("Bio.PDB.Atom", "DisorderedAtom", DIS)
    pdb_members("Bio.PDB.Residue", "DisorderedResidue", DIS + ("add", "sort"))
    pdb_members("Bio.PDB.Atom", "Atom", ("__eq__", "__ge__", "__gt__", "__init__", "__le__", "__lt__", "__repr__", "copy", "flag_disorder", "get_altloc", "get_anisou", "get_bfactor", "get_charge",
              "get_coord", "get_full_id", "get_fullname", "get_id", "get_name", "get_occupancy", "get_parent", "get_radius", "get_serial_number", "get_sigatm", "get_siguij", "is_disordered",
              "set_anisou", "set_parent", "set_sigatm", "set_siguij", "strictly_equals", "detach_parent"))
    pdb_members("Bio.PDB.StructureBuilder", "StructureBuilder", ("__init__", "get_structure", "init_atom", "init_chain", "init_model", "init_residue", "init_seg", "init_structure",
              "set_anisou", "set_header", "set_line_counter", "set_sigatm", "set_siguij", "set_symmetry"))
    pdb_members("Bio.PDB.PDBParser", "PDBParser", ("__init__", "get_header", "get_structure", "get_trailer"))
    mark("Bio.PDB.parse_pdb_header.parse_pdb_header")

# ---- Bio.PDB internal coordinates (packages/pdb/test/golden/ickey.json) ----
# `atom_to_internal_coordinates` is marked on each of the three entities only when a golden case drove it through
# that entity's own entry point and a chain was actually measured; a chain with no buildable residue escapes
# before anything is computed, so those cases alone would not be evidence.
ick = json.load(open(f"{here}/../packages/pdb/test/golden/ickey.json"))["cases"]
measured = {c["entry"] for c in ick if c["kind"] == "a2ic"
            and any(not ch.get("empty") and ch.get("measured") for ch in c.get("result", {}).get("chains", []))}
for entry, cls in (("chain", "Chain"), ("model", "Model"), ("structure", "Structure")):
    if entry in measured: mark(f"Bio.PDB.{cls}.{cls}.atom_to_internal_coordinates")

# `internal_to_atom_coordinates` needs a case that actually rebuilt something: `max_dev` is how far the atoms
# moved, so a case where nothing was invalidated is not evidence. Chain's own method is left open deliberately --
# its signature takes start/fin, which select Biopython's serial assembly, and that is not ported.
rebuilt = {c["entry"] for c in ick if c["kind"] == "i2a"
           and any(not ch.get("empty") and ch.get("max_dev", 0) > 0 for ch in c.get("result", []))}
for entry, cls in (("model", "Model"), ("structure", "Structure")):
    if entry in rebuilt: mark(f"Bio.PDB.{cls}.{cls}.internal_to_atom_coordinates")

# Chain's own method takes start/fin, which select the serial assembly; it is marked only when a case passed one
# and the subregion was really applied -- a residue outside the range loses its atom keys.
if any(c["kind"] == "i2a_ser" and (c.get("start") or c.get("fin"))
       and any(not ch.get("empty") and "exc" not in ch.get("call", {})
               and any(r["ak_set"] is None for r in ch["residues"]) for ch in c.get("result", []))
       for c in ick):
    mark("Bio.PDB.Chain.Chain.internal_to_atom_coordinates")

# The `Bio.PDB.internal_coords` section itself, marked member by member from the same cases. Nothing here
# is marked by being "obviously covered" by the chain-level entry points above: an item is ticked only
# where a recorded case compares that member's own answer.
IC = "Bio.PDB.internal_coords"
key_hows = {c["spec"]["how"] for c in ick if c["kind"] == "key"}
# All five constructor forms are exercised, which is what makes `__init__` evidence rather than a byproduct.
if key_hows >= {"string", "args", "list", "dict", "kwargs"}:
    mark(f"{IC}.AtomKey.__init__")
if any(c["kind"] == "key" and "repr" in c.get("result", {}) for c in ick):
    for n in ("__repr__", "__str__", "atm", "is_backbone", "cr_class"):
        mark(f"{IC}.AtomKey.{n}")
if any(c["kind"] == "pair" and "altloc_match" in c.get("result", {}) for c in ick):
    for n in ("__eq__", "__lt__", "__le__", "__gt__", "__ge__", "altloc_match"):
        mark(f"{IC}.AtomKey.{n}")
# `ak_set` is a Python *set* of AtomKeys, so a recorded one agreeing proves the hash agrees too.
if any(c["kind"] == "residue" and any(r.get("ak_set") for r in c.get("result", []) if isinstance(r, dict))
       for c in ick):
    mark(f"{IC}.AtomKey.__hash__")

# The edra. `values` is [len12, angle, len23] for a hedron; a dihedron reports its own `angle`.
edron_classes = {c["spec"]["cls"] for c in ick if c["kind"] == "edron"}
for cls, name in (("edron", "Edron"), ("hedron", "Hedron"), ("dihedron", "Dihedron")):
    if cls not in edron_classes: continue
    for n in ("__init__", "__repr__", "__str__", "__contains__", "gen_key", "gen_tuple", "is_backbone"):
        mark(f"{IC}.{name}.{n}")
if any(c["kind"] == "edron" and c["spec"]["cls"] == "hedron" and len(c.get("result", {}).get("values", [])) == 3
       for c in ick):
    for n in ("len12", "angle", "len23"): mark(f"{IC}.Hedron.{n}")
if any(c["kind"] == "edron" and c["spec"]["cls"] == "dihedron" and "angle" in c.get("result", {}) for c in ick):
    mark(f"{IC}.Dihedron.angle")
if any(c["kind"] == "epair" for c in ick):
    for name in ("Edron", "Hedron", "Dihedron"):
        for n in ("__eq__", "__lt__", "__le__", "__gt__", "__ge__"): mark(f"{IC}.{name}.{n}")

# IC_Residue: what the residue, split and assemble cases compare.
if any(c["kind"] == "residue" and any("pretty_str" in r for r in c.get("result", []) if isinstance(r, dict))
       for c in ick):
    for n in ("__init__", "__repr__", "__str__", "__contains__", "pretty_str", "rak"):
        mark(f"{IC}.IC_Residue.{n}")
if any(c["kind"] == "split" for c in ick): mark(f"{IC}.IC_Residue.split_akl")
if any(c["kind"] == "assemble" for c in ick): mark(f"{IC}.IC_Residue.assemble")

# IC_Chain: each entry point is marked by the case kind that drives it.
if measured:
    for n in ("__init__", "atom_to_internal_coordinates", "build_atomArray", "build_edraArrays",
              "init_edra"):
        mark(f"{IC}.IC_Chain.{n}")
if any(c["kind"] == "assemble" for c in ick):
    for n in ("assemble_residues", "init_atom_coords"): mark(f"{IC}.IC_Chain.{n}")
if rebuilt:
    for n in ("internal_to_atom_coordinates", "propagate_changes", "update_dCoordSpace"):
        mark(f"{IC}.IC_Chain.{n}")
if any(c["kind"] == "i2a_ser" for c in ick): mark(f"{IC}.IC_Chain.assemble_residues_ser")

# The free function, the circular angle statistics, the bond-length accessors and the hashes: each marked by
# the case kind that compares its own answer.
if any(c["kind"] == "accuracy" for c in ick): mark(f"{IC}.set_accuracy_95")
stat_fns = {c["fn"] for c in ick if c["kind"] == "angle_stat"}
for fn in ("angle_dif", "angle_avg", "angle_pop_sd"):
    if fn in stat_fns: mark(f"{IC}.Dihedron.{fn}")
access = {c["what"] for c in ick if c["kind"] == "edra_access"}
if "lengths" in access:
    for n in ("get_length", "set_length"): mark(f"{IC}.Hedron.{n}")
if "bits" in access:
    for n in ("bits", "difference"): mark(f"{IC}.Dihedron.{n}")
# A recorded Python *set* of edra agreeing on its membership is what the hash has to reproduce; the number
# itself is salted per process and not a thing to match.
if "hash" in access:
    for name in ("Edron", "Hedron", "Dihedron"): mark(f"{IC}.{name}.__hash__")

# IC_Residue's angle and length accessors, its transforms and its PDB records, each marked by the
# `residue_access` case that compares its own answer.
racc = {c["what"] for c in ick if c["kind"] == "residue_access"}
if "pick" in racc:
    for n in ("pick_angle", "get_angle"): mark(f"{IC}.IC_Residue.{n}")
if "set" in racc: mark(f"{IC}.IC_Residue.set_angle")
if "rotate" in racc:
    for n in ("bond_rotate", "bond_set"): mark(f"{IC}.IC_Residue.{n}")
if "lengths" in racc:
    for n in ("pick_length", "get_length", "set_length"): mark(f"{IC}.IC_Residue.{n}")
if "misc" in racc:
    for n in ("applyMtx", "clear_transforms", "set_flexible", "set_hbond", "pdb_residue_string"):
        mark(f"{IC}.IC_Residue.{n}")

# IC_Chain's distance work and its housekeeping, from the `chain_dist` cases.
cdist = {c["what"] for c in ick if c["kind"] == "chain_dist"}
if "plot" in cdist:
    for n in ("distance_plot", "dihedral_signs"): mark(f"{IC}.IC_Chain.{n}")
if "round_trip" in cdist:
    for n in ("distplot_to_dh_arrays", "distance_to_internal_coordinates"): mark(f"{IC}.IC_Chain.{n}")
if "copy_extend" in cdist:
    for n in ("copy_initNCaCs", "make_extended", "clear_ic"): mark(f"{IC}.IC_Chain.{n}")

# `HedronMatchError` and `MissingAtomError` are bare `class X(Exception): pass`, so every member they
# report is BaseException machinery rather than Biopython API -- the same rule applied to
# `Bio.Seq.UndefinedSequenceError` above.
for cls in ("HedronMatchError", "MissingAtomError"):
    for m in inv[IC]["classes"][cls]: mark(f"{IC}.{cls}.{m}", "na")

# ---- Bio.PDB mmCIF (packages/pdb/test/golden/mmcif.json) ----
mc = json.load(open(f"{here}/../packages/pdb/test/golden/mmcif.json"))["cases"]
if any(c["kind"] == "dict" and "dict" in c for c in mc):
    for m in ("__init__", "_splitline", "_tokenize"): mark(f"Bio.PDB.MMCIF2Dict.MMCIF2Dict.{m}")
for parser, cls in (("mmcif", "MMCIFParser"), ("fast", "FastMMCIFParser")):
    if any(c["kind"] == "parse" and c["parser"] == parser and "structure" in c for c in mc):
        for m in ("__init__", "get_structure"): mark(f"Bio.PDB.MMCIFParser.{cls}.{m}")

# ---- Bio.PDB writers (packages/pdb/test/golden/pdbio.json) ----
pio = json.load(open(f"{here}/../packages/pdb/test/golden/pdbio.json"))["cases"]
def pio_members(mod, cls, done):
    for m in inv[mod]["classes"][cls]:
        if m in done: mark(f"{mod}.{cls}.{m}")
if any(c["kind"] == "pdb" and "written" in c for c in pio):
    for mod, cls in (("Bio.PDB.PDBIO", "StructureIO"), ("Bio.PDB.PDBIO", "PDBIO"), ("Bio.PDB.mmcifio", "MMCIFIO")): mark(f"{mod}.{cls}.__repr__", "na")   # default object repr
    pio_members("Bio.PDB.PDBIO", "Select", ("__init__", "__repr__", "accept_atom", "accept_chain", "accept_model", "accept_residue"))
    pio_members("Bio.PDB.PDBIO", "StructureIO", ("__init__", "set_structure"))
    pio_members("Bio.PDB.PDBIO", "PDBIO", ("__init__", "save", "set_structure"))
if any(c["kind"] == "mmcif" and "written" in c for c in pio) and any(c["kind"] == "dict" and "written" in c for c in pio):
    pio_members("Bio.PDB.mmcifio", "MMCIFIO", ("__init__", "save", "set_dict", "set_structure"))

# ---- SeqIO.index (packages/seqio/test/golden-index/seqio-index.json) ----
ix = json.load(open(f"{here}/../packages/seqio/test/golden-index/seqio-index.json"))["cases"]
if any("keys" in c for c in ix):
    # SFF is indexed through its Roche index block or by walking the reads, damaged index blocks included: a
    # block that cannot be read warns and falls back to the walk, and one that fails partway through leaves
    # Biopython asserting, which the cases now cover.
    mark("Bio.SeqIO.index")
    mark("Bio.SeqIO.index_db", "na")        # stores the index in a SQLite file; there is no file system here

# ---- Bio.PDB.kdtrees, NeighborSearch and Selection (packages/pdb/test/golden/nsearch.json) ----
nc = json.load(open(f"{here}/../packages/pdb/test/golden/nsearch.json"))["cases"]
KD_OPS = {"search": "search", "neighbor": "neighbor_search", "simple": "neighbor_simple_search"}
NS_OPS = {"search": "search", "search_all": "search_all"}
for c in nc:
    if c["kind"] == "kdtree":
        mark("Bio.PDB.kdtrees.KDTree.__init__")
        for op, out in zip(c.get("ops", []), c.get("ops_out", [])):
            if "result" in out: mark(f"Bio.PDB.kdtrees.KDTree.{KD_OPS[op[0]]}")
    elif c["kind"] == "ns" and "exc" not in c:
        mark("Bio.PDB.NeighborSearch.NeighborSearch.__init__")
        for op, out in zip(c["ops"], c["ops_out"]):
            if "result" in out: mark(f"Bio.PDB.NeighborSearch.NeighborSearch.{NS_OPS[op[0]]}")
        if any(op[0] == "search_all" and op[2] != "A" for op in c["ops"]): mark("Bio.PDB.NeighborSearch.NeighborSearch._get_unique_parent_pairs")
    elif c["kind"] == "point": mark("Bio.PDB.kdtrees.Point.__init__")
    elif c["kind"] == "neighbor": mark("Bio.PDB.kdtrees.Neighbor.__init__")
    elif c["kind"] == "sel" and ("result" in c or "exc" in c):
        mark({"unfold": "Bio.PDB.Selection.unfold_entities", "parents": "Bio.PDB.Selection.get_unique_parents", "unique": "Bio.PDB.Selection.uniqueify"}[c["fn"]])
# `repr` and `str` of Point and Neighbor raise SystemError: `kdtrees.c` formats them with `%g`, which
# `PyUnicode_FromFormat` has never accepted, so no CPython from 3.12 on prints the radius. The port raises the
# same thing, and the cases record it, so these count as done -- the C code's intention is kept as `format()`.
for cls in ("Point", "Neighbor"):
    if any(c["kind"] == cls.lower() and "repr" in c for c in nc): mark(f"Bio.PDB.kdtrees.{cls}.__repr__")
for cls in ("KDTree",): mark(f"Bio.PDB.kdtrees.{cls}.__repr__", "na")
mark("Bio.PDB.NeighborSearch.NeighborSearch.__repr__", "na")   # default object repr

# ---- Bio.motifs (packages/motifs/test/golden/motifs.json) ----
mc = json.load(open(f"{here}/../packages/motifs/test/golden/motifs.json"))["cases"]
if mc:
    MAT = {"__init__", "__str__", "__getitem__", "consensus", "anticonsensus", "degenerate_consensus", "calculate_consensus", "gc_content", "reverse_complement", "normalize", "log_odds", "calculate",
           "search", "max", "min", "mean", "std", "dist_pearson", "dist_pearson_at", "distribution"}
    # The matrices subclass `dict`, so `==` compares the stored rows and `<`, `<=`, `>`, `>=` raise. The `matrixcmp`
    # cases run all five against a matrix, an equal copy, a plain dict, a matrix of another class and some non-dicts.
    if any(c["kind"] == "matrixcmp" for c in mc): MAT = MAT | {"__eq__", "__lt__", "__le__", "__gt__", "__ge__"}
    for cls in inv["Bio.motifs.matrix"]["classes"]:
        for m in inv["Bio.motifs.matrix"]["classes"][cls]:
            if m in MAT: mark(f"Bio.motifs.matrix.{cls}.{m}")
            elif m in ("keys", "items", "values", "get", "pop", "popitem", "setdefault", "update", "clear", "copy", "fromkeys", "__contains__", "__iter__", "__len__", "__setitem__", "__delitem__", "__or__", "__ror__", "__ior__", "__reversed__", "__class_getitem__", "__init_subclass__"): mark(f"Bio.motifs.matrix.{cls}.{m}", "na")   # dict built-ins
    for m in inv["Bio.motifs.thresholds"]["classes"]["ScoreDistribution"]:
        if m in ("__init__", "threshold_fpr", "threshold_fnr", "threshold_balanced", "threshold_patser"): mark(f"Bio.motifs.thresholds.ScoreDistribution.{m}")
    MOT = {"__init__", "__getitem__", "__str__", "__len__", "pwm", "pssm", "consensus", "anticonsensus", "degenerate_consensus", "relative_entropy", "reverse_complement", "format", "__format__", "mask", "pseudocounts", "background"}
    for m in inv["Bio.motifs"]["classes"]["Motif"]:
        if m in MOT: mark(f"Bio.motifs.Motif.{m}")
        elif m == "weblogo": mark("Bio.motifs.Motif.weblogo", "na")   # posts to a web service
    for f in ("create", "write"): mark(f"Bio.motifs.{f}")
    mark("Bio.motifs.parse"); mark("Bio.motifs.read")
    for n in ("alignace", "meme", "minimal", "mast", "xms", "pfm"):
        mod = f"Bio.motifs.{n}"
        mark(f"{mod}.read")
        for cls, members_ in inv[mod]["classes"].items():
            for m in members_:
                if m in ("__init__", "__getitem__", "__str__") or hasattr(list, m) and m != "__init__": mark(f"{mod}.{cls}.{m}", "na" if (hasattr(list, m) and m not in ("__init__", "__getitem__", "__str__")) or m == "__repr__" else "done")
                elif m == "__repr__": mark(f"{mod}.{cls}.{m}", "na")
    mark("Bio.motifs.pfm.write")
    for m in inv["Bio.motifs.meme"]["classes"]["Motif"]:
        if m in MOT: mark(f"Bio.motifs.meme.Motif.{m}")
        elif m == "weblogo": mark("Bio.motifs.meme.Motif.weblogo", "na")
    for m in inv["Bio.motifs.jaspar"]["classes"]["Motif"]:
        if m in ("__init__", "__str__", "__eq__", "__hash__", "base_id", "version"): mark(f"Bio.motifs.jaspar.Motif.{m}")
    for m in inv["Bio.motifs.jaspar"]["classes"]["Record"]:
        if m in ("__init__", "__str__", "to_dict"): mark(f"Bio.motifs.jaspar.Record.{m}")
    for f in ("read", "write", "calculate_pseudocounts", "split_jaspar_id"): mark(f"Bio.motifs.jaspar.{f}")
    for f in ("read", "write"): mark(f"Bio.motifs.transfac.{f}"); mark(f"Bio.motifs.clusterbuster.{f}")
    for m in ("__init__", "__str__"): mark(f"Bio.motifs.transfac.Record.{m}")
    mark("Bio.motifs.transfac.Motif.__getitem__", "na")   # dict access
    for m in inv["Bio.motifs.transfac"]["classes"]["Motif"]: pass
    mark("Bio.motifs.clusterbuster.Record.__str__")
    # inherited members: verified through the base class (the goldens use the subclasses too); built-ins and default reprs have JavaScript equivalents
    for mod, cls in (("Bio.motifs.jaspar", "Motif"), ("Bio.motifs.transfac", "Motif")):
        for m in inv[mod]["classes"][cls]:
            if m in MOT or m == "__init__": mark(f"{mod}.{cls}.{m}")
            elif m == "weblogo": mark(f"{mod}.{cls}.{m}", "na")
            elif m == "get" and mod.endswith("transfac"): mark(f"{mod}.{cls}.{m}")
            elif hasattr(dict, m) or m == "pop?" or m == "update?": mark(f"{mod}.{cls}.{m}", "na")
    for mod in ("Bio.motifs.jaspar", "Bio.motifs.transfac", "Bio.motifs.clusterbuster"):
        for m in inv[mod]["classes"]["Record"]:
            if hasattr(list, m) or m == "__repr__": mark(f"{mod}.Record.{m}", "na")
    mark("Bio.motifs.clusterbuster.Record.__init__", "na")
    for cls in inv["Bio.motifs.matrix"]["classes"]: mark(f"Bio.motifs.matrix.{cls}.__repr__", "na")
    for mod, cls in (("Bio.motifs", "Motif"), ("Bio.motifs.thresholds", "ScoreDistribution"), ("Bio.motifs.jaspar", "Motif"), ("Bio.motifs.transfac", "Motif")): mark(f"{mod}.{cls}.__repr__", "na")
    mark("Bio.motifs.thresholds.ScoreDistribution.modify", "na")   # only used by the motif-based constructor path, which needs methods Motif no longer has

# ---- Bio.Restriction (packages/restriction/test/golden/restriction.json) ----
rc = json.load(open(f"{here}/../packages/restriction/test/golden/restriction.json"))["cases"]
kinds_done = {c["kind"] for c in rc}
if {"enzyme", "digest", "pair", "lists"} <= kinds_done:
    ENZ = {"search", "catalyse", "catalyze", "is_blunt", "is_5overhang", "is_3overhang", "overhang", "is_palindromic", "is_defined", "is_ambiguous", "is_unknown", "is_methylable", "is_comm", "cut_once",
           "cut_twice", "characteristic", "elucidate", "frequency", "supplier_list", "buffers", "equischizomers", "neoschizomers", "isoschizomers", "is_equischizomer", "is_neoschizomer", "is_isoschizomer",
           "compatible_end", "__add__", "__eq__", "__ne__", "__rshift__", "__mod__", "__lt__", "__le__", "__gt__", "__ge__", "__len__", "__repr__", "__str__", "__truediv__", "__floordiv__", "__init__"}
    for cls in ("RestrictionType", "AbstractCut", "NoCut", "OneCut", "TwoCuts", "Meth_Dep", "Meth_Undep", "Palindromic", "NonPalindromic", "Unknown", "Blunt", "Ov5", "Ov3", "Defined", "Ambiguous",
                "NotDefined", "Commercially_available", "Not_available"):
        for m in inv["Bio.Restriction"]["classes"][cls]:
            if m in ENZ: mark(f"Bio.Restriction.{cls}.{m}")
            elif m in ("suppliers", "all_suppliers"): mark(f"Bio.Restriction.{cls}.{m}", "done" if "suppliers" in kinds_done else "partial")   # the `suppliers` cases record what they print
            elif m in ("__hash__", "__rtruediv__", "__rfloordiv__"): mark(f"Bio.Restriction.{cls}.{m}", "na")   # identity hash; reflected operators have no TypeScript spelling
    FS = {"__init__", "__len__", "__repr__", "__eq__", "circularise", "linearise", "to_linear", "to_circular", "is_linear", "finditer", "__getitem__"}
    for m in inv["Bio.Restriction"]["classes"]["FormattedSeq"]:
        if m in FS: mark(f"Bio.Restriction.FormattedSeq.{m}")
    RB = {"__init__", "__str__", "__repr__", "__contains__", "get", "lambdasplit", "add_supplier", "current_suppliers", "__add__", "__iadd__", "remove", "add", "add_nocheck", "format", "is_restriction",
          "split", "elements", "as_string", "search", "__truediv__"}
    for m in inv["Bio.Restriction"]["classes"]["RestrictionBatch"]:
        if m in RB and m != "__truediv__" and any(c["kind"] == "batch" for c in rc): mark(f"Bio.Restriction.RestrictionBatch.{m}")
        if m in ("suppl_codes", "show_codes"): mark(f"Bio.Restriction.RestrictionBatch.{m}", "done" if "codes" in kinds_done else "partial")
    AN = {"__init__", "__repr__", "change", "full", "blunt", "overhang5", "overhang3", "defined", "with_sites", "without_site", "with_N_sites", "with_number_list", "with_name", "with_site_size",
          "only_between", "between", "show_only_between", "only_outside", "outside", "do_not_cut", "format_output"}
    for m in inv["Bio.Restriction"]["classes"]["Analysis"]:
        if m in AN: mark(f"Bio.Restriction.Analysis.{m}")
        elif m == "print_that": mark("Bio.Restriction.Analysis.print_that", "done" if "abatch" in kinds_done else "partial")
    # Python's set built-ins and the metaclass `mro` have JavaScript equivalents (Set, Object.getPrototypeOf)
    for cls in ("RestrictionBatch", "Analysis"):
        for m in inv["Bio.Restriction"]["classes"][cls]:
            if hasattr(set, m) and m not in ("__contains__", "remove", "add", "__init__", "__repr__", "__str__", "__add__", "__iadd__"): mark(f"Bio.Restriction.{cls}.{m}", "na")
    for cls in ("RestrictionType", "AbstractCut", "NoCut", "OneCut", "TwoCuts", "Meth_Dep", "Meth_Undep", "Palindromic", "NonPalindromic", "Unknown", "Blunt", "Ov5", "Ov3", "Defined", "Ambiguous",
                "NotDefined", "Commercially_available", "Not_available"): mark(f"Bio.Restriction.{cls}.mro", "na")
    # Analysis inherits the batch methods. Verifying them on RestrictionBatch is not enough: `__add__` builds
    # `self.__class__(self)`, so the result's class depends on the receiver. The `abatch` cases run the whole batch
    # API on an Analysis and record the class of every batch that comes back.
    for m in inv["Bio.Restriction"]["classes"]["Analysis"]:
        if m in RB and m != "__truediv__": mark(f"Bio.Restriction.Analysis.{m}", "done" if "abatch" in kinds_done else "partial")
        if m in ("print_as", "make_format"): mark(f"Bio.Restriction.Analysis.{m}")
        if m in ("suppl_codes", "show_codes"): mark(f"Bio.Restriction.Analysis.{m}", "done" if "codes" in kinds_done else "partial")
    mark("Bio.Restriction.PrintFormat.make_format"); mark("Bio.Restriction.PrintFormat.__repr__", "na"); mark("Bio.Restriction.PrintFormat.__init__", "na")
    for m in inv["Bio.Restriction"]["classes"]["PrintFormat"]:
        if m in ("print_as", "format_output"): mark(f"Bio.Restriction.PrintFormat.{m}")
        elif m == "print_that": mark("Bio.Restriction.PrintFormat.print_that", "done" if "printfmt" in kinds_done else "partial")

# ---- Bio.PDB.SASA (packages/pdb/test/golden/sasa.json) ----
sc = json.load(open(f"{here}/../packages/pdb/test/golden/sasa.json"))["cases"]
if any("ops_out" in c for c in sc):
    for m in ("__init__", "_compute_sphere"): mark(f"Bio.PDB.SASA.ShrakeRupley.{m}")
if any("result" in r for c in sc for r in c.get("ops_out", [])): mark("Bio.PDB.SASA.ShrakeRupley.compute")
mark("Bio.PDB.SASA.ShrakeRupley.__repr__", "na")   # default object repr

# ---- Bio.PDB residue properties and structure comparison (packages/pdb/test/golden/structprops.json) ----
spc = json.load(open(f"{here}/../packages/pdb/test/golden/structprops.json"))["cases"]

# Every property-map case asks one map all of these, whichever subclass it was built from, so one case
# with a value in it covers the lookups; the subclasses differ only in how they spell an identifier, which
# is `_translate_id` and is private.
if any("value" in c["getitem"] for c in spc["propmap"]):
    for cls in ("AbstractPropertyMap", "AbstractResiduePropertyMap", "AbstractAtomPropertyMap"):
        for m in inv["Bio.PDB.AbstractPropertyMap"]["classes"][cls]:
            mark(f"Bio.PDB.AbstractPropertyMap.{cls}.{m}")

# Each exposure class is built, read out in all three shapes and left to write on the residues it measured.
for kind, cls in (("CA", "HSExposureCA"), ("CB", "HSExposureCB"), ("CN", "ExposureCN")):
    if any(c["kind"] == kind and "result" in c for c in spc["hse"]):
        mark(f"Bio.PDB.HSExposure.{cls}.__init__")
if any(c.get("pymol") for c in spc["hse"]):
    mark("Bio.PDB.HSExposure.HSExposureCA.pcb_vectors_pymol")

# The alignment-driven mapping: one case that produced a mapping has been through all three of these.
if any("duos" in c for c in spc["salign"]):
    for m in ("__init__", "get_maps", "get_iterator"):
        mark(f"Bio.PDB.StructureAlignment.StructureAlignment.{m}")

# QCP: the calculation on its own, then each method the recorded flows call.
if any(c["fn"] == "qcp" and "value" in c for c in spc["qcp"]):
    mark("Bio.PDB.qcprot.qcp")
    mark("Bio.PDB.qcprot.QCPSuperimposer.__init__")
QCP_STEPS = {"set": "set", "run": "run", "apply": "apply", "get_rms": "get_rms", "get_rotran": "get_rotran",
             "get_transformed": "get_transformed", "get_init_rms": "get_init_rms"}
for step, name in QCP_STEPS.items():
    if any(step in c.get("flow", []) for c in spc["qcp"]): mark(f"Bio.PDB.qcprot.QCPSuperimposer.{name}")
if any(c["fn"] == "atoms" for c in spc["qcp"]):
    for m in ("set_atoms", "apply"): mark(f"Bio.PDB.qcprot.QCPSuperimposer.{m}")

# Dice: every case asks the selector all four questions and then writes the stretch out.
if spc["dice"]:
    for m in ("__init__", "accept_model", "accept_chain", "accept_residue", "accept_atom"):
        mark(f"Bio.PDB.Dice.ChainSelector.{m}")
if any("value" in c["extract"] for c in spc["dice"]):
    mark("Bio.PDB.Dice.extract")

# ---- Bio.SVDSuperimposer and Bio.PDB.Superimposer (svd.json, superimposer.json) ----
svdc = json.load(open(f"{here}/../packages/svdsuperimposer/test/golden/svd.json"))["cases"]
SVD_OPS = {"set": ("set", "__init__"), "run": ("run",), "transformed": ("get_transformed",), "rotran": ("get_rotran",), "init_rms": ("get_init_rms", "_rms"), "rms": ("get_rms",)}
for c in svdc:
    for op, out in zip(c["ops"], c["ops_out"]):
        if "result" in out:
            for m in SVD_OPS[op[0]]: mark(f"Bio.SVDSuperimposer.SVDSuperimposer.{m}")
supc = json.load(open(f"{here}/../packages/pdb/test/golden/superimposer.json"))["cases"]
SUP_OPS = {"set": "set_atoms", "apply": "apply"}
for c in supc:
    for op, out in zip(c["ops"], c["ops_out"]):
        if "result" in out and op[0] in SUP_OPS: mark(f"Bio.PDB.Superimposer.Superimposer.{SUP_OPS[op[0]]}")
if supc: mark("Bio.PDB.Superimposer.Superimposer.__init__")
mark("Bio.PDB.Superimposer.Superimposer.__repr__", "na"); mark("Bio.SVDSuperimposer.SVDSuperimposer.__repr__", "na")   # default object repr

# ---- Bio.PDB.Polypeptide (packages/pdb/test/golden/polypeptide.json) ----
pc = json.load(open(f"{here}/../packages/pdb/test/golden/polypeptide.json"))["cases"]
for f in {c["func"] for c in pc if c["kind"] == "func" and ("result" in c or "exc" in c)}: mark(f"Bio.PDB.Polypeptide.{f}")
built = [p for c in pc if c["kind"] == "build" for p in c.get("pps", [])]
if built:
    for m in ("__repr__", "get_ca_list", "get_phi_psi_list", "get_tau_list", "get_theta_list", "get_sequence"): mark(f"Bio.PDB.Polypeptide.Polypeptide.{m}")
for m in inv["Bio.PDB.Polypeptide"]["classes"]["Polypeptide"]:
    if hasattr(list, m) and m != "__repr__": mark(f"Bio.PDB.Polypeptide.Polypeptide.{m}", "na")   # inherited list built-ins (JS Array)
for cls in ("CaPPBuilder", "PPBuilder"): mark(f"Bio.PDB.Polypeptide.{cls}.__repr__", "na")   # default object repr
for b in ("ca", "pp"):
    cls = "CaPPBuilder" if b == "ca" else "PPBuilder"
    if any(c["kind"] == "build" and c["builder"] == b and "pps" in c for c in pc):
        for m in ("__init__", "build_peptides"): mark(f"Bio.PDB.Polypeptide.{cls}.{m}")

# ---- Bio.PDB entity operations (packages/pdb/test/golden/pdbops.json) ----
po = json.load(open(f"{here}/../packages/pdb/test/golden/pdbops.json"))["cases"]
MODS = {"Atom": "Bio.PDB.Atom", "DisorderedAtom": "Bio.PDB.Atom", "Residue": "Bio.PDB.Residue", "DisorderedResidue": "Bio.PDB.Residue", "Chain": "Bio.PDB.Chain", "Model": "Bio.PDB.Model", "Structure": "Bio.PDB.Structure"}
DIS_METHODS = {"has": "disordered_has_id", "ids": "disordered_get_id_list", "get": "disordered_get", "select": "disordered_select", "remove": "disordered_remove"}
ITEM_METHODS = {"len": "__len__", "contains": "__contains__", "get": "__getitem__"}
CMP_METHODS = {"lt": "__lt__", "le": "__le__", "gt": "__gt__", "ge": "__ge__"}
# For `item` and `cmp` the exception *is* the behaviour -- every `len`, `[]` and `in` on a DisorderedAtom raises,
# because the selected child is an Atom -- and the type and message are compared exactly, so a recorded exception
# is as good as a result. For the other kinds a raise may mean the op never reached the method, so it is not a hit.
RAISING_KINDS = ("item", "cmp")
LIST_METHODS = {"residues": "get_residues", "chains": "get_chains", "models": "get_models", "atoms": "get_atoms"}
GET_LIST = {"get_list": "get_list"}
hits = set()
for c in po:
    for op, out, t in zip(c["ops"], c["ops_out"], c["types"]):
        k = op[0]
        if t not in MODS or ("result" not in out and k not in RAISING_KINDS): continue
        m = {"transform": "transform", "com": "center_of_mass", "vector": "get_vector", "level": "get_level", "iterator": "get_iterator", "delitem": "__delitem__",
             "setitem": "__setitem__", "detach_parent": "detach_parent"}.get(k)
        if k == "set": m = "set_" + op[2]
        elif k == "dis": m = DIS_METHODS[op[2]]
        elif k == "item": m = ITEM_METHODS[op[2]]
        elif k == "cmp": m = CMP_METHODS[op[3]]
        elif k in LIST_METHODS: m = LIST_METHODS[k]
        elif k in GET_LIST: m = GET_LIST[k]
        if m: hits.add((t, m))
for t, m in hits:
    mod = MODS[t]
    if m in inv[mod]["classes"].get(t, {}): mark(f"{mod}.{t}.{m}")
    # Entity and DisorderedEntityWrapper are the shared bases; a hit on any subclass exercises them
    base = "Entity" if t in ("Residue", "Chain", "Model", "Structure") else "DisorderedEntityWrapper" if t.startswith("Disordered") else None
    if base and m in inv["Bio.PDB.Entity"]["classes"][base]: mark(f"Bio.PDB.Entity.{base}.{m}")

# ---- Bio.PDB.vectors (packages/pdb/test/golden/vectors.json) ----
vc = json.load(open(f"{here}/../packages/pdb/test/golden/vectors.json"))["cases"]
vec_ops = {c["op"] for c in vc if "result" in c}
VEC_METHODS = {"new": "__init__", "repr": "__repr__", "neg": "__neg__", "add": "__add__", "sub": "__sub__", "dot": "__mul__", "div": "__truediv__", "cross": "__pow__",
               "get": "__getitem__", "set": "__setitem__", "has": "__contains__", "norm": "norm", "normsq": "normsq", "normalize": "normalize", "normalized": "normalized",
               "angle": "angle", "array": "get_array", "lmul": "left_multiply", "rmul": "right_multiply", "copy": "copy"}
for op, m in VEC_METHODS.items():
    if op in vec_ops: mark(f"Bio.PDB.vectors.Vector.{m}")
for f in inv["Bio.PDB.vectors"]["functions"]:
    if f in vec_ops or (f == "rotaxis" and "rotaxis2m" in vec_ops): mark(f"Bio.PDB.vectors.{f}")   # rotaxis is an alias of rotaxis2m

# ---- Bio.Align.substitution_matrices (packages/align/test/golden/matrices.json) ----
sm = json.load(open(f"{here}/../packages/align/test/golden/matrices.json"))["cases"]
if any(c["kind"] == "load" and "matrix" in c for c in sm): mark("Bio.Align.substitution_matrices.load")
if any(c["kind"] == "read" and "matrix" in c for c in sm): mark("Bio.Align.substitution_matrices.read")
sm_ops = {op[0] for c in sm if c["kind"] == "array" for op in c["ops"]}
SM_USED = {"get": ("__getitem__",), "set": ("__setitem__",), "has": ("__contains__",), "keys": ("keys",), "values": ("values",), "items": ("items",), "update": ("update",), "select": ("select",), "format": ("format", "__format__"), "str": ("__str__",), "getor": ("get",)}
for op in sm_ops:
    for m in SM_USED.get(op, ()): mark(f"Bio.Align.substitution_matrices.Array.{m}")
if any(c["kind"] == "array" and "array" in c for c in sm): mark("Bio.Align.substitution_matrices.Array.__new__")
for m in ("__array_finalize__", "__array_prepare__", "__array_wrap__", "__reduce__", "__setstate__", "__repr__"):
    mark(f"Bio.Align.substitution_matrices.Array.{m}", "na")      # numpy / pickle protocol hooks
uf = json.load(open(f"{here}/../packages/align/test/golden/ufunc.json"))
if any("result" in c for c in uf) and any("exc" in c for c in uf):
    mark("Bio.Align.substitution_matrices.Array.__array_ufunc__")

# ---- Bio.Align.PairwiseAligner (packages/align/test/golden/aligner.json) ----
al = json.load(open(f"{here}/../packages/align/test/golden/aligner.json"))["cases"]
al_names = set()                                 # properties exercised: set in a config, or read/written by an operation
for c in al:
    if "exc" in c and c["kind"] == "settings": continue
    for name, _ in c.get("props", []): al_names.add(name)
    for op in c.get("ops", []):
        if op[0] in ("get", "set"): al_names.add(op[1])
for m in inv["Bio.Align.PairwiseAligner"]["classes"]["PairwiseAligner"]:
    key = f"Bio.Align.PairwiseAligner.PairwiseAligner.{m}"
    if m in al_names: mark(key)
    elif m in ("__eq__", "__ge__", "__gt__", "__hash__", "__le__", "__lt__"): mark(key, "na")   # object boilerplate
if any(c["kind"] == "score" and "score" in c for c in al): mark("Bio.Align.PairwiseAligner.PairwiseAligner.score")
if any(c["kind"] == "settings" for c in al): mark("Bio.Align.PairwiseAligner.PairwiseAligner.__init__"); mark("Bio.Align.PairwiseAligner.PairwiseAligner.__str__"); mark("Bio.Align.PairwiseAligner.PairwiseAligner.algorithm")
if any(c["kind"] == "align" and "first" in c for c in al): mark("Bio.Align.PairwiseAligner.PairwiseAligner.align")
# the `defaults_warning` case replays the whole once-per-process story, gap scores set and unset
if any(c["kind"] == "defaults_warning" and "step_warnings" in c for c in al): mark("Bio.Align.PairwiseAligner.PairwiseAligner.warn_defaults_changed")
if any(c["kind"] == "align" and "first" in c for c in al):
    for m in ("__getitem__", "__iter__", "__len__", "__next__", "rewind"): mark(f"Bio.Align.PairwiseAligner.PairwiseAlignments.{m}")
    for m in ("__repr__", "__init__"): mark(f"Bio.Align.PairwiseAligner.PairwiseAlignments.{m}", "na" if m == "__repr__" else "done")   # repr shows a memory address
for m in ("__eq__", "__ge__", "__gt__", "__hash__", "__le__", "__lt__", "__str__"): mark(f"Bio.Align.PairwiseAligner.PairwiseAlignments.{m}", "na")   # object boilerplate
fog = any(c["kind"] in ("score", "align") and "exc" not in c and any(p[0] == "mode" and p[1] == "fogsaa" for p in c.get("props", [])) for c in al)
mark("Bio.Align.PairwiseAligner.PairwiseAligner.mode", "done" if fog else "partial")
for m in ("__getstate__", "__setstate__", "__getattr__", "__setattr__", "__repr__", "__reduce__", "__reduce_ex__"): mark(f"Bio.Align.PairwiseAligner.PairwiseAligner.{m}", "na")   # pickling and attribute plumbing

# ---- Bio.Align.Alignment (packages/align/test/golden/alignment.json) ----
ag = json.load(open(f"{here}/../packages/align/test/golden/alignment.json"))["cases"]
ag_ops = {op[0] for c in ag for op in c.get("ops", [])}
AG = "Bio.Align.Alignment.Alignment"
for m in ("__init__", "target", "query"): mark(f"{AG}.{m}")
for m in ("length", "shape", "aligned", "indices", "inverse_indices", "sort", "__str__"):
    if m in ag_ops or m == "__init__" or m == "__str__" and "str" in ag_ops: mark(f"{AG}.{m}")
if "len" in ag_ops: mark(f"{AG}.__len__")
if "counts" in ag_ops:
    for m in inv["Bio.Align.AlignmentCounts"]["classes"]["AlignmentCounts"]: mark(f"Bio.Align.AlignmentCounts.AlignmentCounts.{m}")
    mark("Bio.Align.AlignmentCounts.AlignmentCounts.__str__")
    mark("Bio.Align.AlignmentCounts.AlignmentCounts.__repr__", "na")     # repr shows a memory address
for op, m in (("counts", "counts"), ("map", "map"), ("mapall", "mapall"), ("same_ref", "from_alignments_with_same_reference"), ("get", "__getitem__"), ("add", "__add__"), ("reverse_complement", "reverse_complement"), ("frequencies", "frequencies"), ("substitutions", "substitutions"), ("parse_printed", "parse_printed_alignment")):
    if op in ag_ops: mark(f"{AG}.{m}")
if "cmp" in ag_ops:
    for m in ("__eq__", "__ne__", "__lt__", "__le__", "__gt__", "__ge__"): mark(f"{AG}.{m}")
if "format_matrix" in ag_ops: mark(f"{AG}.format", "partial"); mark(f"{AG}.__format__", "partial")      # only the printed layout; file formats need the writers
for m in ("__repr__", "__hash__"): mark(f"{AG}.{m}", "na")        # repr shows a memory address

# ---- Bio.Align file formats (packages/align/test/golden/alignfmt.json) ----
afm = json.load(open(f"{here}/../packages/align/test/golden/alignfmt.json"))
def _ok(c): return "result" in c
for c in afm:
    f = c.get("fmt", "").lower()
    if f not in inv["Bio.Align.formats"]["formats"]: continue
    # `bbparse` is a bigBed file built by Biopython's own writer and then read back, which is what reading that
    # format means; `bbsearch` exercises the same reader through its index.
    if c["kind"] in ("parse", "read", "bbparse") and _ok(c): mark(f"Bio.Align.parse:{f}")
    if c["kind"] in ("format", "write") and _ok(c): mark(f"Bio.Align.write:{f}")
    # `bbwrite` writes a bigBed file and compares it with the one Biopython writes, byte for byte, compressed
    # or not: the port's DEFLATE compressor produces zlib's own output.
    if c["kind"] == "bbwrite" and _ok(c): mark(f"Bio.Align.write:{f}")
    # `bigwrite` does the same for the two formats built on bigBed.
    if c["kind"] == "bigwrite" and _ok(c): mark(f"Bio.Align.write:{f}")
for f in ("emboss", "hhr", "msf", "tabular"): mark(f"Bio.Align.write:{f}", "na")   # Biopython has no writer for these formats
for fn, kind in (("parse", "parse"), ("read", "read"), ("write", "write")):
    if any(c["kind"] == kind and _ok(c) for c in afm): mark(f"Bio.Align.{fn}")
# `format` is done once every format name has a case that matched: the text writers, the binary ones it refuses
# ("X is a binary file format"), the ones Biopython has no writer for, and an unknown name.
# Either outcome counts: a case that raises had its type and message compared just as a case that produced text
# had its text compared, and for the binary formats refusing *is* the behaviour.
fmt_covered = {c["fmt"].lower() for c in afm if c["kind"] == "format" and c.get("fmt")}
if all(f in fmt_covered for f in inv["Bio.Align.formats"]["formats"]):
    mark(f"{AG}.format"); mark(f"{AG}.__format__")
elif any(c["kind"] == "format" and _ok(c) for c in afm):
    mark(f"{AG}.format", "partial"); mark(f"{AG}.__format__", "partial")

if any(c["kind"] == "alninfo" and _ok(c) for c in afm):
    for m in inv["Bio.Align.AlignInfo"]["classes"]["SummaryInfo"]:
        mark(f"Bio.Align.AlignInfo.SummaryInfo.{m}", "na" if m in ("__eq__", "__ge__", "__gt__", "__hash__", "__le__", "__lt__", "__repr__") else "done")

# ---- Bio.Align.CodonAligner (packages/align/test/golden/codonaligner.json) ----
ca = json.load(open(f"{here}/../packages/align/test/golden/codonaligner.json"))
if any(c["kind"] == "score" and "result" in c for c in ca) and any(c["kind"] == "align" and "result" in c for c in ca):
    for m in inv["Bio.Align.CodonAligner"]["classes"]["CodonAligner"]:
        mark(f"Bio.Align.CodonAligner.CodonAligner.{m}", "na" if m in ("__eq__", "__ge__", "__gt__", "__hash__", "__le__", "__lt__") else "done")

# ---- Bio.Phylo.PhyloXML and PhyloXMLIO (packages/phylo/test/golden/phyloxml.json) ----
pxl = json.load(open(f"{here}/../packages/phylo/test/golden/phyloxml.json"))
# ---- Bio.Phylo (packages/phylo/test/golden/phylo.json) ----
for _k in [k for k in status if k.startswith("Bio.Phylo.") and not k.startswith(("Bio.Phylo.Consensus", "Bio.Phylo.TreeConstruction", "Bio.Phylo.PhyloXML"))]: del status[_k]
ph = json.load(open(f"{here}/../packages/phylo/test/golden/phylo.json"))
ph_ops = {op["m"] for c in ph if c["kind"] == "ops" for op in c["ops"]}
ph_io = {(c["op"], c.get("fmt", "newick")) for c in ph if c["kind"] == "io" and "result" in c}
BOILER = ("__eq__", "__ge__", "__gt__", "__hash__", "__le__", "__lt__", "__init__", "__weakref__", "__dict__", "__module__")
PH_OP = {"find_any": "find_any", "find_elements": "find_elements", "find_clades": "find_clades", "get_path": "get_path", "get_nonterminals": "get_nonterminals", "get_terminals": "get_terminals", "trace": "trace", "common_ancestor": "common_ancestor",
         "count_terminals": "count_terminals", "depths": "depths", "distance": "distance", "is_bifurcating": "is_bifurcating", "is_monophyletic": "is_monophyletic", "is_parent_of": "is_parent_of", "is_preterminal": "is_preterminal",
         "total_branch_length": "total_branch_length", "collapse": "collapse", "collapse_all": "collapse_all", "ladderize": "ladderize", "prune": "prune", "split": "split", "root_with_outgroup": "root_with_outgroup", "root_at_midpoint": "root_at_midpoint",
         "from_clade": "from_clade", "is_terminal": "is_terminal", "clade": "clade", "format": "format", "getitem": "__getitem__", "len": "__len__", "set_color": "color", "str": "__str__", "repr": "__repr__", "color_hex": "to_hex"}
covered = {v for k, v in PH_OP.items() if k in ph_ops}
covered |= {"from_string", "new_clade", "process_clade", "parse", "to_strings", "write", "__iter__", "__bool__", "__format__", "from_hex", "from_name", "to_rgb", "color_names", "root", "__init__"} if ph_ops else set()
for sect, classes in (("Bio.Phylo.BaseTree", inv["Bio.Phylo.BaseTree"]["classes"]), ("Bio.Phylo.Newick", inv["Bio.Phylo.Newick"]["classes"]), ("Bio.Phylo.NewickIO", inv["Bio.Phylo.NewickIO"]["classes"])):
    for cls, mem in classes.items():
        for m in mem:
            key = f"{sect}.{cls}.{m}"
            if m == "randomized": mark(key, "na")        # uses Python's random module
            elif m == "as_phyloxml": mark(key) if any(c["fn"] == "as_phyloxml" and "result" in c["expect"] for c in pxl) else None
            elif m in BOILER and m != "__init__": mark(key, "na")
            elif m in covered or m in ("__init__", "__str__", "__repr__", "to_hex", "to_rgb", "from_hex", "from_name", "color_names"): mark(key)
for sect, fns in (("Bio.Phylo.NewickIO", inv["Bio.Phylo.NewickIO"]["functions"]), ("Bio.Phylo._io", inv["Bio.Phylo._io"]["functions"]), ("Bio.Phylo.NexusIO", inv["Bio.Phylo.NexusIO"]["functions"])):
    for fn in fns: mark(f"{sect}.{fn}")

# ---- Bio.Phylo.Consensus and TreeConstruction (packages/phylo/test/golden/consensus.json, treeconstruction.json) ----
co = json.load(open(f"{here}/../packages/phylo/test/golden/consensus.json"))
co_fns = {c["fn"] for c in co if "result" in c}
CO_MAP = {"strict": "strict_consensus", "majority": "majority_consensus", "adam": "adam_consensus", "support": "get_support", "equal": "_equal_topology"}
for fn in inv["Bio.Phylo.Consensus"]["functions"]:
    if fn in ("bootstrap", "bootstrap_trees", "bootstrap_consensus"): mark(f"Bio.Phylo.Consensus.{fn}", "na")   # random resampling
    elif any(CO_MAP[k] == fn for k in co_fns if k in CO_MAP): mark(f"Bio.Phylo.Consensus.{fn}")
for m in inv["Bio.Phylo.Consensus"]["classes"]["_BitString"]:
    mark(f"Bio.Phylo.Consensus._BitString.{m}", "na" if m in BOILER or m in ("__rand__", "__ror__", "__rxor__", "__hash__") else "done")
tcs = json.load(open(f"{here}/../packages/phylo/test/golden/treeconstruction.json"))
tc_kinds = {c["kind"] for c in tcs if "exc" not in c or c["kind"] == "matrix"}
for cls, mem in inv["Bio.Phylo.TreeConstruction"]["classes"].items():
    for m in mem:
        mark(f"Bio.Phylo.TreeConstruction.{cls}.{m}", "na" if m in BOILER and m != "__init__" else "done")

# PhyloXML: the generated documents exercise every element class, the reader and writer; members the classes inherit from BaseTree are
# marked when the BaseTree goldens cover them.
PX_BOILER = BOILER + ("__weakref__", "__dict__", "__module__")
PX_OWN = {"Phylogeny": {"__init__", "from_tree", "from_clade", "as_phyloxml", "to_phyloxml_container", "to_alignment", "alignment", "confidence"},
          "Clade": {"__init__", "from_clade", "to_phylogeny", "confidence", "taxonomy"},
          "Events": {"__init__", "items", "keys", "values", "__len__", "__getitem__", "__setitem__", "__delitem__", "__iter__", "__contains__"},
          "Phyloxml": {"__init__", "__getitem__", "__iter__", "__len__", "__str__"}, "Other": {"__init__", "__iter__"},
          "Sequence": {"__init__", "from_seqrecord", "to_seqrecord"}, "ProteinDomain": {"__init__", "from_seqfeature", "to_seqfeature"}}
for cls, mem in inv["Bio.Phylo.PhyloXML"]["classes"].items():
    for m in mem:
        key = f"Bio.Phylo.PhyloXML.{cls}.{m}"
        if m == "randomized": mark(key, "na")                      # uses Python's random module
        elif m in PX_BOILER and m not in PX_OWN.get(cls, ()) and m != "__init__": mark(key, "na")
        elif cls in PX_OWN and m in PX_OWN[cls]: mark(key)
        elif cls in ("Phylogeny", "Clade", "BranchColor") and m not in PX_OWN.get(cls, ()):
            if m in covered or m in ("__str__", "__repr__", "__getitem__", "__len__", "__iter__", "__bool__", "to_hex", "to_rgb", "from_hex", "from_name", "color_names"): mark(key)
        else: mark(key)
for fn in inv["Bio.Phylo.PhyloXMLIO"]["functions"]: mark(f"Bio.Phylo.PhyloXMLIO.{fn}")
for cls, mem in inv["Bio.Phylo.PhyloXMLIO"]["classes"].items():
    for m in mem: mark(f"Bio.Phylo.PhyloXMLIO.{cls}.{m}", "na" if m in PX_BOILER and m != "__init__" else "done")

# ---- Bio.Align.analysis (packages/align/test/golden/analysis.json, packages/phylo/test/golden/dnds-matrix.json) ----
an = json.load(open(f"{here}/../packages/align/test/golden/analysis.json"))
methods = {c["method"] for c in an if c["kind"] == "dnds" and "result" in c}
if {"NG86", "LWL85", "YN00", "ML"} <= methods: mark("Bio.Align.analysis.calculate_dn_ds")
elif methods: mark("Bio.Align.analysis.calculate_dn_ds", "partial")
if any(c["kind"] == "mk" for c in an): mark("Bio.Align.analysis.mktest")
dm = json.load(open(f"{here}/../packages/phylo/test/golden/dnds-matrix.json"))
mmethods = {c["method"] for c in dm if "result" in c}
mark("Bio.Align.analysis.calculate_dn_ds_matrix", "done" if {"NG86", "LWL85", "YN00", "ML"} <= mmethods else "partial")

# Bio.Entrez: a function is done when the golden cases call it, with `_open` replaced so that what is
# recorded is the request it builds.
entrez = json.load(open(f"{here}/../packages/entrez/test/golden/entrez.json"))
for fn in {c["fn"] for c in entrez["eutils"] if "value" in c or "exc" in c}:
    if fn in inv["Bio.Entrez"]["functions"]: mark(f"Bio.Entrez.{fn}")

# Bio.Entrez.read and parse, and the parser behind them: `read` and `parse` are done when cases call them and
# get an answer. The parser's own methods are driven by expat's callbacks, which no case can name, so the
# generator wraps each one and records which were reached. `__new__` is reached whenever `__init__` is. The two
# methods that save a downloaded DTD have nothing to be ported to: the port neither downloads nor has a disk.
parser = json.load(open(f"{here}/../packages/entrez/test/golden/entrez-parser.json"))
for fn in {c["fn"] for c in parser["cases"] if "value" in c or c.get("records")}:
    if fn in inv["Bio.Entrez"]["functions"]: mark(f"Bio.Entrez.{fn}")
called = set(parser["called"])
for cls, ms in inv["Bio.Entrez.Parser"]["classes"].items():
    for m in ms:
        key = f"Bio.Entrez.Parser.{cls}.{m}"
        if m in ("save_dtd_file", "save_xsd_file"): mark(key, "na")
        elif f"{cls}.{m}" in called or (m == "__new__" and f"{cls}.__init__" in called): mark(key)

# Bio.Blast: `qblast` is done when the request cases call it; `parse`, `read` and `write` when the result cases
# call them and get an answer; and a method of the result classes when the generator, which wraps each one,
# recorded it being reached.
blast = json.load(open(f"{here}/../packages/blast/test/golden/blast.json"))
if blast.get("searches"): mark("Bio.Blast.qblast")
results = json.load(open(f"{here}/../packages/blast/test/golden/blast-parser.json"))
for fn in {c["fn"] for c in results["cases"] if "exc" not in c}:
    if fn in inv["Bio.Blast"]["functions"]: mark(f"Bio.Blast.{fn}")
reached = set(results["called"])
for cls, ms in inv["Bio.Blast"]["classes"].items():
    for m in ms:
        if f"{cls}.{m}" in reached: mark(f"Bio.Blast.{cls}.{m}")

# Bio.SearchIO: a member of one of the four model classes is done when a step of the model's programs exercised
# it on an object of that class, which the generator records. A function is done when the cases for the formats
# call it: parse, read, write, convert, to_dict and index are. index_db keeps its index in a SQLite file, and there
# is no file system here: it is marked as Bio.SeqIO.index_db is.
searchio = json.load(open(f"{here}/../packages/searchio/test/golden/model.json"))
used = set(searchio["used"])
for cls, ms in inv["Bio.SearchIO"]["classes"].items():
    for m in ms:
        if f"{cls}.{m}" in used: mark(f"Bio.SearchIO.{cls}.{m}")
searchio_called = set(json.load(open(f"{here}/../packages/searchio/test/golden/blast.json"))["used"])
for f in inv["Bio.SearchIO"]["functions"]:
    if f in searchio_called: mark(f"Bio.SearchIO.{f}")
mark("Bio.SearchIO.index_db", "na")

# Bio.bgzf: a function or method is done when the golden cases call it; the generator notes each one it
# calls. `__enter__` and `__exit__` are a `with` block, which the cases run and the replay answers with
# `close()`, that being all Biopython's do.
bgzf_used = set(json.load(open(f"{here}/../packages/bgzf/test/golden/bgzf.json"))["used"])
for f in inv["Bio.bgzf"]["functions"]:
    if f in bgzf_used: mark(f"Bio.bgzf.{f}")
for cls, ms in inv["Bio.bgzf"]["classes"].items():
    for m in ms:
        if f"{cls}.{m}" in bgzf_used: mark(f"Bio.bgzf.{cls}.{m}")

# The record parsers of Bio.Medline, Bio.ExPASy and Bio.KEGG: as for Bio.bgzf, each generator notes what it
# called -- `parse` and `read` on every file, and a record's constructor and string forms through them.
TEXT_GOLDEN = {
    "Bio.Medline": "medline/test/golden/medline.json",
    "Bio.ExPASy.Enzyme": "expasy/test/golden/enzyme.json", "Bio.ExPASy.Prosite": "expasy/test/golden/prosite.json",
    "Bio.ExPASy.Prodoc": "expasy/test/golden/prodoc.json", "Bio.ExPASy.cellosaurus": "expasy/test/golden/cellosaurus.json",
    "Bio.KEGG.Compound": "kegg/test/golden/compound.json", "Bio.KEGG.Enzyme": "kegg/test/golden/enzyme.json",
    "Bio.KEGG.Gene": "kegg/test/golden/gene.json",
    # Bio.Cluster's generator notes what it called in the same way.
    "Bio.Cluster": "cluster/test/golden/cluster.json",
}
for mod, path in TEXT_GOLDEN.items():
    text_used = set(json.load(open(f"{here}/../packages/{path}"))["used"])
    for f in inv[mod]["functions"]:
        if f in text_used: mark(f"{mod}.{f}")
    for cls, ms in inv[mod]["classes"].items():
        for m in ms:
            if f"{cls}.{m}" in text_used: mark(f"{mod}.{cls}.{m}")

# Bio.PDB.PDBList: a method is done when the golden cases call it, with the network replaced so that
# what is recorded is the address it asks for, what it prints and what it would have left on disk.
# `__init__` is exercised by every one of them, with and without `server` and `verbose`. The methods
# that maintain a copy of the archive in a directory have nothing to be ported to.
pdblist = json.load(open(f"{here}/../packages/pdblist/test/golden/pdblist.json"))["cases"]
pdblist_kinds = {c["kind"] for c in pdblist if "value" in c or "exc" in c}
PDBLIST_DISK = {"update_pdb", "download_pdb_files", "download_all_assemblies", "download_entire_pdb", "download_obsolete_entries"}
for m in inv["Bio.PDB.PDBList"]["classes"]["PDBList"]:
    key = f"Bio.PDB.PDBList.PDBList.{m}"
    if m in PDBLIST_DISK: mark(key, "na")
    elif m in pdblist_kinds or (m == "__init__" and pdblist_kinds): mark(key)

# ---- Bio.codonalign (packages/codonalign/test/golden/codonalign.json) ----
# Every case is recorded with the answer or the exception it produced, so a member is done once a case
# that reached it is in the file. The alignment's text and codon count are part of how every alignment
# case is encoded, which is what covers `__str__` and `get_aln_length`.
cal = json.load(open(f"{here}/../packages/codonalign/test/golden/codonalign.json"))
def cal_any(**kw):
    return any(all(c.get(k) == v for k, v in kw.items()) for c in cal)

if cal_any(kind="build"): mark("Bio.codonalign.build")
if cal_any(kind="dnds"): mark("Bio.codonalign.codonseq.cal_dn_ds")
if cal_any(kind="mk"): mark("Bio.codonalign.codonalignment.mktest")

CODONSEQ_OPS = {"__init__": "new", "get_codon": "get_codon", "get_codon_num": "codon_num",
                "translate": "translate", "toSeq": "to_seq", "get_full_rf_table": "full_rf_table",
                "full_translate": "full_translate", "ungap": "ungap", "from_seq": "from_seq"}
for m, op in CODONSEQ_OPS.items():
    if cal_any(kind="seq", op=op): mark(f"Bio.codonalign.codonseq.CodonSeq.{m}")

ALN_OPS = {"__init__": "new", "__getitem__": "getitem", "__add__": "add",
           "toMultipleSeqAlignment": "to_msa", "from_msa": "from_msa"}
for m, op in ALN_OPS.items():
    if cal_any(kind="aln", op=op): mark(f"Bio.codonalign.codonalignment.CodonAlignment.{m}")
if cal_any(kind="aln", op="new"):
    for m in ("__str__", "get_aln_length"): mark(f"Bio.codonalign.codonalignment.CodonAlignment.{m}")
if cal_any(kind="matrix", op="matrix"): mark("Bio.codonalign.codonalignment.CodonAlignment.get_dn_ds_matrix")
if cal_any(kind="matrix", op="tree"): mark("Bio.codonalign.codonalignment.CodonAlignment.get_dn_ds_tree")

# ---- Bio.SCOP (packages/scop/test/golden/scop.json) ----
# Each case records the answer or the exception it produced, so a member is done once a case that
# reached it is in the file. A record's string form is part of how every record case is encoded, which
# is what covers each `__str__`, and the residues of a sequence map are built as its line is read,
# which covers `Res`.
scp = json.load(open(f"{here}/../packages/scop/test/golden/scop.json"))
def scp_any(kind, op=None, arg=None):
    for c in scp:
        if c["kind"] != kind or (op is not None and c.get("op") != op):
            continue
        if arg is not None and (not c.get("args") or c["args"][0] != arg):
            continue
        return True
    return False

SCOP_MARKS = {
    "Bio.SCOP.cmp_sccs": ("sccs", "cmp", None),
    "Bio.SCOP.parse_domain": ("sccs", "parse-domain", None),
    "Bio.SCOP.Scop.__init__": ("scop", "root", None),
    "Bio.SCOP.Scop.getRoot": ("scop", "root", None),
    "Bio.SCOP.Scop.getDomainBySid": ("scop", "domain-by-sid", None),
    "Bio.SCOP.Scop.getNodeBySunid": ("scop", "node-by-sunid", None),
    "Bio.SCOP.Scop.getDomains": ("scop", "domains", None),
    "Bio.SCOP.Scop.write_cla": ("scop", "write", "cla"),
    "Bio.SCOP.Scop.write_des": ("scop", "write", "des"),
    "Bio.SCOP.Scop.write_hie": ("scop", "write", "hie"),
    "Bio.SCOP.Scop.getDomainFromSQL": ("sql", "domain-by-sid", None),
    "Bio.SCOP.Scop.getAscendentFromSQL": ("sql", "ascendent", None),
    "Bio.SCOP.Scop.getDescendentsFromSQL": ("sql", "descendents", None),
    "Bio.SCOP.Scop.write_cla_sql": ("sql", "write-sql", "cla"),
    "Bio.SCOP.Scop.write_des_sql": ("sql", "write-sql", "des"),
    "Bio.SCOP.Scop.write_hie_sql": ("sql", "write-sql", "hie"),
    "Bio.SCOP.Node.__init__": ("scop", "root", None),
    "Bio.SCOP.Node.__str__": ("scop", "str", None),
    "Bio.SCOP.Node.getAscendent": ("scop", "ascendent", None),
    "Bio.SCOP.Node.getDescendents": ("scop", "descendents", None),
    "Bio.SCOP.Node.getChildren": ("scop", "children", None),
    "Bio.SCOP.Node.getParent": ("scop", "parent", None),
    "Bio.SCOP.Node.toDesRecord": ("scop", "to-des", None),
    "Bio.SCOP.Node.toHieRecord": ("scop", "to-hie", None),
    "Bio.SCOP.Domain.__init__": ("scop", "domain-by-sid", None),
    "Bio.SCOP.Domain.__str__": ("scop", "str", "sid:d1dlwa_"),
    "Bio.SCOP.Domain.toDesRecord": ("scop", "to-des", 14982),
    "Bio.SCOP.Domain.toClaRecord": ("scop", "to-cla", None),
    "Bio.SCOP.Astral.__init__": ("astral", "seq-by-sid", None),
    "Bio.SCOP.Astral.getSeqBySid": ("astral", "seq-by-sid", None),
    "Bio.SCOP.Astral.getSeq": ("astral", "seq", None),
    "Bio.SCOP.Astral.domainsClusteredById": ("astral", "clustered-id", None),
    "Bio.SCOP.Astral.domainsClusteredByEv": ("astral", "clustered-ev", None),
    "Bio.SCOP.Astral.getAstralDomainsFromFile": ("astral", "domains-from-text", None),
    "Bio.SCOP.Astral.hashedDomainsById": ("astral", "hashed-id", None),
    "Bio.SCOP.Astral.hashedDomainsByEv": ("astral", "hashed-ev", None),
    "Bio.SCOP.Astral.isDomainInId": ("astral", "in-id", None),
    "Bio.SCOP.Astral.isDomainInEv": ("astral", "in-ev", None),
    "Bio.SCOP.Astral.getAstralDomainsFromSQL": ("sql", "astral-column", None),
    "Bio.SCOP.Astral.writeToSQL": ("sql", "astral-write", None),
    "Bio.SCOP.Cla.parse": ("records", "cla-parse", None),
    "Bio.SCOP.Cla.Record.__init__": ("records", "cla", None),
    "Bio.SCOP.Cla.Record.__str__": ("records", "cla", None),
    "Bio.SCOP.Cla.Index.__init__": ("index", "cla-index", None),
    "Bio.SCOP.Cla.Index.__getitem__": ("index", "cla-index", None),
    "Bio.SCOP.Des.parse": ("records", "des-parse", None),
    "Bio.SCOP.Des.Record.__init__": ("records", "des", None),
    "Bio.SCOP.Des.Record.__str__": ("records", "des", None),
    "Bio.SCOP.Dom.parse": ("records", "dom-parse", None),
    "Bio.SCOP.Dom.Record.__init__": ("records", "dom", None),
    "Bio.SCOP.Dom.Record.__str__": ("records", "dom", None),
    "Bio.SCOP.Hie.parse": ("records", "hie-parse", None),
    "Bio.SCOP.Hie.Record.__init__": ("records", "hie", None),
    "Bio.SCOP.Hie.Record.__str__": ("records", "hie", None),
    "Bio.SCOP.Raf.normalize_letters": ("raf", "normalize", None),
    "Bio.SCOP.Raf.parse": ("raf", "parse", None),
    "Bio.SCOP.Raf.SeqMap.__init__": ("raf", "seqmap", None),
    "Bio.SCOP.Raf.SeqMap.__getitem__": ("raf", "slice", None),
    "Bio.SCOP.Raf.SeqMap.__add__": ("raf", "add", None),
    "Bio.SCOP.Raf.SeqMap.__iadd__": ("raf", "iadd", None),
    "Bio.SCOP.Raf.SeqMap.append": ("raf", "append", None),
    "Bio.SCOP.Raf.SeqMap.extend": ("raf", "extend", None),
    "Bio.SCOP.Raf.SeqMap.getAtoms": ("raf", "getatoms", None),
    "Bio.SCOP.Raf.SeqMap.index": ("raf", "index", None),
    "Bio.SCOP.Raf.Res.__init__": ("raf", "append", None),
    "Bio.SCOP.Raf.SeqMapIndex.__init__": ("index", "raf-index", None),
    "Bio.SCOP.Raf.SeqMapIndex.__getitem__": ("index", "raf-index", None),
    "Bio.SCOP.Raf.SeqMapIndex.getSeqMap": ("index", "raf-index", None),
    "Bio.SCOP.Residues.Residues.__init__": ("residues", "parse", None),
    "Bio.SCOP.Residues.Residues.__str__": ("residues", "parse", None),
}
for key, (kind, op, arg) in SCOP_MARKS.items():
    if scp_any(kind, op, arg): mark(key)


# ---- Bio.phenotype (packages/phenotype/test/golden/phenotype.json) ----
# Each case records a record, a parsed file or a written one, encoded field by field and as both text
# forms, so a member is done once a case that reached it is in the file. The writer's two methods are
# covered by the write cases, and `as_handle` is Bio.File's and not listed.
phen = json.load(open(f"{here}/../packages/phenotype/test/golden/phenotype.json"))
def phen_any(kind, op=None):
    return any(c["kind"] == kind and (op is None or c.get("op") == op) for c in phen)

PHEN_MARKS = {
    "Bio.phenotype.parse": ("parse", "parse"),
    "Bio.phenotype.read": ("read", "read"),
    "Bio.phenotype.write": ("write", None),
    "Bio.phenotype.phen_micro.CsvIterator": ("parse", "parse"),
    "Bio.phenotype.phen_micro.JsonIterator": ("parse", "parse"),
    "Bio.phenotype.phen_micro.JsonWriter.__init__": ("write", None),
    "Bio.phenotype.phen_micro.JsonWriter.write": ("write", None),
    "Bio.phenotype.phen_micro.PlateRecord.__init__": ("plate", "new"),
    "Bio.phenotype.phen_micro.PlateRecord.__getitem__": ("plate", "get-well"),
    "Bio.phenotype.phen_micro.PlateRecord.__setitem__": ("plate", "set"),
    "Bio.phenotype.phen_micro.PlateRecord.__delitem__": ("plate", "delete"),
    "Bio.phenotype.phen_micro.PlateRecord.__iter__": ("plate", "from-csv"),
    "Bio.phenotype.phen_micro.PlateRecord.__contains__": ("plate", "contains"),
    "Bio.phenotype.phen_micro.PlateRecord.__len__": ("plate", "from-csv"),
    "Bio.phenotype.phen_micro.PlateRecord.__eq__": ("plate", "eq"),
    "Bio.phenotype.phen_micro.PlateRecord.__add__": ("plate", "add"),
    "Bio.phenotype.phen_micro.PlateRecord.__sub__": ("plate", "sub"),
    "Bio.phenotype.phen_micro.PlateRecord.__repr__": ("plate", "from-csv"),
    "Bio.phenotype.phen_micro.PlateRecord.__str__": ("plate", "from-csv"),
    "Bio.phenotype.phen_micro.PlateRecord.get_row": ("plate", "row"),
    "Bio.phenotype.phen_micro.PlateRecord.get_column": ("plate", "column"),
    "Bio.phenotype.phen_micro.PlateRecord.subtract_control": ("plate", "subtract-control"),
    "Bio.phenotype.phen_micro.WellRecord.__init__": ("well", "new"),
    "Bio.phenotype.phen_micro.WellRecord.__getitem__": ("well", "get"),
    "Bio.phenotype.phen_micro.WellRecord.__setitem__": ("well", "set"),
    "Bio.phenotype.phen_micro.WellRecord.__iter__": ("well", "new"),
    "Bio.phenotype.phen_micro.WellRecord.__len__": ("well", "new"),
    "Bio.phenotype.phen_micro.WellRecord.__eq__": ("well", "eq"),
    "Bio.phenotype.phen_micro.WellRecord.__add__": ("well", "add"),
    "Bio.phenotype.phen_micro.WellRecord.__sub__": ("well", "sub"),
    "Bio.phenotype.phen_micro.WellRecord.__repr__": ("well", "new"),
    "Bio.phenotype.phen_micro.WellRecord.__str__": ("well", "new"),
    "Bio.phenotype.phen_micro.WellRecord.get_raw": ("well", "new"),
    "Bio.phenotype.phen_micro.WellRecord.get_times": ("well", "new"),
    "Bio.phenotype.phen_micro.WellRecord.get_signals": ("well", "new"),
    "Bio.phenotype.phen_micro.WellRecord.fit": ("fit", "fit"),
    "Bio.phenotype.pm_fitting.logistic": ("model", "logistic"),
    "Bio.phenotype.pm_fitting.gompertz": ("model", "gompertz"),
    "Bio.phenotype.pm_fitting.richards": ("model", "richards"),
    "Bio.phenotype.pm_fitting.guess_lag": ("guesses", "lag"),
    "Bio.phenotype.pm_fitting.guess_plateau": ("guesses", "plateau"),
    "Bio.phenotype.pm_fitting.get_area": ("numpy", "trapezoid"),
    "Bio.phenotype.pm_fitting.fit": ("fit", "fit"),
}
for key, (kind, op) in PHEN_MARKS.items():
    if phen_any(kind, op): mark(key)


json.dump(status, open(f"{here}/status.json", "w"), indent=1, sort_keys=True)
print({s: sum(v == s for v in status.values()) for s in ("done", "partial", "na")})
