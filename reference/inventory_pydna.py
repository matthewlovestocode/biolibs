"""Dump the public API of the pydna modules we are porting.

pydna is the second upstream library this repo ports, after Biopython. Its checklist is kept apart
(`reference/status-pydna.json` -> `docs/parity-pydna/`) so that Biopython's own progress stays a number
of its own.

`Dseq` subclasses pydna's `Seq`, which subclasses Biopython's, so only what each class defines itself is
listed: the inherited `Bio.Seq` API is already measured under `docs/parity/Bio.Seq.md`.
"""
import inspect, json
import pydna
from pydna import alphabet, assembly2, common_sub_strings, cre_lox, crispr, dseq, dseqrecord, gateway, opencloning_models, primer, recombinase, seq as pydna_seq, seqrecord, sequence_regex, utils

#: Dunder members a port has to provide even though their names are private.
DUNDERS = ("__init__", "__len__", "__getitem__", "__setitem__", "__iter__", "__next__", "__str__",
           "__repr__", "__eq__", "__ne__", "__lt__", "__gt__", "__hash__", "__add__", "__radd__",
           "__mul__", "__rmul__", "__contains__", "__bytes__", "__bool__", "__format__", "__new__")


def sig(value):
    """@returns The signature of a callable as text, or `"property"` for anything else."""
    target = value.fget if isinstance(value, property) else value
    if isinstance(value, (classmethod, staticmethod)):
        target = value.__func__
    try:
        return str(inspect.signature(target))
    except (TypeError, ValueError):
        return "property"


def members(cls):
    """@returns What this class defines itself, by name, leaving what it inherits to its base's checklist."""
    out = {}
    # A dataclass keeps its fields in the annotations rather than in the class body.
    for name in sorted(getattr(cls, "__annotations__", {})):
        if not name.startswith("_"):
            out[name] = "property"
    for name, value in sorted(vars(cls).items()):
        if name.startswith("_") and name not in DUNDERS:
            continue
        out[name] = sig(value)
    return out


def funcs(mod):
    """@returns The module's own public functions, by name."""
    out = {}
    for name, value in sorted(inspect.getmembers(mod, inspect.isfunction)):
        if name.startswith("_") or value.__module__ != mod.__name__:
            continue
        out[name] = str(inspect.signature(value))
    return out


inv = {
    "version": pydna.__version__,
    "pydna.alphabet": {
        "functions": funcs(alphabet),
        "classes": {"DseqParts": members(alphabet.DseqParts)},
        # The encoding itself: one letter per base pair, which everything else is built on.
        "codes": {group: sorted("".join(pair) for pair in pairs) for group, pairs in alphabet.codes.items()},
    },
    "pydna.dseq": {
        "functions": funcs(dseq),
        "classes": {"Dseq": members(dseq.Dseq), "CircularBytes": members(dseq.CircularBytes)},
    },
    # The matcher every homology-based assembly starts from. The module's own `Match` is a type alias
    # rather than a class, so there is nothing to list for it beyond the two functions.
    "pydna.common_sub_strings": {
        "functions": funcs(common_sub_strings),
    },
    # The sequence `Dseqrecord` and the assembly stack are built on. Only what these two classes define
    # themselves is listed; the Biopython `Seq` behaviour underneath is measured under docs/parity/.
    "pydna.seq": {
        "functions": funcs(pydna_seq),
        "classes": {"Seq": members(pydna_seq.Seq), "ProteinSeq": members(pydna_seq.ProteinSeq)},
    },
    # The record layer: a sequence with a name, features and annotations, which Dseqrecord builds on.
    "pydna.seqrecord": {
        "functions": funcs(seqrecord),
        "classes": {"SeqRecord": members(seqrecord.SeqRecord),
                    "ProteinSeqRecord": members(seqrecord.ProteinSeqRecord)},
    },
    # The double-stranded record: Dseq with a name and features. Only what the class defines itself.
    "pydna.dseqrecord": {
        "functions": funcs(dseqrecord),
        "classes": {"Dseqrecord": members(dseqrecord.Dseqrecord)},
    },
    # The primer: a record that knows which part of itself binds a template.
    "pydna.primer": {
        "functions": funcs(primer),
        "classes": {"Primer": members(primer.Primer)},
    },
    # The assembly engine: how fragments can be joined, and what comes out. The methods that need the
    # recombinases, Gateway, Cre-lox or CRISPR are listed and stay unticked until those are ported.
    "pydna.assembly2": {
        "functions": funcs(assembly2),
        "classes": {"Assembly": members(assembly2.Assembly),
                    "PCRAssembly": members(assembly2.PCRAssembly),
                    "SingleFragmentAssembly": members(assembly2.SingleFragmentAssembly)},
    },
    # A site as a pattern, which every site search starts from.
    "pydna.sequence_regex": {
        "functions": funcs(sequence_regex),
    },
    # A recombinase: two recognition sites that share a core, and what can be done with them. The site
    # tables of the modules below are listed as items of their own, since a port has to copy them exactly
    # and nothing else would notice a base out of place.
    "pydna.recombinase": {
        "functions": funcs(recombinase),
        "classes": {"Recombinase": members(recombinase.Recombinase),
                    "RecombinaseCollection": members(recombinase.RecombinaseCollection)},
    },
    # Cre and its lox sites.
    "pydna.cre_lox": {
        "functions": funcs(cre_lox),
        "tables": ["LOXP_SEQUENCE", "loxP_sequences", "loxP_consensus", "loxP_regex", "loxP_dict",
                   "ambiguous_base_dict"],
    },
    # Gateway: the att sites, in both readings of attP.
    "pydna.gateway": {
        "functions": funcs(gateway),
        "tables": ["recombinase_dict"],
    },
    # Cas9, modelled as a restriction enzyme so that anything which can cut can cut with it.
    "pydna.crispr": {
        "functions": funcs(crispr),
        "classes": {"cas9": members(crispr.cas9)},
    },
    # Writing a cloning plan down, and running it again. Only the classes a plan made of the assembly
    # steps needs are listed: the many source types that stand for a sequence fetched from a repository
    # — Addgene, Benchling, SnapGene, SEVA, iGEM, NCBI and the rest — and the recombination sources are
    # left out, as the steps behind them are not ported either.
    "pydna.opencloning_models": {
        "functions": funcs(opencloning_models),
        "classes": {
            "CloningStrategy": members(opencloning_models.CloningStrategy),
            "Source": members(opencloning_models.Source),
            "AssemblySource": members(opencloning_models.AssemblySource),
            "TextFileSequence": members(opencloning_models.TextFileSequence),
            "PrimerModel": members(opencloning_models.PrimerModel),
            "SourceInput": members(opencloning_models.SourceInput),
            "AssemblyFragment": members(opencloning_models.AssemblyFragment),
            "SequenceLocationStr": members(opencloning_models.SequenceLocationStr),
        },
    },
    # Only what the record layer and the assembly engine use from pydna.utils: the label cleaner the slice
    # naming needs, the location helpers the feature handling rests on, and the few the engine calls. The
    # rest of that module is listed as the methods that call it are ported.
    "pydna.utils": {
        "functions": {name: sig(getattr(utils, name)) for name in
                      ("create_location", "cuts_overlap", "cutsite_to_location", "deduplicate", "flatten",
                       "identifier_from_string", "limit_iterator", "location_boundaries", "location_overlap",
                       "locations_overlap", "shift_feature", "shift_location", "sum_is_sticky")},
    },
}

print(json.dumps(inv, indent=1))
