# biolibs

TypeScript ports of Python bioengineering libraries, verified case by case against the originals — plus
packages that have no Python equivalent, and [Bionet](#bionet): labs keeping a freezer together and
sharing what they hold, with no server in charge.

- **53 packages**, npm workspaces, ESM only, Node 20 or later, generated `.d.ts`
- **3,363 API items at parity** across three upstream libraries, of 3,367 applicable
- **21,889 tests**, most of them replaying answers recorded from the real Python libraries

## Install

Every package is published on npm under the [`@biolibs`](https://www.npmjs.com/org/biolibs) scope, so take
only the ones you need:

```bash
npm install @biolibs/seq          # sequences and translation
npm install @biolibs/seqio        # reading and writing 40-odd file formats
npm install @biolibs/cloning      # digests, ligation, Gibson assembly
```

ESM only, Node 20 or later, TypeScript declarations included, and each package ships its source so
breakpoints land in the TypeScript rather than the build output. Each package's own README has its API
with worked examples; the table below links them.

## What "parity" means here

Not "we think it behaves the same". A generator in [`reference/`](reference/README.md) drives the real
Python library and records what it does — the return value, the exception type *and message*, the warnings,
the order of evaluation — into a JSON file. The TypeScript tests replay those recordings. A case passes
only if every one of those matches.

So an item is ticked when a recorded case proves it, and the checklists below are generated from those
cases rather than maintained by hand.

| Upstream | Verified | Checklist |
|---|---|---|
| Biopython 1.88 | **2,938 / 2,938** | [docs/parity/](docs/parity/README.md) |
| pydna 5.5.16 | **402 / 406** | [docs/parity-pydna/](docs/parity-pydna/README.md) |
| seguid | **23 / 23** | [docs/parity-seguid/](docs/parity-seguid/README.md) |

Every Biopython item is verified or marked. Of the four unverified pydna items, one is `Dseqrecord.write`, which takes a file name: nothing here
touches a file system, and what it would have written is what `format` returns; the other three print a cloning plan for a person to read. Items that exist only
because Python inherits them, and behaviour that is genuinely undefined upstream — where Biopython reads
uninitialised memory, say — are marked rather than claimed; each checklist says which and why.

`Bio.PDB.internal_coords` was the last module to be finished, and the last to be *counted*: it was
absent from the inventory the checklists are generated from until this was noticed while writing
[`@biolibs/pdb`](packages/pdb#what-is-verified)'s README.

## Ports of Biopython

| Package | Replaces | At parity | Notes |
|---|---|---|---|
| [`@biolibs/seq`](packages/seq) | `Bio.Seq`, `Bio.Data.CodonTable`, `Bio.Data.IUPACData` | 219 | `Seq`, `MutableSeq`, all 27 genetic codes, the IUPAC tables, undefined and partially defined content. [README](packages/seq/README.md) |
| [`@biolibs/seqfeature`](packages/seqfeature) | `Bio.SeqFeature` | 163 | eight kinds of fuzzy position, `SimpleLocation`, `CompoundLocation`, the GenBank/EMBL location grammar both ways, `SeqFeature`, `Reference`. [README](packages/seqfeature/README.md) |
| [`@biolibs/seqrecord`](packages/seqrecord) | `Bio.SeqRecord` | 25 | slicing and concatenation that carry features and per-letter annotations, `reverseComplement`, `translate`, 26 output formats. [README](packages/seqrecord/README.md) |
| [`@biolibs/seqio`](packages/seqio) | `Bio.SeqIO` | 81 | 49 formats in and 26 out — text, binary and XML — plus `index`. `index_db` is not ported: its index lives in an SQLite file. [README](packages/seqio/README.md) |
| [`@biolibs/align`](packages/align) | `Bio.Align` | 175 | `PairwiseAligner` with scoring and alignment, `Alignment`, `MultipleSeqAlignment`, the substitution matrices, `CodonAligner`, dN/dS, and every alignment file format Biopython reads or writes. [README](packages/align/README.md) |
| [`@biolibs/codonalign`](packages/codonalign) | `Bio.codonalign` | 21 | `CodonSeq` with its reading-frame table, `build()` threading a protein alignment back onto its nucleotides — frameshifts found and padded — dN/dS four ways, and the McDonald-Kreitman test. [README](packages/codonalign/README.md) |
| [`@biolibs/phylo`](packages/phylo) | `Bio.Phylo` | 489 | `Tree`/`Clade` with search and editing, Newick, NEXUS and phyloXML both ways, consensus, UPGMA, neighbour joining, parsimony. NeXML, CDAO and drawing are not ported. [README](packages/phylo/README.md) |
| [`@biolibs/pdb`](packages/pdb) | `Bio.PDB` | 533 | the structure hierarchy with disorder, `PDBParser`, `MMCIFParser`, `PDBIO`, `MMCIFIO`, header parsing, `Vector`, `Polypeptide`, `Superimposer`, `NeighborSearch`/`KDTree`, SASA — plus internal coordinates both ways. DSSP needs an external program. [README](packages/pdb/README.md) |
| [`@biolibs/restriction`](packages/restriction) | `Bio.Restriction` | 491 | all 1,088 REBASE enzymes: `search`, `catalyse` linear or circular, `RestrictionBatch`, `Analysis` and its three text layouts. [README](packages/restriction/README.md) |
| [`@biolibs/scop`](packages/scop) | `Bio.SCOP` | 70 | the SCOP hierarchy built from the CLA, DES and HIE files and written back out, `Node`/`Domain` with their walks by level, `Residues`, ASTRAL's sequences and its clusterings by identity and E-value, and RAF's sequence maps with the atoms they pick out. The MySQL backend is an interface; the downloads are not ported |
| [`@biolibs/phenotype`](packages/phenotype) | `Bio.phenotype` | 212 | Phenotype Microarray plates and wells: the PM CSV and opm JSON formats, indexing a plate by well, row, column or slice, plate and well arithmetic with interpolation, control-well subtraction, the JSON writer, and the logistic, Gompertz and Richards fits over a port of MINPACK's `lmdif` and SciPy's `curve_fit` |
| [`@biolibs/motifs`](packages/motifs) | `Bio.motifs` | 173 | `Motif`, the four position matrices, scanning both strands, score thresholds, eleven formats in and four out. [README](packages/motifs/README.md) |
| [`@biolibs/nexus`](packages/nexus) | `Bio.Nexus` | 84 | the `Nexus` class with every block, `Tree`, `Node`, `StandardData`, `StepMatrix`, `combine`, `consensus` — `bootstrap` and `randomize` included, on `@biolibs/core`'s Mersenne Twister. [README](packages/nexus/README.md) |
| [`@biolibs/seqtools`](packages/seqtools) | `Bio.SeqUtils` | 39 | GC content and skew, `nt_search`, `seq1`/`seq3`, molecular weight, six-frame translations, codon adaptation, checksums, `lcc`, `ProtParam`, `IsoelectricPoint`, `MeltingTemp`. [README](packages/seqtools/README.md) |
| [`@biolibs/svdsuperimposer`](packages/svdsuperimposer) | `Bio.SVDSuperimposer` | 7 | least-squares superposition by SVD, in single or double precision, with no dependencies. [README](packages/svdsuperimposer/README.md) |
| [`@biolibs/entrez`](packages/entrez) | `Bio.Entrez`, `Bio.Entrez.Parser` | 63 | the eight NCBI E-utilities — `efetch`, `esearch`, `esummary`, `elink`, `epost`, `einfo`, `espell`, `ecitmatch` — building the same requests, with the same rate limit and retries; and `read` and `parse`, which turn the XML that comes back into lists, dictionaries, strings and integers by reading its DTD. All 291 DTDs Biopython ships are in the package. One of the four packages that reach a public service, through a single replaceable function. [README](packages/entrez/README.md) |
| [`@biolibs/blast`](packages/blast) | `Bio.Blast` | 28 | `qblast`, NCBI's remote BLAST over HTTP — the same Put and Get requests, the same wait page and polling rules — and `parse`, `read` and `write`, which turn its XML results, in the original format or XML2, into records of hits of HSPs, each HSP an `Alignment`. `NCBIXML`, the older reader, is not ported. [README](packages/blast/README.md) |
| [`@biolibs/searchio`](packages/searchio) | `Bio.SearchIO` | 143 | search results from any tool in one model: `QueryResult`, `Hit`, `HSP` and `HSPFragment`, kept in step with each other, sliced, filtered, sorted and printed as Biopython's are; `parse`, `read`, `write`, `convert` and `toDict` over every format Biopython reads — BLAST, BLAT, HMMER, Exonerate, FASTA, HHsuite, Infernal and InterProScan. `index` gives access by query to a file without reading it all. `index_db` is not ported: its index is an SQLite file. [README](packages/searchio/README.md) |
| [`@biolibs/bgzf`](packages/bgzf) | `Bio.bgzf` | 27 | BGZF, the blocked gzip of BAM and tabix files: `BgzfReader` with `seek` and `tell` in virtual offsets, `BgzfWriter` whose output is Biopython's byte for byte at every level, `bgzfBlocks`, `makeVirtualOffset`. A file is its bytes. [README](packages/bgzf/README.md) |
| [`@biolibs/medline`](packages/medline) | `Bio.Medline` | 2 | Medline records, the tagged text PubMed exports: `parse` and `read`, each record a `Map` from mnemonic to a string or a list of strings. [README](packages/medline/README.md) |
| [`@biolibs/expasy`](packages/expasy) | `Bio.ExPASy.Enzyme`, `.Prosite`, `.Prodoc`, `.cellosaurus` | 17 | the flat files of four ExPASy databases — ENZYME, PROSITE, its documentation, and Cellosaurus — each with `parse`, `read` and a `Record`. The functions that fetch from ExPASy, and `ScanProsite`, are not ported. [README](packages/expasy/README.md) |
| [`@biolibs/kegg`](packages/kegg) | `Bio.KEGG.Compound`, `.Enzyme`, `.Gene` | 10 | KEGG's compound, enzyme and gene entries: `parse`, and records that write themselves back in KEGG's layout, wrapped by Biopython's rules. `REST`, `KGML` and `Map` are not ported. [README](packages/kegg/README.md) |
| [`@biolibs/cluster`](packages/cluster) | `Bio.Cluster` | 26 | cluster analysis as the C Clustering Library does it: `kcluster` (k-means and k-medians), `kmedoids`, `treecluster` with a `Tree` to cut, sort and scale, `somcluster`, `clusterdistance`, `clustercentroids`, `distancematrix` and `pca`, over eight distance measures with masks and weights; `Record` reads Cluster 3.0's data files and gives the files Java TreeView reads. `seed` makes the random starts repeatable. [README](packages/cluster/README.md) |
| [`@biolibs/pdblist`](packages/pdblist) | `Bio.PDB.PDBList` | 9 | structure files in five formats and biological assemblies, fetched from the Protein Data Bank and unpacked; the lists of entries, withdrawn entries, weekly changes and assemblies. Returns files, not paths; the methods that keep a copy on disk are not applicable. [README](packages/pdblist/README.md) |

## Ports of pydna and seguid

| Package | Replaces | At parity | Notes |
|---|---|---|---|
| [`@biolibs/dseq`](packages/dseq) | `pydna.dseq`, `pydna.alphabet`, `pydna.seq` | 128 | double-stranded DNA whose sticky ends, nicks and circularity are part of the molecule, one letter per base *pair*, so a bad ligation is refused rather than joined; plus pydna's own `Seq` and `ProteinSeq`. [README](packages/dseq/README.md) |
| [`@biolibs/dseqrecord`](packages/dseqrecord) | `pydna.seqrecord`, `pydna.dseqrecord`, part of `pydna.utils` | 94 / 95 | that molecule with a name, features and annotations; cutting, joining, rotating — every operation carrying the features with it. [README](packages/dseqrecord/README.md) |
| [`@biolibs/opencloning`](packages/opencloning) | `pydna.opencloning_models` | 41 / 44 | a cloning plan written down in the OpenCloning data model, sent, and **checked by running every step again**: the molecules, the primers, and for each product the step that made it. [README](packages/opencloning/README.md) |
| [`@biolibs/assembly2`](packages/assembly2) | `pydna.assembly2`, `pydna.primer`, more of `pydna.utils` | 105 / 105 | the assembly engine: Gibson, In-Fusion, fusion PCR, in-vivo assembly, ligation, Golden Gate and PCR, each product carrying a record of how it was made — and the reactions a recombinase decides: Gateway, Cre-lox, homologous recombination and CRISPR. [README](packages/assembly2/README.md) |
| [`@biolibs/recombination`](packages/recombination) | `pydna.recombinase`, `pydna.cre_lox`, `pydna.gateway`, `pydna.crispr`, `pydna.sequence_regex` | 37 | site-specific recombination: Cre on lox sites, the Gateway clonase on att sites, any recombinase given its two sites, and Cas9 aimed by a guide RNA — each of them answering the one question the assembly engine asks, *where could these two join?* [README](packages/recombination/README.md) |
| [`@biolibs/assembly`](packages/assembly) | `pydna.common_sub_strings` | 2 | the shared-homology matcher Gibson assembly and homologous recombination both start from, with no dependencies. [README](packages/assembly/README.md) |
| [`@biolibs/seguid`](packages/seguid) | [seguid](https://github.com/seguid/seguid-python) | 23 | SEGUID v2 checksums: one identifier for a sequence however it is rotated, and whichever strand you call watson |

The four unverified pydna items are `Dseqrecord.write`, which takes a file name, and three display
helpers of the cloning-plan model. [`@biolibs/dseqrecord`](packages/dseqrecord) and
[`@biolibs/opencloning`](packages/opencloning) say exactly where those lines fall.

## Not ports

Biopython has no equivalent of these, so they add nothing to the checklists. They are tested against
invariants, round trips and published figures instead — and where their behaviour *does* overlap
Biopython's, that part is still recorded and replayed. See
[docs/README.md](docs/README.md#testing-without-a-reference-implementation).

| Package | What it does |
|---|---|
| [`@biolibs/seqedit`](packages/seqedit) | Edit a record and keep its features true: replace, insert, delete, extract, rotate, reverse complement — across a circular origin too, with every location moved, stretched or clipped |
| [`@biolibs/pcr`](packages/pcr) | Primer quality and warnings, binding sites with mismatch tolerance, predicted products, primer design, 5' tails |
| [`@biolibs/cloning`](packages/cloning) | DNA ends and which of them ligate, digests, ligation and re-ligation, restriction cloning products, Gibson assembly and overlap primer design |
| [`@biolibs/features`](packages/features) | Find known elements against a library of reference pieces, both strands, mismatch-tolerant, across a circular origin; turn hits into features and skip what is already annotated. No library is bundled |
| [`@biolibs/gel`](packages/gel) | A virtual gel: log-linear migration, agarose for DNA in base pairs and acrylamide for protein in kilodaltons, ladders and markers, band merging, fragment sizes from cut positions |
| [`@biolibs/uniprot`](packages/uniprot) | What is known about a protein: the mature chain apart from the precursor, every residue modified after it is made, where it varies, counted from 1 with both ends in. Reads UniProt's XML through `@biolibs/seqio` and turns it into what a bench asks for |
| [`@biolibs/europepmc`](packages/europepmc) | The literature: search PubMed, PMC, preprints and patents together, and read an open-access paper as sections, tables and figures instead of as JATS XML. One of the four that reach a public service, through a single replaceable function, and one of the two with no Biopython counterpart to be measured against |
| [`@biolibs/seqmap`](packages/seqmap) | Plasmid and linear map geometry: positions on a circle or line, feature arcs and arrows as SVG paths, round tick intervals, lane packing, label de-collision |
| [`@biolibs/glossary`](packages/glossary) | The words of molecular biology said plainly: sixty-six terms, each in a sentence, a paragraph and a reason to care, found in running text, with a record of which a biologist has reviewed |
| [`@biolibs/glossary-react`](packages/glossary-react) | A picture for every one of those terms, drawn from the real engines; a tooltip that leads with the picture; and the sheet a biologist reviews |

[`@biolibs/core`](packages/core) underpins all of them: Python-style errors and warnings, the
compatibility helpers that let a port reproduce Python's `int()`, `repr()`, `round()`, `%` and `random`, a
zlib inflate *and* deflate that matches zlib's own bytes, and SHA-1 with base64. It is not on the
Biopython checklist, because it is a port of CPython itself: 1,253 recorded cases say so.
[README](packages/core/README.md)

## Bionet

A lab's freezer, kept by the people in the lab and shared with other labs, with nothing in the middle
that has to be trusted. Each member's device signs its own changes into its own log; what the lab holds
is worked out from all the logs together, the same on every machine, so people work offline and agree
when they meet. A lab publishes what it has, signed, at its own web address, and another lab finds it by
following pointers from a lab it already knows.

| Package | What it does |
|---|---|
| [`@biolibs/bionet`](packages/bionet) | The protocol. A lab's signed logs and how they merge: parts and tubes, where each tube is, and what was done at the bench. Inventories named by checksum, signed and published at the lab's own address; finding labs by walking from ones you know; what a signature does and does *not* establish |
| [`@biolibs/bionet-client`](packages/bionet-client) | One device in one lab: its key, its copy of the log, everything a member can do, and the connection to the lab's web peer. Works offline, syncs when it can. Backs up the key and the lab. Storage, key keeping and sockets are plugged in |
| [`@biolibs/bionet-peer`](packages/bionet-peer) | A lab's web peer: a member that holds no key. It keeps a copy of the log, passes changes between members who are never online together, and serves the published inventory |
| [`@biolibs/bionet-theme`](packages/bionet-theme) | The look, in one place: each colour's meaning with a value for a light theme and a dark one, and the Bionet mark and logo |
| [`@biolibs/bionet-react`](packages/bionet-react) | React hooks with no appearance of their own: the lab as it stands, asking for a change, hearing why it was refused |
| [`@biolibs/bionet-panels`](packages/bionet-panels) | The parts of a lab application, ready to place: freezer, places, people, history, sharing, backing up, a whole window that takes a host's own views, and a lab's public page |
| [`@biolibs/bionet-space`](packages/bionet-space) | Where things are in a lab: a tree of places, where each stands, the positions inside a box, where a camera should look, and what a drag would have the lab say. Plain data, nothing drawn |
| [`@biolibs/bionet-scene`](packages/bionet-scene) | A lab in three dimensions: rooms, freezers, boxes and tubes in the Bionet theme, from the whole lab down to one position in a box, and arranged by hand in the same view |
| [`@biolibs/bionet-tools`](packages/bionet-tools) | The tools a lab uses at the bench, tied to its freezer: PCR and a check digest with its gel, run from the tubes it holds and recorded, so what was used is taken and what was made becomes a tube |

They are layered so that an application owns nothing: no colour, no component and no rule of its own.
Three things are built on them:

- [bionet-desktop](https://github.com/matthewlovestocode/bionet-desktop), a desktop app for running a
  lab's freezer: parts and tubes, where they are, the lab in three dimensions, PCR and digests at the
  bench. Its own code is the keychain, the window and the door between them.
- Two example labs, each a web page and a web peer at its own address:
  [lab-wren.onrender.com](https://lab-wren.onrender.com) and
  [lab-thistle.onrender.com](https://lab-thistle.onrender.com).
- The last section of the [recipe page](https://biolibs-site.onrender.com/examples/recipe), which walks
  from one lab to the other to find who has the parts a plan starts from.

Why it is built this way, what was decided and what is still open:
[design/bionet-labs.md](design/bionet-labs.md).

## Building

```bash
npm install
npm run build      # tsc -b
npm test           # vitest — 21,889 tests
npm run coverage   # per-file coverage
```

Re-recording the parity cases needs Python and the real libraries:

```bash
python3 -m venv reference/.venv
reference/.venv/bin/pip install biopython scipy pydna seguid cai2
npm run golden     # re-record every case, then regenerate the checklists
```

A regeneration must reproduce the committed files byte for byte; one that does not is treated as a bug in
the generator. [`reference/README.md`](reference/README.md) explains the three ways that has gone wrong and
how each is now caught.

## Documentation

Per-package reference, conventions and examples: [docs/](docs/README.md). The design of Bionet's labs:
[design/](design/bionet-labs.md).

## Licence

MIT — see [LICENSE](LICENSE).
