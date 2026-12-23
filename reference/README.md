# reference/: Biopython as the source of truth

Parity with Biopython is measured, not claimed. This directory runs the real Biopython and records what it does; the TypeScript tests replay the same calls and compare.

## One-time setup

```bash
python3 -m venv reference/.venv
reference/.venv/bin/pip install biopython scipy pydna seguid cai2
```

`scipy` is only needed by `Bio.Align.analysis`'s YN00 and ML methods, which import `scipy.linalg.expm` and
`scipy.optimize.minimize`; without it those generators cannot run.

`cai2` is needed by `pydna.utils.cai`, which `pydna.seq`'s `cai` and `express` both go through. It is an
optional dependency of pydna rather than a required one, so without it those two raise
`ModuleNotFoundError` and cannot be measured at all.

`pydna` and `seguid` are the second and third upstream libraries this repo ports, for `@biolibs/dseq` and
`@biolibs/seguid`. Each has its own inventory and status file — `inventory_<library>.py`,
`status-<library>.json`, `update_status_<library>.py` — and `gen_checklist_lib.py <library>` renders them
into `docs/parity-<library>/`, so that Biopython's progress count stays a number about Biopython.
Installing them does not change the pinned Biopython, which the golden files depend on; check with
`pip list` if in doubt.

## Files

| File | Purpose |
|---|---|
| `inventory.py` → `inventory.json` | Introspects Biopython and lists every public class, method, function and format. Also lists, under `inherited`, the members no class but `object` defines, which is what makes them `[-]` below. |
| `gen_checklist.py` → `../PARITY.md` | Renders the inventory as a checklist. Progress comes from `status.json`. |
| `update_status.py` | Marks an item done only if the golden cases exercise it. |
| `gen_data.py` | Generates `packages/seq/src/data/*.ts` (IUPAC constants, all NCBI genetic codes) directly from Biopython. Never edit those by hand. |
| `golden/codec.py` | JSON encoding shared by Python and TypeScript so both build identical objects. |
| `golden/isolate.py` | Runs each case in a forked child, so a segfault in Biopython's C code cannot take the run with it. A child that dies without answering is retried, a child whose code raised stops the generator with its traceback, and a case that cannot be run at all is printed. |
| `golden/gen_seq_cases.py` | Runs ~22,000 `Bio.Seq` calls (results, exceptions with messages, warnings, state after mutation). |
| `golden/gen_codon_cases.py` | Dumps every codon table registry, ambiguous lookups, and IUPAC constants. |
| `gen_entrez_dtds.py` | Generates `packages/entrez/src/data/{dtds,xsds}.ts`: every DTD and XML Schema `Bio.Entrez` ships, deflated and base64-encoded, byte for byte. |
| `golden/gen_expat_cases.py` | Records what real expat does — every handler call, in order, and the error with its line and column — for documents and DTDs of every shape, for the stand-in in `packages/entrez/src/expat` to be held to. |
| `gen_blast_data.py` | Generates `packages/blast/src/data/`: Python's HTML entity tables, which `Bio.Blast` uses on the BLAST reference, and the line each method of `Bio.Blast._writers` writes, read out of Biopython's source. It refuses to run if a writer method stops being a plain template. |
| `golden/gen_blastparser_cases.py` | Makes BLAST XML for all eight programs — each HSP a random alignment with the ranges, frames and counts BLAST would give it — and records what `Blast.parse`, `read` and `write` do with it, and with the same documents broken. |
| `golden/gen_searchio_model_cases.py` | Runs short programs against the `Bio.SearchIO` object model — make these objects, do these things to them — and records the answer after every step. Fifty-three are written by hand and four hundred are random. It also records which members of which class the steps exercise. |
| `golden/gen_searchio_blast_cases.py` | Makes BLAST tabular and XML files — random gapped alignments, for seven BLAST programs, with the coordinates worked out from them — spoils them a line at a time, and records what `Bio.SearchIO.parse`, `read`, `write`, `convert` and `to_dict` make of each: every attribute of every object, the text written, or the exception and what came before it. Also writes results that were read and then altered. It records which functions the cases call. |
| `golden/gen_searchio_blat_cases.py` | The same for BLAT's PSL and PSLX: alignments made as random runs of blocks on a random strand, for DNA, translated and protein searches, read, written back, and written as BLAST's formats. |
| `golden/gen_searchio_hmmer_cases.py` | The same for HMMER: one random search laid out as HMMER 3's table of hits, its table of domains, its report (for `hmmscan`, `hmmsearch` and `phmmer`) and HMMER 2's report (for `hmmpfam` and `hmmsearch`); read, spoiled and read again, and written as the tables. Reports Biopython never finishes reading are recorded as that. |
| `golden/gen_searchio_exonerate_cases.py` | The same for Exonerate: one alignment printed as Exonerate prints it — the picture under its header, the `vulgar:` line and the `cigar:` line — for DNA, intron-spanning, protein-over-DNA and coding models, and each of the three readers given the file whole and in parts. Takes a couple of minutes: a hundred of its files are ones Biopython never finishes reading, and each is given a second to prove it. |
| `golden/gen_searchio_fasta_cases.py`, `gen_searchio_hhsuite_cases.py`, `gen_searchio_interproscan_cases.py` | The same for the FASTA programs' `-m 10` output, HHsuite's report and InterProScan's XML: files made here, read, spoiled and read again, and written as the formats that have writers. |
| `golden/gen_searchio_infernal_cases.py` | The same for Infernal: one random search as its table of hits in each of its three layouts and as the report of `cmscan` and `cmsearch`, with and without alignments. |
| `golden/gen_bgzf_cases.py` | Has `Bio.bgzf` write BGZF files at every level, read them in order and at random, list their blocks, and read files cut short or with a byte changed. A case is a list of steps against one reader or writer, with what each returned or raised and what `tell()` said after it. |
| `golden/gen_medline_cases.py` | Gives `Bio.Medline` hand-written records, whole and edited a line or a character at a time, as a file and as a list of lines, and records every record `parse` gives before it finishes or fails, and what `read` gives. |
| `golden/gen_expasy_cases.py` | The same for the four flat-file parsers of `Bio.ExPASy` — ENZYME, PROSITE, Prodoc and Cellosaurus — with the `str()` and `repr()` of the two dictionary records. |
| `golden/gen_structprops_cases.py` | Records Bio.PDB's residue properties and structure comparison: the three property-map flavours and how each spells an identifier, half-sphere exposure and coordination number over helical chains with atoms dropped, the QCP superposition (the line it prints when Newton-Raphson runs out of iterations included), `ChainSelector`'s four answers with `extract`, and the residue mapping `StructureAlignment` builds. |
| `golden/gen_codonalign_cases.py` | Records `Bio.codonalign`: every `CodonSeq` method over sequences with frameshifts, gaps and odd lengths, `cal_dn_ds` by all four methods, the `CodonAlignment` class with its dN/dS matrices and trees, `build()` through each way of pairing a protein to its nucleotides (mismatches that warn and frameshifts that have to be found included), `mktest`, and the amino-acid patterns as sorted letters per position, since the patterns themselves come out of Python sets in no fixed order. |
| `golden/gen_scop_cases.py` | Records `Bio.SCOP` over a small SCOP 1.75 release written for the generator: every record of the four files as its fields and as the text `str()` writes, the tree built from them with each node's string form, parent and children, the three files written back whole, the RAF sequence maps with their slices and their atoms, ASTRAL's sequences, clusterings and subset tests, and the errors every malformed line and missing file raises. The MySQL backend is driven through a stub that logs each statement with its parameters in order, so the replaying test checks the SQL as well as the answers, and the directory is an object from path to text, so the names built from a release version are checked too. |
| `golden/gen_minpack_cases.py` | Records `scipy.optimize.curve_fit` fitting five polynomial and rational models to noisy points: every point the optimizer asked about in order, the parameters and residuals it stopped at, the factorization and column permutation behind them, the covariance, and the errors and warnings a run that cannot converge raises. The models are arithmetic both languages agree on to the last bit, so what the replaying test compares is MINPACK's own path. |
| `golden/gen_phenotype_cases.py` | Records `Bio.phenotype` over a Phenotype Microarray run written for the generator: the plate and well records with their fields and both text forms, every way of indexing a plate and every error it raises, the arithmetic between plates and wells, the control-well subtraction, the machine's CSV format and the opm library's JSON format including a dozen malformed variants, the writer's output text, and the sigmoid fits with the parameters they found. |
| `golden/gen_recombinase_cases.py` | Records pydna's site-specific recombination: the pattern each site becomes and what it matches, the lox and Gateway site tables entry by entry, every overlap a `Recombinase` finds, the sites it locates and the features it writes, the reverse recombinase, and where Cas9 cuts. |
| `golden/gen_recombination_cases.py` | The reactions those sites drive, from `pydna.assembly2`: Gateway, Cre-lox, homologous recombination, any recombinase and CRISPR — the products with the provenance each carries, the assemblies filtered out, the deprecation warnings, and what each refuses. |
| `golden/gen_kegg_cases.py` | The same for `Bio.KEGG`'s compound, enzyme and gene parsers, each record also as the text `str()` writes; and records built directly with values that need wrapping. A `str()` that has not returned in a quarter of a second is recorded as never finishing, which some do not. |
| `golden/gen_cluster_cases.py` | Calls every function of `Bio.Cluster` on made-up matrices, with and without masks and weights, by rows and by columns, with each distance measure and method; works every tree it gets; reads, clusters and saves data files; and records the exceptions for bad arguments. Sets the C library's random number generator to a known state before each call that uses it, by writing to the loaded extension's memory, and records the state afterwards |
| `golden/textcases.py` | Shared by those three: the edits that make a case's file from an example, real text files for the parsers to open, and the alarm that stops a call that will not end. |
| `golden/gen_inflate_cases.py` | Not a Biopython item: asks Python's `zlib.decompressobj(-15)` about every prefix of some DEFLATE streams, streams with a byte changed, and bytes that were never a stream, for `core`'s `inflateRawPartial`. |
| `golden/searchio_cases.py` | Not a generator: what the `Bio.SearchIO` format generators share — how a case is run against Biopython and what is recorded of it. It also has the `SearchIO.index` cases, which each generator records for its own formats: a file's keys, the bytes each stands for, and what is read from them. |
| `golden/gen_entrezparser_cases.py` | Runs `Entrez.read` and `Entrez.parse` with the network and the local DTD cache switched off, and records every element built, or the exception. It also wraps each method of `Bio.Entrez.Parser` to record which ones the cases reach, which is what ticks them in the checklist. |

## Regenerating

```bash
npm run golden        # regenerate data, golden JSON, and PARITY.md
npm test              # replay everything against the TypeScript implementation
```

Golden JSON files live in `packages/<pkg>/test/golden/` and are committed, so the TypeScript tests run without Python.

A regeneration must reproduce the committed files, and four of them did not. Each generator seeds its own
`random.Random`, so the cases it builds are fixed; what varied was the answers, for three separate reasons, all of
them now closed. Any new golden file should be checked against them, because none announces itself:

**The library itself walks a set.** Not the generator's doing, and so not the generator's to fix by sorting its own
sets: `Bio.Entrez.Parser.DictionaryElement` begins with an empty list for each tag that may repeat, and makes them by
iterating a `frozenset` of tag names. The order of those keys in every dictionary it returns — and in every `repr` —
is therefore different in each process. `gen_entrezparser_cases.py` puts them in alphabetical order before recording
(`settle`), and the port creates them in that order. The same generator found a second thing that depends on where
it is run: Biopython opens a DTD by file name, so a Mac's file system finds `eLink_101123.dtd` under any capitals
and Linux's does not. The generator matches names exactly, and so does the port.

**A set of strings decides something.** Python randomises string hashing per process, so a set iterates differently
on every run. `gen_seqio_cases.py` picked the tag to rename out of `list(set(...))`, which is why the seqxml,
snapgene and uniprot-xml files — all three of which mutate XML through the same helper — were different every time.
Sorting the set fixed it. `gen_seguid_cases.py` had the same bug in the symbols it reported as unknown. The way to
catch this one is to run the generator twice under different `PYTHONHASHSEED` values.

**A set of objects decides something.** This one survives that check, which is why `consensus.json` took longest to
explain: `Bio.Phylo.Consensus._sub_clade` builds a clade's children out of sets of `Clade` objects, and those hash
by *identity*. `PYTHONHASHSEED` has no effect on identity hashes, so both seeds agreed and the answer still moved
whenever the objects were allocated somewhere else — which a different Biopython, Python or machine is enough to do.
Probing it by perturbing allocation works but only samples; the generator now detects the branch structurally and
drops every case that reaches it.

**A case died and was dropped.** `motifs.json` was none of the above, and the cause turned out to be `fork` itself.
One of its cases dies of SIGSEGV or SIGABRT on *every* attempt in about one run in three, and comes through untouched
in the others; the case was then dropped and the file came out a case shorter. The case is innocent — on its own in
a fresh interpreter it survives two hundred forks out of two hundred — and so is every one of its operations. What
kills it is the state three thousand earlier cases have left in the parent, which `fork` hands to the child whole.
Retrying cannot help, since all ten attempts inherit the same thing, and nor can excluding the case: with it gone the
failure rate fell from a third of runs to a twelfth, which is the next unlucky case taking its place.

So `golden/isolate.py` gained a last resort that leaves the parent out of it. A generator calls `eval_entrypoint`
once, after its runners are defined, and passes `fresh_eval=<runner name>` to `run_isolated`; when every fork has
died, the case is tried once more in a new interpreter started on the generator's own file, which has run nothing
and inherits nothing. Fifteen runs of `gen_motif_cases.py` then produced the same file fifteen times, where before
four runs in fourteen could not finish. Only that generator needs it so far: for the ones whose inputs really do
crash Biopython a fresh interpreter would crash too, and they would pay a subprocess for each of the 120 cases
it cannot save.

Two things back that up. `isolate.py` now *raises* when every attempt at a case dies, unless the generator passed
`expect_death=True` — which only the generators built on the FOGSAA aligner do — so a run that cannot measure what
the last run measured stops rather than writing a smaller file. And `gen_alignment_cases.py` pins the number of
cases it cannot build at all, which is none: two used to be, and they were flakes as well, written off after three
attempts where ten are now allowed.

## What counts as "done"

Every mark is derived from the golden cases on each run, so `status.json` can be deleted and rebuilt: the count it
produces is the count the cases earn. `gen_checklist.py` drops any entry the checklist does not ask about, which is
what keeps that true -- six items had been marked done by hand under keys no rule maintained, and nothing would have
noticed. It also reports how many marks landed on keys nothing asks about, each of which is a rule aiming at nothing.

An item in `PARITY.md` is `[x]` only when a golden case exercises it and the TypeScript output is identical to Biopython's: same result, same exception type and message, same warnings, same receiver state after mutation. Items that exist only because Python inherits them (`object.__eq__`, `BaseException.add_note`, ...) are marked `[-]`. For the comparison, hash and string dunders that is derived, not asserted: `inventory.py` walks each class's MRO and `update_status.py` marks what it finds before anything else, so the count stays right when Biopython changes and no one has to maintain hundreds of entries by hand. A golden case still wins — a few of these have behaviour worth pinning down, such as `SeqFeature.__lt__` raising `TypeError` rather than comparing.

## Known, intentional divergences

- Python's duck typing raises `AttributeError` for wrong argument types; TypeScript throws `TypeError`. The comparison treats them as equivalent and ignores the message.
- `hash(seq)` values differ from CPython (`hashCode()` is a stable FNV-1a hash).
- `Seq({0: 5}, n)` (where `bytes(5)` silently makes five NUL bytes) throws instead.
- Python `list` vs `tuple` arguments to `startswith`/`endswith` are not distinguishable; both arrays are accepted.
