# `@biolibs/searchio`

A TypeScript port of Biopython's `Bio.SearchIO`: **all 143 items** at parity
([checklist](parity/Bio.SearchIO.md)), verified against Biopython 1.88. The object model — `QueryResult`, `Hit`,
`HSP`, `HSPFragment` — by **453 recorded programs of 31,962 steps**; `parse`, `read`, `write`, `convert`, `to_dict`
and `index` by **20,505 recorded cases** over every format Biopython reads:

| Tool | Formats | Cases | of which `index` |
|---|---|---|---|
| BLAST | `blast-tab`, `blast-xml` | 5,207 | 721 |
| BLAT | `blat-psl` | 2,836 | 210 |
| HMMER | `hmmer3-tab`, three `-domtab`s, `hmmer3-text`, `hmmer2-text` | 4,830 | 1,381 |
| Exonerate | `exonerate-text`, `-vulgar`, `-cigar` | 3,130 | 732 |
| FASTA | `fasta-m10` | 1,784 | 648 |
| Infernal | `infernal-tab`, `infernal-text` | 1,495 | 428 |
| InterProScan | `interproscan-xml` | 675 | 1 |
| HHsuite | `hhsuite2-text`, `hhsuite3-text` | 548 | 1 |

`index_db` is not ported: it keeps its index in an SQLite file, and nothing here touches a file system. It is
marked on the checklist as `Bio.SeqIO.index_db` is.

See [the package README](../packages/searchio/README.md) for the model, the functions, the mapping from Python,
and where the claim stops.

## How the model is put together

- **Four containers.** A `QueryResult` holds hits in order and by key; a `Hit` holds HSPs; an `HSP` holds
  fragments; an `HSPFragment` holds the two aligned sequences as `SeqRecord`s and their coordinates.
- **Cascading properties.** Biopython builds these with five small property factories (`singleitem`, `allitems`,
  `fullcascade`, `optionalcascade`, `fragcascade`). They are written out here as ordinary getters and setters:
  `Hit.id` reads the first HSP's `hitId` when there is one and the hit's own otherwise, and setting it sets both.
- **Dynamic attributes.** A reader attaches whatever its format reports as plain properties. `BaseSearchObject`
  declares an index signature for them, and `transferAttrs` copies every own property but the ones a class
  names as its own, which is how a slice or a filtered copy keeps its e-values. For that to mean what Python's
  `__dict__` means, the classes keep their state in own properties named as Python names them (`_items`, `_id`).
- **Absent, not missing.** An attribute Python would raise `AttributeError` for is `undefined` here, and
  `getattrStr` prints either as `?`. The one that is computed, `HSPFragment.alnSpan`, throws `AttributeError`
  when there is nothing to compute it from.
- **Slices** are `{ start, stop, step }` objects, as elsewhere in these packages.

## How it is measured

The model has no file format to replay, so the cases are programs. A step is a small list — make a fragment,
set an attribute, call a method, take an item — and the generator records what Biopython answered after each.
The TypeScript test has an interpreter for the same steps. The four hundred random programs pick objects,
attributes and methods from pools, which is what found that `HSP.hit_span` asks for the end before the start
(and so which warning comes first), that a failed comparison of unknown coordinates makes a span `None` rather
than an error, and that `QueryResult.absorb` can fail to return.

Golden cases: `packages/searchio/test/golden/model.json`, built by `reference/golden/gen_searchio_model_cases.py`.

## How the formats are put together

- **Tables.** Both BLAST readers are driven by Biopython's tables — this column or element is that attribute,
  of that type — and so are the port's, with Biopython's names. `io/attrs.ts` is where a Python name
  (`bitscore_raw`) becomes the property the port spells in camel case (`bitscoreRaw`), and where an absent
  attribute becomes the `AttributeError` the writers are written around.
- **Text in, text out.** A reader takes a file's contents; `TextHandle` gives it `readline` with Python's
  universal newlines. A writer takes anything with `write(text)`.
- **The XML reader** runs on `@biolibs/seqio`'s `PullParser`, fed sixteen kibibytes at a time as
  `ElementTree.iterparse` feeds expat, so a file that goes wrong half way yields the query results before the
  fault and then the fault.
- **The XML writer** is Biopython's small indenting generator, written out; it does not go through a general
  XML writer because BLAST's layout is the point.
- **Format names.** An unknown format gets Biopython's message, with Biopython's list of the ones there are.

Measuring the formats found one thing outside this package: `@biolibs/seqio`'s XML scanner, where it skips a
document type declaration it has no use for, said of a declaration cut short only that a token was unclosed.
Expat says three different things depending on where the cut falls, and the scanner now says them.

- **Readers that wait.** HMMER's text readers, FASTA's and Infernal's find their place by reading until a line they know
  turns up. `io/lines.ts` wraps the handle so that the ten-thousandth read of the end of a file is an error; Biopython
  has no such limit and does not return.

- **Exonerate's picture.** The text reader stitches the screen-wide rows of an alignment back into whole rows,
  cuts them at the introns, and counts coordinates along each piece; the fragments are then made by the code
  all three Exonerate readers share (`exonerate/fragments.ts`). One thing there is easy to get wrong: a
  fragment remembers its span the first time it is asked, and Biopython asks every fragment but the last
  before it rewrites their sequences — so the last one's span is of the new sequence and the others' of the old.

Golden cases: one file in `packages/searchio/test/golden/` for each tool — `blast.json`, `blat.json`,
`hmmer.json`, `exonerate.json`, `fasta.json`, `hhsuite.json`, `interproscan.json`, `infernal.json` — each built by the
`reference/golden/gen_searchio_<tool>_cases.py` of the same name. What the generators share — how
a case is run and what is recorded of it — is `reference/golden/searchio_cases.py`, and what the tests share is
`packages/searchio/test/replay.ts`: a new format needs its files made and little else.

## How the index is put together

`index` walks a file once to find where each query's results start, and reads a query's results only when they
are asked for. Biopython does it with an indexer for each format that reads the file in binary, and so does this:

- **Bytes.** Offsets are byte offsets, and a line ends at a newline and nowhere else. `indexing/bytes.ts` holds
  the file as text of one character to a byte, so that the indexers are written with ordinary string functions.
- **A block and a head.** For a table, a query's results are a run of rows. For a report they are a block that
  the format's reader cannot read alone: the indexer hands back the head of the file with the block under it
  (HMMER, Infernal, FASTA), or gives the reader the head's values directly (BLAST XML).
- **What is kept from Biopython, because it is what `index` does there:**
  the BLAST XML indexer takes the reader's options and does not pass them to the reader of a query's block, so a
  query read back is read with the defaults; the tabular BLAST indexer, given its columns as a string, looks for
  the query's column by position in the string; HMMER's table indexers take a comment line after the rows for a
  row; a commented BLAST file with no closing line loses its last query; and Exonerate's and BLAST's indexers
  need each alignment and each `<Iteration>` to start on a line of its own.
- **BGZF.** A file that starts as gzip does is opened with the `bgzf` package's `BgzfReader`, as Biopython opens
  it: the indexers then read the lines of the data inside, and their offsets are virtual offsets. Plain gzip is
  refused, in Biopython's words. 1,589 of the index cases are the same files as BGZF — in one block, and in
  blocks of 4,000, 300, 131, 97 and 61 bytes, so that queries and single lines run across blocks — and files
  that start as gzip but are cut short or wrong. The BLAST XML indexer reads the head of the file from the
  data inside; a block that cannot be read is only complained of if the head cannot be read without it,
  where Biopython's reader, which reads the open file, might meet it sooner.
- **20 files** Biopython never finishes indexing are an error here, as with the readers.

## Source layout

```
packages/searchio/src/
  model/
    query.ts      QueryResult
    hit.ts        Hit
    hsp.ts        HSP
    fragment.ts   HSPFragment, BaseHSP
    base.ts       BaseSearchObject, getattrStr, sliceList, sortedBy, deepCopy
  io/
    api.ts        parse, read, write, convert, toDict
    handle.ts     TextHandle, TextSink
    attrs.ts      camel, getAttr, setAttr, hasAttr
    errors.ts     StopIteration
    lines.ts      Lines
  indexing/
    index.ts      index
    dict.ts       IndexedSearchFileDict
    indexer.ts    SearchIndexer
    tables.ts     the indexers of the table formats
    reports.ts    the indexers of the report and XML formats
    bytes.ts      ByteLines
  blast/
    tab.ts          BlastTabParser, BlastTabWriter
    xml-maps.ts     the element tables
    xml-parser.ts   BlastXmlParser
    xml-writer.ts   BlastXmlWriter
  blat/
    psl-parser.ts   BlatPslParser, reorientStarts
    psl-writer.ts   BlatPslWriter
  exonerate/
    text.ts        ExonerateTextParser
    vulgar.ts      ExonerateVulgarParser, parseVulgarComp
    cigar.ts       ExonerateCigarParser
    base.ts        BaseExonerateParser
    fragments.ts   createHsp
  hmmer/
    tab.ts      Hmmer3TabParser, Hmmer3TabWriter
    domtab.ts   Hmmer3DomtabParser, Hmmer3DomtabWriter
    text3.ts    Hmmer3TextParser
    text2.ts    Hmmer2TextParser
  fasta/
    m10.ts      FastaM10Parser
  hhsuite/
    text.ts     Hhsuite2TextParser
  infernal/
    tab.ts      InfernalTabParser, inferTabularFormat
    text.ts     InfernalTextParser
    base.ts     addHitToDict, hitToList
  interproscan/
    xml.ts      InterproscanXmlParser
```
