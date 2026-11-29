# `@biolibs/searchio`

A TypeScript port of Biopython's `Bio.SearchIO`: **142 of 144 items** at parity
([checklist](parity/Bio.SearchIO.md)), verified against Biopython 1.88. The object model — `QueryResult`, `Hit`,
`HSP`, `HSPFragment` — by **453 recorded programs of 31,962 steps**; `parse`, `read`, `write`, `convert` and
`to_dict` by **16,383 recorded cases** over every format Biopython reads:

| Tool | Formats | Cases |
|---|---|---|
| BLAST | `blast-tab`, `blast-xml` | 4,486 |
| BLAT | `blat-psl` | 2,626 |
| HMMER | `hmmer3-tab`, three `-domtab`s, `hmmer3-text`, `hmmer2-text` | 3,449 |
| Exonerate | `exonerate-text`, `-vulgar`, `-cigar` | 2,398 |
| FASTA | `fasta-m10` | 1,136 |
| Infernal | `infernal-tab`, `infernal-text` | 1,067 |
| InterProScan | `interproscan-xml` | 674 |
| HHsuite | `hhsuite2-text`, `hhsuite3-text` | 547 |

`index` and `index_db` are not ported.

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
