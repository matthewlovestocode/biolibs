# `@biolibs/blast`

`Bio.Blast`'s `qblast`: NCBI's remote BLAST, over HTTP.

BLAST answers a question no aligner answers. An aligner is given two sequences and lines them up end
to end. BLAST is given one sequence and a database of millions, and finds the *patches* that resemble
it — a conserved domain buried in two otherwise unrelated genes is a strong BLAST hit and a terrible
global alignment. It is a heuristic: short exact words are looked up, then grown into alignments,
which is what makes searching GenBank take seconds and what means a real similarity sharing no word
can be missed. Every hit carries an **E-value**: how many hits this good you would expect by chance in
a database this size.

## It is a search, not a request that answers

A search is submitted; NCBI replies with a ticket; the results are fetched by presenting that ticket
until they are ready. NCBI's developer notes ask that nobody contact the server more often than once
every ten seconds, nor poll a single ticket more often than once a minute, and that a contact address
is sent so they can write to you before blocking you. All three are honoured, with Biopython's own
timings: twenty seconds before the first look, a minute between every look after it, counted from
when NCBI was last spoken to rather than from now.

```ts
import { qblast, settings } from "@biolibs/blast";

settings.email = "a.n.other@example.com";
const found = await qblast({ program: "blastn", database: "nt", sequence: "ACGTACGT…" });
found.rid;        // the ticket
found.rtoe;       // NCBI's estimate in seconds
found.results;    // the BLAST XML
```

`submit` and `collect` are the two halves on their own, for anyone who would rather hold the ticket
and come back later than keep a process waiting.

## Parity

Measured, not claimed. `reference/golden/gen_blast_cases.py` runs the real `qblast` from Biopython
1.88 with `urlopen`, the clock and `sleep` replaced, and records what it would have sent. The
TypeScript tests replay the same calls: twelve searches, eight wait pages and six program names, and
they compare the Put body, the Get body, the gaps between polls, the ticket read out of the page and
the words of every error and warning.

Two things that comparison settled, which reading the source had not:

- Python writes `EXPECT=10.0` and JavaScript would write `EXPECT=10`. The default and anything a
  caller gives are floats; the short-query workaround assigns an **int**, and Biopython sends `1000`.
  Both are reproduced through `@biolibs/core`'s `PyFloat`.
- `RTOE` comes back as a **whole number**, not text, and a page carrying anything else raises
  `A non-integer RTOE found in the 'please wait' page`. The first draft here returned text, and the
  recorded cases caught it.

## Reading the results

`parse`, `read` and `write` are `Bio.Blast.parse`, `read` and `write`, and `Records`, `Record`, `Hit` and `HSP`
the classes they deal in. **28 of 28 items** of `Bio.Blast` are at parity ([checklist](parity/Bio.Blast.md)),
the results verified by **1,259 recorded cases** (`reference/golden/gen_blastparser_cases.py`).

```ts
import { read } from "@biolibs/blast";

const record = read(new TextEncoder().encode(found.results));
record.get(0).target.id;          // the best hit
record.get(0).get(0).toString();  // its first HSP, as BLAST prints one
```

- **Two formats, one model.** The original XML is read through BLAST's DTD and XML2 through its XML Schema,
  both of which `@biolibs/entrez` carries. Biopython does not hard-code which tag is handled by what: it derives
  a method name from each element the DTD or schema declares — `Hsp_bit-score` becomes `_end_bit_score` — and a
  tag with no method is refused. `dtdMethods` and `schemaMethods` build the same lookup from the same files.
- **An HSP is an alignment.** `HSP` extends `Alignment` and `Hit` extends `Alignments`, both from
  `@biolibs/align`. The aligned rows BLAST gives are turned into coordinates by `Alignment.parsePrintedAlignment`,
  shifted to where BLAST says they lie; a minus-strand nucleotide hit is stored reverse-complemented with
  descending coordinates, and a translated search keeps the protein and records the nucleotide range in a `CDS`
  feature's `coded_by` qualifier.
- **Read as it comes.** `Records` reads 2,048 bytes at a time and hands over each record as it is finished.
  Used as a list — `length`, `get`, `getSlice`, `toString` — it reads the rest. What describes the run is there
  from the start; `mbstat`, which a file puts last, only once everything has been read.
- **The parser** is the stand-in for expat in `@biolibs/entrez` (see [entrez.md](entrez.md)), because
  `Bio.Blast._parser` is written against expat's handlers as `Bio.Entrez.Parser` is.
- **Writing.** All but four of the 150 methods of Biopython's two writers put down one line: a tag around a
  value formatted one way. Those lines are data, read out of Biopython's source by `reference/gen_blast_data.py`
  into `src/data/writer-templates.ts`; `results/writers.ts` is the order they are written in and the arithmetic
  that turns coordinates back into BLAST's one-based ranges and reading frames.
- **The reference.** BLAST spells its authors in HTML (`Sch&auml;ffer`) and XML escapes that again. Biopython
  runs the reference through `html.unescape` on the way in and `html.escape` on the way out, so the port has
  Python's 2,231 named character references (`src/data/html-entities.ts`, also generated).

### From Python

| Python | TypeScript |
|---|---|
| `Blast.parse(source)`, `Blast.read(source)`, `Blast.write(records, destination, fmt)` | `parse(bytes, name?)`, `read(bytes, name?)`, `write(records, destination, fmt)` |
| `next(records)`, `len(records)`, `records[i]`, `records[a:b]`, `with ... as records` | `records.next()`, `records.length`, `records.get(i)`, `records.getSlice(a, b)`, `records.close()` |
| `record[i]`, `record["id"]`, `record[a:b]`, `record.keys()`, `"id" in record`, `record.index("id")` | `record.get(i)`, `record.get("id")`, `record.getSlice(a, b)`, `record.ids()`, `record.has("id")`, `record.index("id")` |
| `hit[i]`, `hit[a:b]` | `hit.get(i)`, `hit.getSlice(a, b)` |
| `str(x)`, `repr(x)` | `x.toString()`, `x.repr()` |
| `records.source` (a file name) | the `name` given to `parse`, or else the bytes |

### Differences from Python

- **Text is refused.** A string raises `StreamModeError`. There is no file system, so a string is not a path.
- **`record.keys()` is `record.ids()`**, and `in` is `has`: a `Record` is an array, and an array's `keys` and
  `indexOf` already mean something else.
- **`eff-space` may be a `PyFloat`.** Python keeps it an `int` when BLAST wrote a whole number and a `float`
  otherwise, and writes the two differently. Every other float is a plain number, and written as a float.
- **A write target says it is binary** with `binary: true`, as `ByteWriter` in `@biolibs/align` does, where
  Python finds out by trying to write bytes to it.

### What is not here

`Bio.Blast.NCBIXML`, the older reader with its own record classes, and `Bio.Blast.NCBIWWW`, which is now only
another name for `qblast`. No recorded case is output from a real BLAST run: the documents are generated.

## Source layout

```
packages/blast/src/
  qblast.ts, request.ts, refpage.ts, settings.ts   the search
  results/
    io.ts            parse, read, write
    records-list.ts  Records; NotXMLError, CorruptedXMLError
    records.ts       Record, Hit, HSP
    handler.ts       XMLHandler, dtdMethods, schemaMethods
    writers.ts       BaseXMLWriter, XMLWriter, XML2Writer
    html.ts          htmlUnescape, htmlEscape, encodeReference
  data/              html-entities.ts, writer-templates.ts — generated
```
