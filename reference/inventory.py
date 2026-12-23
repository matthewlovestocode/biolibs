"""Dump the public API of the Biopython modules we are porting."""
import inspect, json
import Bio
from Bio import Seq, SeqRecord, SeqIO, SeqFeature, Align
from Bio import Entrez
from Bio.Data import CodonTable, IUPACData
from Bio.SeqUtils import (gc_fraction, GC123, GC_skew, seq3, seq1, molecular_weight,
                          six_frame_translations, CodonAdaptationIndex)
import Bio.SeqUtils as SU
from Bio.SeqUtils import CheckSum, lcc, IsoelectricPoint, ProtParam, MeltingTemp
from Bio.SeqIO import _FormatToIterator, _FormatToWriter
from Bio.Align import substitution_matrices as SMMod
from Bio.PDB import Atom as PAtom, Residue as PResidue, Chain as PChain, Model as PModel, Structure as PStructure, Entity as PEntity, StructureBuilder as PBuilder, PDBParser as PParser
import importlib
PM2D = importlib.import_module('Bio.PDB.MMCIF2Dict')
PMP = importlib.import_module('Bio.PDB.MMCIFParser')
PIO = importlib.import_module('Bio.PDB.PDBIO')  # the module, not the shadowing class
PMIO = importlib.import_module('Bio.PDB.mmcifio')
PSASA = importlib.import_module('Bio.PDB.SASA')
PNS = importlib.import_module('Bio.PDB.NeighborSearch')
PKD = importlib.import_module('Bio.PDB.kdtrees')
PSel = importlib.import_module('Bio.PDB.Selection')
PSup = importlib.import_module('Bio.PDB.Superimposer')
PAPM = importlib.import_module('Bio.PDB.AbstractPropertyMap')
PHSE = importlib.import_module('Bio.PDB.HSExposure')
PSA = importlib.import_module('Bio.PDB.StructureAlignment')
PDice = importlib.import_module('Bio.PDB.Dice')
PQCP = importlib.import_module('Bio.PDB.qcprot')
SCOPMod = importlib.import_module('Bio.SCOP')
SCOPSub = {n: importlib.import_module('Bio.SCOP.' + n) for n in ('Cla', 'Des', 'Dom', 'Hie', 'Raf', 'Residues')}
PhenMod = importlib.import_module('Bio.phenotype')
PhenMicro = importlib.import_module('Bio.phenotype.phen_micro')
PhenFit = importlib.import_module('Bio.phenotype.pm_fitting')
CAlign = importlib.import_module('Bio.codonalign')
CASeq = importlib.import_module('Bio.codonalign.codonseq')
CAAln = importlib.import_module('Bio.codonalign.codonalignment')
SVDMod = importlib.import_module('Bio.SVDSuperimposer')
AIMod = importlib.import_module('Bio.Align.AlignInfo')
PBT = importlib.import_module('Bio.Phylo.BaseTree')
PNW = importlib.import_module('Bio.Phylo.Newick')
PNIO = importlib.import_module('Bio.Phylo.NewickIO')
PIO2 = importlib.import_module('Bio.Phylo._io')
PNEX = importlib.import_module('Bio.Phylo.NexusIO')
PCON = importlib.import_module('Bio.Phylo.Consensus')
PTC = importlib.import_module('Bio.Phylo.TreeConstruction')
PAN = importlib.import_module('Bio.Align.analysis')
PX = importlib.import_module('Bio.Phylo.PhyloXML')
PXIO = importlib.import_module('Bio.Phylo.PhyloXMLIO')
BM = importlib.import_module('Bio.motifs')
BMM = importlib.import_module('Bio.motifs.matrix')
BMT = importlib.import_module('Bio.motifs.thresholds')
BMJ = importlib.import_module('Bio.motifs.jaspar')
BMF = importlib.import_module('Bio.motifs.transfac')
BMC = importlib.import_module('Bio.motifs.clusterbuster')
BMX = {n: importlib.import_module('Bio.motifs.' + n) for n in ('alignace', 'meme', 'minimal', 'mast', 'xms', 'pfm')}
RR = importlib.import_module('Bio.Restriction.Restriction')
RPF = importlib.import_module('Bio.Restriction.PrintFormat')
PPoly = importlib.import_module('Bio.PDB.Polypeptide')
PVec = importlib.import_module('Bio.PDB.vectors')
PHeader = importlib.import_module('Bio.PDB.parse_pdb_header')  # `import ... as` would give the shadowing function
PICo = importlib.import_module('Bio.PDB.internal_coords')
PList = importlib.import_module('Bio.PDB.PDBList')  # the module, not the shadowing class
EParser = importlib.import_module('Bio.Entrez.Parser')
BlastMod = importlib.import_module('Bio.Blast')
SearchIOMod = importlib.import_module('Bio.SearchIO')
BgzfMod = importlib.import_module('Bio.bgzf')
ClusterMod = importlib.import_module('Bio.Cluster')
# The line-oriented record parsers: one module for each kind of file.
TEXT_PARSERS = {name: importlib.import_module(name) for name in (
    'Bio.Medline', 'Bio.ExPASy.Enzyme', 'Bio.ExPASy.Prosite', 'Bio.ExPASy.Prodoc', 'Bio.ExPASy.cellosaurus',
    'Bio.KEGG.Compound', 'Bio.KEGG.Enzyme', 'Bio.KEGG.Gene')}
from Bio.Nexus import Nexus as NexusMod, Trees as TreesMod, Nodes as NodesMod, StandardData as StandardDataMod

# Dunders that carry no Biopython meaning unless a class overrides them. `inspect.getmembers`
# reports them on every class, so without this they look like unported API; when no class in the
# MRO but `object` defines one, the "member" is Python's own default and the checklist marks it
# not-applicable instead of counting it as outstanding work.
BOILERPLATE = ("__eq__", "__ne__", "__lt__", "__le__", "__gt__", "__ge__", "__hash__", "__str__", "__repr__")

# Which class each member dict came from, keyed by the dict's identity. Recorded here, where the
# class object is in hand, because resolving a checklist key back to a class is unreliable: several
# Biopython modules are shadowed by a class of the same name (`Bio.PDB.PDBIO`, `Bio.Restriction.PrintFormat`).
# The dict is kept alive in the value so its id cannot be reused by a later object.
OWNERS = {}

def members(cls):
    out = {}
    OWNERS[id(out)] = (cls, out)
    for n, m in inspect.getmembers(cls):
        if n.startswith("_") and n not in ("__add__","__radd__","__mul__","__rmul__","__getitem__","__len__","__contains__","__eq__","__lt__","__le__","__gt__","__ge__","__hash__","__iter__","__mod__","__setitem__","__delitem__","__iadd__","__imul__","__str__","__bytes__","__repr__","__init__"):
            continue
        if callable(m) or isinstance(m, property):
            try: sig = str(inspect.signature(m)) if callable(m) else "property"
            except (TypeError, ValueError): sig = "?"
            out[n] = sig
    return out

def _sig(m):
    try: return str(inspect.signature(m))
    except (TypeError, ValueError): return "?"

def own(cls):
    """The methods a class defines itself, constructor and string forms included, and nothing it inherits."""
    keep = ("__init__", "__new__", "__repr__", "__str__", "__eq__", "__getitem__", "__contains__", "__iter__", "__next__", "__enter__", "__exit__")
    return {n: _sig(m) for n, m in vars(cls).items() if callable(m) and (n in keep or not n.startswith("_"))}

def funcs(mod, names=None):
    out = {}
    for n, m in inspect.getmembers(mod, inspect.isfunction):
        if n.startswith("_") or m.__module__ != mod.__name__: continue
        out[n] = str(inspect.signature(m))
    return out

inv = {
  "version": Bio.__version__,
  "Bio.Seq": {
    "classes": {c: members(getattr(Seq, c)) for c in ("SequenceDataAbstractBaseClass","_SeqAbstractBaseClass","Seq","MutableSeq","UndefinedSequenceError","_PartiallyDefinedSequenceData","_UndefinedSequenceData") if hasattr(Seq, c)},
    "functions": funcs(Seq),
  },
  "Bio.SeqRecord": {"classes": {"SeqRecord": members(SeqRecord.SeqRecord)}, "functions": funcs(SeqRecord)},
  "Bio.SeqFeature": {
    "classes": {c: members(getattr(SeqFeature, c)) for c in ("SeqFeature","Location","SimpleLocation","CompoundLocation","Position","ExactPosition","BeforePosition","AfterPosition","UncertainPosition","WithinPosition","BetweenPosition","OneOfPosition","UnknownPosition","Reference","ReferenceLocation") if hasattr(SeqFeature, c)},
    "functions": funcs(SeqFeature)},
  "Bio.SeqIO": {"functions": funcs(SeqIO), "parse_formats": sorted(_FormatToIterator), "write_formats": sorted(_FormatToWriter)},
  "Bio.Data.CodonTable": {"functions": funcs(CodonTable), "classes": {"CodonTable": members(CodonTable.CodonTable), "NCBICodonTable": members(CodonTable.NCBICodonTable)},
                          "table_ids": sorted(CodonTable.generic_by_id)},
  "Bio.Data.IUPACData": sorted(n for n in dir(IUPACData) if not n.startswith("_")),
  "Bio.Align": {"classes": {"MultipleSeqAlignment": members(Align.MultipleSeqAlignment)}},
  "Bio.Align.formats": {"functions": {n: str(inspect.signature(getattr(Align, n))) for n in ("parse", "read", "write")}, "formats": sorted(Align.formats) if hasattr(Align, "formats") else sorted(__import__("Bio.Align", fromlist=["x"]).__dict__.get("formats", []))},
  "Bio.Align.CodonAligner": {"classes": {"CodonAligner": {n: "property" for n in dir(Align.CodonAligner) if not n.startswith("_") or n in ("__init__", "__str__", "__repr__")}}},
  "Bio.Phylo.BaseTree": {"classes": {n: members(getattr(PBT, n)) for n in ("TreeElement", "TreeMixin", "Tree", "Clade", "BranchColor")}},
  "Bio.Phylo.Newick": {"classes": {n: members(getattr(PNW, n)) for n in ("Tree", "Clade")}},
  "Bio.Phylo.NewickIO": {"functions": funcs(PNIO), "classes": {n: members(getattr(PNIO, n)) for n in ("Parser", "Writer")}},
  "Bio.Phylo._io": {"functions": funcs(PIO2)},
  "Bio.Phylo.NexusIO": {"functions": funcs(PNEX)},
  "Bio.Phylo.Consensus": {"functions": funcs(PCON), "classes": {"_BitString": members(PCON._BitString)}},
  "Bio.Phylo.TreeConstruction": {"classes": {n: members(getattr(PTC, n)) for n in ("_Matrix", "DistanceMatrix", "DistanceCalculator", "TreeConstructor", "DistanceTreeConstructor", "Scorer", "TreeSearcher", "NNITreeSearcher", "ParsimonyScorer", "ParsimonyTreeConstructor")}},
  "Bio.Align.analysis": {"functions": funcs(PAN)},
  "Bio.Phylo.PhyloXML": {"classes": {n: members(getattr(PX, n)) for n in ("Phyloxml", "Other", "Phylogeny", "Clade", "BranchColor", "Accession", "Annotation", "BinaryCharacters", "CladeRelation", "Confidence", "Date", "Distribution", "DomainArchitecture", "Events", "Id", "MolSeq", "Point", "Polygon", "Property", "ProteinDomain", "Reference", "Sequence", "SequenceRelation", "Taxonomy", "Uri", "PhyloXMLWarning")}},
  "Bio.Phylo.PhyloXMLIO": {"functions": funcs(PXIO), "classes": {n: members(getattr(PXIO, n)) for n in ("Parser", "Writer", "PhyloXMLError")}},
  "Bio.Align.AlignInfo": {"classes": {"SummaryInfo": members(AIMod.SummaryInfo)}},
  "Bio.Align.AlignmentCounts": {"classes": {"AlignmentCounts": {n: "property" for n in dir(Align._alignmentcounts.AlignmentCounts) if not n.startswith("_")}}},
  "Bio.Align.Alignment": {"classes": {"Alignment": members(Align.Alignment)}},
  "Bio.Align.PairwiseAligner": {"classes": {"PairwiseAligner": members(Align.PairwiseAligner), "PairwiseAlignments": members(Align.PairwiseAlignments)}},
  # Array subclasses numpy.ndarray: list only what Biopython itself defines, not the inherited ndarray API
  "Bio.Align.substitution_matrices": {"functions": funcs(SMMod), "classes": {"Array": {n: _sig(getattr(SMMod.Array, n)) for n in vars(SMMod.Array) if not n.startswith("_") or n in ("__new__", "__getitem__", "__setitem__", "__contains__", "__str__", "__format__", "__array_ufunc__", "__array_finalize__", "__array_prepare__", "__array_wrap__", "__reduce__", "__setstate__", "__repr__")}}},
  "Bio.SeqUtils": {"functions": funcs(SU), "classes": {"CodonAdaptationIndex": members(SU.CodonAdaptationIndex)}},
  "Bio.SeqUtils.CheckSum": {"functions": funcs(CheckSum)},
  "Bio.SeqUtils.lcc": {"functions": funcs(lcc)},
  "Bio.SeqUtils.IsoelectricPoint": {"classes": {"IsoelectricPoint": members(IsoelectricPoint.IsoelectricPoint)}},
  "Bio.SeqUtils.ProtParam": {"classes": {"ProteinAnalysis": members(ProtParam.ProteinAnalysis)}},
  "Bio.SeqUtils.MeltingTemp": {"functions": funcs(MeltingTemp)},
  # The eight requests, and `read` and `parse`, which hand a reply to Bio.Entrez.Parser.
  "Bio.Entrez": {"functions": funcs(Entrez)},
  # The parser behind `read` and `parse`. Its element classes inherit from `str`, `int`, `list` and `dict`, so
  # only what each class defines itself is listed: the rest is Python's, not Biopython's.
  "Bio.Entrez.Parser": {"classes": {n: own(getattr(EParser, n)) for n in (
      "NoneElement", "IntegerElement", "StringElement", "ListElement", "DictionaryElement", "OrderedListElement",
      "ErrorElement", "NotXMLError", "CorruptedXMLError", "ValidationError", "DataHandler")}},
  # NCBI's BLAST: the search over HTTP, and its results read and written. As with Bio.Entrez.Parser, the result
  # classes inherit from other classes (Alignment, Alignments, list, UserList), so only what each defines is listed.
  "Bio.Blast": {"functions": funcs(BlastMod), "classes": {n: own(getattr(BlastMod, n)) for n in ("HSP", "Hit", "Record", "Records", "NotXMLError", "CorruptedXMLError")}},
  # Search results from any tool in one model. The four classes are listed in full; the functions that read and
  # write the individual formats are listed because Biopython defines them, and are ticked as formats are ported.
  "Bio.SearchIO": {"functions": funcs(SearchIOMod), "classes": {n: members(getattr(SearchIOMod, n)) for n in ("QueryResult", "Hit", "HSP", "HSPFragment")}},
  # Blocked gzip. The two classes are file objects, so only what each defines is listed.
  "Bio.bgzf": {"functions": funcs(BgzfMod), "classes": {n: own(getattr(BgzfMod, n)) for n in ("BgzfReader", "BgzfWriter")}},
  # Cluster analysis. Tree and Node are thin subclasses of the C extension's types, so Tree is listed in full
  # (its `scale`, indexing and length are the extension's) and Record by what it defines.
  "Bio.Cluster": {"functions": funcs(ClusterMod), "classes": {"Node": members(ClusterMod.Node), "Tree": members(ClusterMod.Tree), "Record": own(ClusterMod.Record)}},
  # Record parsers for Medline, four ExPASy databases and three kinds of KEGG entry. Each is `parse`, sometimes
  # `read`, and a record class; several of those are dictionaries, so only what a class defines itself is listed,
  # which for Bio.Medline's is nothing.
  **{name: {"functions": funcs(mod), "classes": {n: own(c) for n, c in vars(mod).items()
                                                  if inspect.isclass(c) and c.__module__ == name and own(c)}}
     for name, mod in TEXT_PARSERS.items()},
  # Downloads from the Protein Data Bank. The methods that keep a copy of the archive on disk are listed
  # because Biopython defines them, and are marked not applicable: there is no disk to keep it on.
  "Bio.PDB.PDBList": {"classes": {"PDBList": members(PList.PDBList)}},
  "Bio.Nexus.Nexus": {"functions": funcs(NexusMod), "classes": {"Nexus": members(NexusMod.Nexus)}},
  "Bio.Nexus.Trees": {"functions": funcs(TreesMod), "classes": {"Tree": members(TreesMod.Tree)}},
  "Bio.Nexus.Nodes": {"classes": {"Chain": members(NodesMod.Chain), "Node": members(NodesMod.Node)}},
  "Bio.Nexus.StandardData": {"classes": {"StandardData": members(StandardDataMod.StandardData)}},
  "Bio.PDB.Entity": {"classes": {"Entity": members(PEntity.Entity), "DisorderedEntityWrapper": members(PEntity.DisorderedEntityWrapper)}},
  "Bio.PDB.Atom": {"classes": {"Atom": members(PAtom.Atom), "DisorderedAtom": members(PAtom.DisorderedAtom)}},
  "Bio.PDB.Residue": {"classes": {"Residue": members(PResidue.Residue), "DisorderedResidue": members(PResidue.DisorderedResidue)}},
  "Bio.PDB.Chain": {"classes": {"Chain": members(PChain.Chain)}},
  "Bio.PDB.Model": {"classes": {"Model": members(PModel.Model)}},
  "Bio.PDB.Structure": {"classes": {"Structure": members(PStructure.Structure)}},
  "Bio.PDB.StructureBuilder": {"classes": {"StructureBuilder": members(PBuilder.StructureBuilder)}},
  "Bio.PDB.PDBParser": {"classes": {"PDBParser": members(PParser)}},
  "Bio.PDB.MMCIF2Dict": {"classes": {"MMCIF2Dict": {n: _sig(getattr(PM2D.MMCIF2Dict, n)) for n in vars(PM2D.MMCIF2Dict) if n == "__init__" or not n.startswith("__")}}},
  "Bio.PDB.MMCIFParser": {"classes": {c: {n: _sig(getattr(PMP, c).__dict__[n]) for n in vars(getattr(PMP, c)) if (n == "__init__" or not n.startswith("_")) and callable(getattr(PMP, c).__dict__[n])} for c in ("MMCIFParser", "FastMMCIFParser")}},
  "Bio.PDB.PDBIO": {"classes": {c: members(getattr(PIO, c)) for c in ("Select", "StructureIO", "PDBIO")}},
  "Bio.PDB.mmcifio": {"classes": {"MMCIFIO": members(PMIO.MMCIFIO)}},
  "Bio.PDB.Polypeptide": {"functions": funcs(PPoly), "classes": {c: members(getattr(PPoly, c)) for c in ("Polypeptide", "CaPPBuilder", "PPBuilder")}},
  "Bio.PDB.Superimposer": {"classes": {"Superimposer": members(PSup.Superimposer)}},
  "Bio.SVDSuperimposer": {"classes": {"SVDSuperimposer": members(SVDMod.SVDSuperimposer)}},
  "Bio.PDB.NeighborSearch": {"classes": {"NeighborSearch": members(PNS.NeighborSearch)}},
  "Bio.PDB.kdtrees": {"classes": {c: members(getattr(PKD, c)) for c in ("KDTree", "Point", "Neighbor")}},
  "Bio.PDB.Selection": {"functions": funcs(PSel)},
  "Bio.PDB.SASA": {"classes": {"ShrakeRupley": members(PSASA.ShrakeRupley)}},
  # The three shapes a property map answers in, and the three measures of how buried a residue is.
  # `own` keeps the dunders a port has to match but not `__len__`, which a property map does define.
  "Bio.PDB.AbstractPropertyMap": {"classes": {c: {**own(getattr(PAPM, c)),
                                                 **({"__len__": _sig(getattr(PAPM, c).__len__)} if "__len__" in vars(getattr(PAPM, c)) else {})}
                                              for c in ("AbstractPropertyMap", "AbstractResiduePropertyMap", "AbstractAtomPropertyMap")}},
  "Bio.PDB.HSExposure": {"classes": {c: own(getattr(PHSE, c)) for c in ("HSExposureCA", "HSExposureCB", "ExposureCN")}},
  # Comparing two structures: the residue mapping, the superposition it rests on, and cutting one up.
  "Bio.PDB.StructureAlignment": {"classes": {"StructureAlignment": own(PSA.StructureAlignment)}},
  "Bio.PDB.qcprot": {"functions": funcs(PQCP), "classes": {"QCPSuperimposer": own(PQCP.QCPSuperimposer)}},
  "Bio.PDB.Dice": {"functions": funcs(PDice), "classes": {"ChainSelector": own(PDice.ChainSelector)}},
  # Codon alignments. `own` reads `vars(cls)`, where a classmethod is not callable and `__add__` is not
  # one of the dunders it keeps, so the two constructors and the addition are asked for by name.
  "Bio.codonalign": {"functions": funcs(CAlign)},
  "Bio.codonalign.codonseq": {"functions": funcs(CASeq),
                              "classes": {"CodonSeq": {**own(CASeq.CodonSeq),
                                                       "from_seq": _sig(CASeq.CodonSeq.from_seq)}}},
  "Bio.codonalign.codonalignment": {"functions": funcs(CAAln),
                                    "classes": {"CodonAlignment": {**own(CAAln.CodonAlignment),
                                                                   "__add__": _sig(CAAln.CodonAlignment.__add__),
                                                                   "from_msa": _sig(CAAln.CodonAlignment.from_msa)}}},
  # The SCOP hierarchy. `Domain` lists only what it defines, since everything it inherits is on `Node`;
  # the records and the two index classes are plain or subclass `dict`, so they are listed the same way.
  "Bio.SCOP": {"functions": funcs(SCOPMod),
               "classes": {"Scop": members(SCOPMod.Scop), "Node": members(SCOPMod.Node),
                           "Domain": own(SCOPMod.Domain), "Astral": members(SCOPMod.Astral)}},
  "Bio.SCOP.Cla": {"functions": funcs(SCOPSub["Cla"]),
                   "classes": {"Record": own(SCOPSub["Cla"].Record), "Index": own(SCOPSub["Cla"].Index)}},
  "Bio.SCOP.Des": {"functions": funcs(SCOPSub["Des"]), "classes": {"Record": own(SCOPSub["Des"].Record)}},
  "Bio.SCOP.Dom": {"functions": funcs(SCOPSub["Dom"]), "classes": {"Record": own(SCOPSub["Dom"].Record)}},
  "Bio.SCOP.Hie": {"functions": funcs(SCOPSub["Hie"]), "classes": {"Record": own(SCOPSub["Hie"].Record)}},
  "Bio.SCOP.Raf": {"functions": funcs(SCOPSub["Raf"]),
                   "classes": {"SeqMap": members(SCOPSub["Raf"].SeqMap), "Res": own(SCOPSub["Raf"].Res),
                               "SeqMapIndex": own(SCOPSub["Raf"].SeqMapIndex)}},
  "Bio.SCOP.Residues": {"classes": {"Residues": own(SCOPSub["Residues"].Residues)}},
  # Phenotype Microarray data. `as_handle` is Bio.File's, re-exported, so only this module's own three
  # functions are listed; the two records list what they define, which is every operator they support.
  "Bio.phenotype": {"functions": {n: v for n, v in funcs(PhenMod).items() if n != "as_handle"}},
  "Bio.phenotype.phen_micro": {"functions": funcs(PhenMicro),
                               "classes": {"PlateRecord": {**own(PhenMicro.PlateRecord),
                                                           **{n: _sig(getattr(PhenMicro.PlateRecord, n))
                                                              for n in ("__setitem__", "__delitem__",
                                                                        "__len__", "__add__", "__sub__")}},
                                           "WellRecord": {**own(PhenMicro.WellRecord),
                                                          **{n: _sig(getattr(PhenMicro.WellRecord, n))
                                                             for n in ("__setitem__", "__len__",
                                                                       "__add__", "__sub__")}},
                                           "JsonWriter": own(PhenMicro.JsonWriter)}},
  "Bio.phenotype.pm_fitting": {"functions": {n: v for n, v in funcs(PhenFit).items()
                                             if n not in ("curve_fit", "trapezoid")}},
  "Bio.Restriction": {"classes": {**{c: members(getattr(RR, c)) for c in ("FormattedSeq", "RestrictionType", "AbstractCut", "NoCut", "OneCut", "TwoCuts", "Meth_Dep", "Meth_Undep", "Palindromic",
                                  "NonPalindromic", "Unknown", "Blunt", "Ov5", "Ov3", "Defined", "Ambiguous", "NotDefined", "Commercially_available", "Not_available", "RestrictionBatch", "Analysis")},
                                  "PrintFormat": members(RPF.PrintFormat)}},
  "Bio.motifs": {"functions": funcs(BM), "classes": {"Motif": members(BM.Motif)}},
  "Bio.motifs.matrix": {"classes": {c: members(getattr(BMM, c)) for c in ("GenericPositionMatrix", "FrequencyPositionMatrix", "PositionWeightMatrix", "PositionSpecificScoringMatrix")}},
  "Bio.motifs.thresholds": {"classes": {"ScoreDistribution": members(BMT.ScoreDistribution)}},
  "Bio.motifs.jaspar": {"functions": funcs(BMJ), "classes": {"Motif": members(BMJ.Motif), "Record": members(BMJ.Record)}},
  "Bio.motifs.transfac": {"functions": funcs(BMF), "classes": {"Motif": members(BMF.Motif), "Record": members(BMF.Record)}},
  "Bio.motifs.clusterbuster": {"functions": funcs(BMC), "classes": {"Record": members(BMC.Record)}},
  **{f"Bio.motifs.{n}": {"functions": funcs(mod), "classes": {c: members(getattr(mod, c)) for c in ("Motif", "Record") if hasattr(mod, c) and getattr(mod, c).__module__ == mod.__name__}} for n, mod in BMX.items()},
  "Bio.PDB.vectors": {"functions": funcs(PVec), "classes": {"Vector": members(PVec.Vector)}},
  "Bio.PDB.parse_pdb_header": {"functions": funcs(PHeader)},
  # The two exception classes carry nothing but `BaseException`'s own members, which the checklist marks
  # not-applicable on its own, so listing them costs nothing and keeps the module's surface complete.
  "Bio.PDB.internal_coords": {"functions": funcs(PICo),
                              "classes": {n: members(getattr(PICo, n)) for n in
                                          ("AtomKey", "Edron", "Hedron", "Dihedron", "IC_Residue",
                                           "IC_Chain", "HedronMatchError", "MissingAtomError")}},
}

def object_defaults(label, cls_name, ms):
    """Checklist keys for the BOILERPLATE members of one class that no class but `object` defines.

    `label` and `cls_name` are the inventory's names for the module and class, which is how a
    checklist key is spelled; `ms` is the member dict `members` built, used to find the class behind
    it. A class built without `members` has nothing to introspect, so nothing is claimed for it.
    """
    owner = OWNERS.get(id(ms))
    if owner is None:
        return []
    cls = owner[0]
    return [f"{label}.{cls_name}.{n}" for n in ms
            if n in BOILERPLATE and not any(n in k.__dict__ for k in cls.__mro__ if k is not object)]

inherited = []
for label, d in inv.items():
    if not isinstance(d, dict):
        continue
    for cls_name, ms in d.get("classes", {}).items():
        if cls_name.startswith("_"):      # the checklist leaves private classes out
            continue
        inherited.extend(object_defaults(label, cls_name, ms))
inv["inherited"] = sorted(inherited)

print(json.dumps(inv, indent=1))
