# @biolibs/seqio

A TypeScript port of Biopython's `Bio.SeqIO`: read and write sequence files as `SeqRecord`s. Verified against Biopython 1.88 with **37,929 recorded cases**: 35,067 over the 38 format families,
2,341 for `index`, and 521 malformed-XML cases. All 81 checklist items are at parity — **49 formats
readable, 26 writable** — with `index_db` the one exception, since its index lives in an SQLite file and
nothing here touches a file system. See [PARITY.md](../PARITY.md) for the item-by-item list, and
[the package README](../packages/seqio/README.md) for the API with worked examples.

```ts
import { parse, read, write, toDict, convert, StringHandle } from "@biolibs/seqio";

const fasta = ">a first record\nACGTAC\nGT\n>b\nTTGG\n";

for (const record of parse(fasta, "fasta")) console.log(record.id, record.seq!.toString()); // a ACGTACGT, b TTGG

const out = new StringHandle();
write(parse(fasta, "fasta"), out, "fasta-2line");
out.getvalue();        // ">a first record\nACGTACGT\n>b\nTTGG\n"
```

## No file system: text in, text out

Unlike Python, nothing here opens files, so the library works in Node and in the browser.

- **Inputs are the file's contents** as a string (a string is *never* a file name), or a `LineStream` over it. In Node: `parse(fs.readFileSync(path, "utf8"), "fasta")`.
- **Outputs are any object with `write(text)`**, such as `StringHandle` (like `io.StringIO`; call `.getvalue()`). A Node `fs.WriteStream` also works.
- Binary formats take **bytes** (`fs.readFileSync(path)`, a `Uint8Array`) and write to a byte target such as `BytesHandle` (`.getvalue()` returns a `Uint8Array`): `sff`, `sff-trim`, `abi`, `abi-trim`, `twobit`, `nib`, `gck`, `xdna`, `snapgene`, `seqxml` and `uniprot-xml`. Text given to a binary format, or bytes to a text format, throws `StreamModeError`, as in Biopython.
- Binary data passed to a text format throws `StreamModeError("Fasta files must be opened in text mode.")`, as in Biopython.
- Lines end at `"\n"` only (like `io.StringIO`); a `"\r"` stays in the text. Python's file objects translate `"\r\n"` for you; do that yourself if needed.

## Functions

| Python | TypeScript | Notes |
|---|---|---|
| `SeqIO.parse(handle, format)` | `parse(source, format)` | returns an iterator of records; `close()` releases it |
| `SeqIO.read(handle, format)` | `read(source, format)` | exactly one record, else `ValueError` |
| `SeqIO.write(records, handle, format)` | `write(records, target, format)` | returns the record count |
| `SeqIO.to_dict(records, key_function)` | `toDict(records, keyFunction?)` | returns a `Map`; duplicates raise `ValueError` |
| `SeqIO.convert(in, fmt, out, fmt, molecule_type)` | `convert(source, inFormat, target, outFormat, moleculeType?)` | uses Biopython's direct paths (FASTQ to anything, GenBank/EMBL to FASTA) and the general path otherwise |
| `SeqIO.index(filename, format, key_function)` | `index(source, format, { keyFunction?, name? })` | see "Indexing" below |
| `SeqIO.index_db` | not ported | stores its index in an SQLite file |

Format names must be lower case (`"fasta"`, not `"FASTA"`); errors for bad names match Biopython's.

## Indexing

```ts
import { index } from "@biolibs/seqio";

const records = index(fastaText, "fasta");     // also fastq (all variants), genbank/gb, embl, imgt, swiss, uniprot-xml, tab, ig, pir, phd, ace, qual
[...records.keys()];  records.size;  records.has("b");
records.get("b");              // parsed on demand; the same object comes back if asked twice in a row
records.getRaw("b");           // the record's bytes exactly as in the file
```

`index` keeps only keys and byte offsets and parses a record when asked, like Biopython. A BGZF file is read through the `bgzf` package, as Biopython reads one, and plain gzip is refused in Biopython's words; 357 of the cases are files indexed again as BGZF, in blocks small enough that records and lines run across them. The one exception is SFF, which is not read by line: a BGZF-compressed SFF file raises `NotImplementedError` here. The source is the file's contents, as everywhere here (a string is encoded as UTF-8, so offsets are byte offsets; pass a `Uint8Array` for other encodings). Everything else follows Biopython: keys come from the first word after the record marker, except GenBank (LOCUS, replaced by ACCESSION, then by `VERSION` when it is `acc.n`), EMBL/IMGT (ID, replaced by AC or by `ID.version` from SV), Swiss-Prot (first accession), UniProt XML (first `<accession>`), IntelliGenetics and FASTQ (including line-wrapped records). A repeated key raises `ValueError("Duplicate key 'x'")`, a record whose parsed id differs from the indexed key raises `Key did not match`, and `has(key)` parses the record (as Python's `in` does), so it throws if that record is damaged. `size`, iteration and `getRaw` never parse. Indexing damaged files may succeed, with the error surfacing at `get`; the golden cases include such files. **Not ported:** `index_db`, which keeps its index in an SQLite file.

## Reading part of a large file

`TwoBitWindow` reads a twoBit genome a window at a time, through a `ByteSource`: `blobSource(file)` for a `File` or `Blob`, `urlSource(url)` for a server that supports HTTP range requests, `bytesSource(bytes)` for memory, and `countingSource(source)` to count what is read. `TwoBitWindow.open(source)` reads the first 4 kB (the header and the list of sequences); `lengthOf(name)` and `blocksOf(name)` read that sequence's block tables once; `fetch(name, start, end)` then reads one byte for every four bases and returns them with unknown runs as `N` and soft-masked runs in lower case.

Neither exists in Biopython, so neither is on the checklist. The decoding is the ported `convert`, and `test/twobit-window.test.ts` compares every window with `TwoBitIterator` on the same bytes: over the golden twoBit files, and over a 310,000-base file with N and masked blocks in both byte orders. It differs from `TwoBitIterator` in one way, on purpose: a file that ends early is refused, with where it ended, where Biopython reads the missing numbers as zero.

## Formats

| Format | Read | Write |
|---|---|---|
| `fasta` | yes | yes (wraps at 60) |
| `fasta-2line` | yes | yes (no wrapping) |
| `fasta-pearson` | yes | |
| `fasta-blast` | yes | |
| `fastq`, `fastq-sanger` | yes | yes |
| `fastq-solexa` | yes | yes |
| `fastq-illumina` | yes | yes |
| `qual` | yes | yes |
| `genbank`, `gb` | yes | yes |
| `genbank-cds` | yes (one record per CDS feature) | |
| `embl` | yes | yes |
| `embl-cds` | yes (one record per CDS feature) | |
| `imgt` | yes | yes |
| `tab` | yes | yes |
| `pir` | yes | yes (wraps at 60) |
| `swiss` | yes | |
| `phd` | yes | yes |
| `ig` | yes | |
| `seqxml` | yes (bytes) | yes (bytes) |
| `nib` | yes (bytes) | yes (bytes) |
| `twobit` | yes (bytes) | |
| `gck` | yes (bytes) | |
| `xdna` | yes (bytes) | yes (bytes) |
| `pdb-seqres`, `pdb-atom`, `cif-atom`, `cif-seqres` | yes | |
| `gfa1`, `gfa2` | yes | |
| `uniprot-xml` | yes (bytes) | |
| `ace` | yes | |
| `abi`, `abi-trim` | yes (bytes) | |
| `snapgene` | yes (bytes) | |
| `sff`, `sff-trim` | yes (bytes) | yes (bytes) |
| `clustal` | yes | yes |
| `phylip`, `phylip-sequential`, `phylip-relaxed` | yes | yes |
| `stockholm` | yes | yes |
| `msf`, `emboss`, `fasta-m10` | yes | |
| `mauve`, `maf` | yes | yes |
| `nexus` | yes | yes |

`fasta` requires the file to begin with `>` (comments are an error with a helpful message); use `fasta-pearson` (`;` comments, text before the first `>` ignored) or `fasta-blast` (`#`, `!`, `;` comments) for those files. `fasta-blast` reproduces a bug in Biopython 1.88: after the first record it does not advance its saved header line, so later records reuse the first header. The output is identical to Biopython's.

### FASTQ and QUAL

- Scores are decoded to `letterAnnotations`: `phred_quality` for `fastq`/`fastq-sanger` (PHRED+33, 0 to 93) and `fastq-illumina` (PHRED+64, 0 to 62), `solexa_quality` for `fastq-solexa` (Solexa+64, -5 to 62). Characters outside the valid range raise `InvalidCharError`, which shows the character and its context.
- Writers accept either kind of score and convert (Solexa to PHRED and back), warning when values are capped. Missing, `None`/`null`, or unusable qualities raise the same errors as Biopython.
- `qual` records have an undefined sequence of the right length; negative scores become 0 with a warning. `pairedFastaQualIterator(fasta, qual)` merges a FASTA and a QUAL file.
- `fastqGeneralIterator(source)` yields raw `[title, sequence, quality]` strings with no decoding (fast, and used by the direct converters).
- Score helpers: `solexaQualityFromPhred`, `phredQualityFromSolexa` (identical numeric behaviour to Python, including banker's rounding and the overflow error for huge PHRED values).

### GenBank, EMBL and IMGT

- Readers follow Biopython's scanner/consumer split (`insdc/scanner.ts`, `genbank-scanner.ts`, `embl-scanner.ts`, `consumer.ts`): headers, references, comments, feature tables (locations, fuzzy positions, compound locations, qualifiers), `CONTIG`/`CO` and `ORIGIN`/`SQ` sequences, including the same warnings and `ValueError`/`ParserFailureError` messages for malformed input.
- Writers (`GenBankWriter`, `EmblWriter`, `ImgtWriter`) reproduce Biopython's column layout exactly, including its validity checks (LOCUS name and length limits, missing `molecule_type`, bad dates and divisions, undefined sequences with `contig` annotation).
- `record.format("genbank" | "embl" | "imgt")` works, and `convert` uses the direct GenBank/EMBL to FASTA paths.

### tab, PIR and SwissProt

- `tab`: one `title<TAB>sequence` line per record; a line with any other number of tabs is a `ValueError` (blank lines are skipped).
- `pir`: NBRF files (`>P1;ID`, description, sequence ending in `*`). The type code goes to `annotations["PIR-type"]`. `PirWriter(target, wrap = 60, record2title = null, code = null)` picks `D1`/`RL`/`P1`/`XX` from `molecule_type` unless `code` is given.
- `swiss`: UniProt/SwissProt text entries. The first accession is the `id`; cross-references become `dbxrefs`; `FT` lines become features; references become `Reference` objects. The underlying parser is also exported as `parseSwissProt(text)` / `readSwissProt(text)` (Biopython's `Bio.SwissProt`), producing `SwissProtRecord` objects whose fields are camelCased (`entryName`, `geneName`, `proteinExistence`, ...). Parse failures are `SwissProtParserError` (a `ValueError`, with the bad `line`).

### PHD, IntelliGenetics and seqXML

- `phd` (PHRED output): the `BEGIN_COMMENT` fields become `annotations` (absent ones are `null`); `phred_quality` and, when every site has one, `peak_location` become per-letter annotations. `PhdWriter` writes them back.
- `ig`: IntelliGenetics/MASE files; comment lines go to `annotations["comment"]`.
- `seqxml` (versions 0.1 to 0.4): reads and writes. There is no expat in the browser, so a small XML scanner in `seqxml/` produces the same events, and the reader feeds them 1024 bytes at a time exactly as Biopython does, so an error late in a file appears only after the earlier records. Handler errors (`ValueError`, `RuntimeError`, ...) match Biopython. Malformed XML raises `SAXParseException` with expat's own reason and position (see uniprot-xml below).

### Binary formats

All of these take the file's **bytes** (`fs.readFileSync(path)`) and write to a `BytesHandle`.

- `nib`: one sequence per file; the writer is little-endian. `twobit`: names and offsets are read up front and each sequence's bases are decoded on demand (N blocks and soft-masked lower case included); the `Seq` keeps a reference to the bytes, so slicing with a step works like Biopython's, including its `trunc((end - start) / step)` length for steps above one.
- `gck`, `xdna`: sequence, features and topology; `xdna` writes one record, dropping fuzzy features and truncating long text with warnings.
- `abi`: ABIF traces; `annotations["abif_raw"]` holds every tag (a `Map`). The record `name` stays empty, because Python takes it from the file name and we only see bytes. `abi-trim` removes low-quality ends.
- `snapgene`: packets for sequence, notes, features and primers; the XML ones are read with a small DOM. `annotations["date"]` is a JavaScript `Date`.
- `sff`: flowgram reads with optional clipping (`sff-trim` removes clipped regions). The writer builds the Roche-style index and goes back to rewrite the header, so it needs a `BytesHandle`. `readRocheXmlManifest(stream)` returns the XML manifest of an indexed file.
- Corrupt files raise the same `ValueError`, `RuntimeError`, `AssertionError` and `struct.error` (class name `error`, exported as `StructError`) as Biopython. The numpy broadcasting errors from corrupt twoBit headers carry numpy's wording.
- As with seqXML, a malformed-XML error in `snapgene` (`ExpatError`) carries expat's own reason and position.

### Alignment formats

Alignment files are read and written through `SeqIO` as streams of records, exactly as Biopython does through `Bio.AlignIO`: `parse(text, "clustal")` yields the records of each alignment in turn, and `write(records, out, "clustal")` writes the records as one alignment (equal lengths required). The underlying readers and writers (`ClustalIterator`, `PhylipWriter`, `StockholmIterator`, ...) are exported too, and produce `MultipleSeqAlignment` objects from `@biolibs/align`; `alignment.format("clustal")` renders one.

- **Not yet:** `MafIndex` (an SQLite index) is not ported.
- **nexus:** built on `@biolibs/nexus` (a port of `Bio.Nexus`, see [nexus.md](nexus.md)). A file holds one alignment; `NexusWriter.writeAlignment(alignment, interleave)` interleaves by default only above 1000 columns, and every record needs a `molecule_type` annotation (all DNA, all RNA or all protein). `StopIteration` escaping Biopython's reader (a matrix shorter than its `ntax`) surfaces as the `RuntimeError` Python's generator machinery turns it into.
- **Mauve quirk:** Biopython keeps the list of sequence ids in a class attribute, so ids from one file show up as all-gap rows in the next. `MauveIterator.sharedIds` reproduces that; `MauveIterator.resetSharedState()` clears it.
- **Clustal:** a file that ends right after its header makes Biopython loop forever; we throw `RuntimeError` instead.
- **fasta-m10:** the error for query and match of different lengths names `handle.name` in Python, which a text stream does not have, so it surfaces as a `TypeError` here too.

- **pdb-seqres:** chain sequences from the `SEQRES` header; `DBREF`, `DBREF1`/`DBREF2` give the id, description and `dbxrefs`. Residue names map through `Bio.Data.PDBData` (generated into `pdb/pdb-data.ts`); unknown residues become `X`.
- **cif-seqres:** the same for mmCIF: chains from `_pdbx_poly_seq_scheme`, cross-references from `_struct_ref_seq` and `_struct_ref` (a `_struct_ref_seq` row naming a missing `_struct_ref` id raises `KeyError`).
- **pdb-atom, cif-atom:** one record per chain of the first model, taken from the atoms through `@biolibs/pdb` (`PDBParser`, `MMCIFParser`). Non-amino-acid residues are dropped, numbering gaps become `X` runs, and an out-of-order run after a gap ends the chain with a warning. Records get `molecule_type`, `model`, `chain`, `start`, `end` annotations; `pdb-atom` also copies the PDB header into them (nested dictionaries as `Map`s) and names records `????:<chain>` with a warning when there is no `HEADER` line (`cif-atom` warns the same way when the id is unknown). `pdb-atom` parses the whole file in the constructor; `cif-atom` builds records lazily.
- **gfa1, gfa2:** segment (`S`) lines only. `*` sequences become undefined sequences when an `LN` tag gives a length. The `SH` checksum uses a built-in SHA-256, so no `crypto` is needed. Malformed or mistyped optional fields warn as in Biopython.
- **uniprot-xml:** reads bytes through an `ElementTree`-style pull parser (`uniprot/etree.ts`) that mimics `iterparse` (16 KiB chunks, so a late error is raised only after the earlier entries are returned). `new UniprotIterator(bytes, null, true)` keeps each comment's XML under `comment_<type>_xml` (bytes, as `ElementTree.tostring` writes them). The scanner reports expat's own reason and position for every one of its reasons: an unclosed token at the start of the token, a mismatched end tag at its name, a bad XML declaration at the offending pseudo-attribute (or at column 5 when it is empty), a duplicate attribute at the attribute's name, an unbound prefix at the start of the tag that uses it, a second XML declaration at its `<?`. The three readers word the position as their Python counterparts do: `xml.sax` puts it in front (`<unknown>:2:9: reason`), ElementTree and pyexpat behind (`reason: line 2, column 9`).

Outside the document element, which of "not well-formed (invalid token)", "syntax error", "junk after document element" and "unclosed token" expat gives — and the column it points at — follows only from the state of its own tokenizer, so `seqxml/prolog-token.ts` is that tokenizer. Its rules were measured against expat rather than read off the C source, which is why they look arbitrary: a name run ends at whitespace, `>`, `)`, `[`, `,`, `?`, `*`, `+`, `|` or `%` and is then a token in the wrong place, but any other character after it is where expat points instead; `)` looks one character ahead for a content-model quantifier; `[` ends a name run while `(` does not; a single `]` is a token of its own unless another `]` follows. The same input before the document element and after it gets different answers — a name is a syntax error in the prolog and junk in the epilog — and `packages/seqio/test/golden/xmlerr.json` holds 521 cases that pin all of it down, including references in content and in attribute values, documents that simply stop, and bytes that are not valid UTF-8 (where expat points at the first byte it cannot decode). `etree.ts` also exports `Element`, `PullParser` and `serializeUnicode` (`ElementTree.tostring(..., encoding="unicode")`), which `@biolibs/phylo` uses for phyloXML.

The same scanner can be run a step at a time, as `XmlPullScanner` (`seqxml/xml-pull.ts`), for a reader that must act on one part of a document before the next is scanned. `@biolibs/entrez` is that reader: `Bio.Entrez.Parser` loads the DTD a document names, and what the DTD declares has to apply to the elements after it. With `prolog: true` the scanner reports the XML declaration and the document type declaration as events instead of checking the one and skipping the other; `setDtd` then gives it an `XmlDtd` — general entities, which it expands in content and in attribute values, and attribute lists, from which an element takes the defaults it does not give and has its non-`CDATA` values normalised — and `seek` moves it past a declaration its reader has parsed. `namespaceSeparator` makes it refuse the namespace declarations expat refuses. None of this changes a plain `scanXml`, which the formats here go on using; the 2,100 cases that hold the extended scanner to expat are in `packages/entrez/test/golden/expat.json`. Three things did change for every reader, each a place where the scanner was looser than expat: a declaration's keyword is ASCII letters followed by white space (`<!DOCTYPE>` is not a token), `<!` in content must go on to be a comment or a CDATA section and is blamed at the first character that says otherwise, and the XML declaration's pseudo-attributes are checked by a port of expat's `doParseXmlDecl`, which restricts a value to letters, digits, `.`, `-` and `_`.
- **ace:** contig consensus and `phred_quality` (0 at gaps). `parseAce` and `readAce` expose the whole of `Bio.Sequencing.Ace` (reads, tags, footer sorting); `Bio.Sequencing.Phd` is not ported.

`SeqIO.index` works over in-memory contents (there is no file system here, which is also why `index_db`, whose index lives in a SQLite file, is not ported). Every text format it covers in Biopython is covered here, and now SFF too: a binary format has nothing to search for, so the reads come either from the file's own Roche index block — whose offsets are base 255, so that `0xFF` can end an entry of any name length — or, when there is none, from stepping over every read. Biopython falls back silently in that case, since Ion Torrent writes no index, and so does this. A **damaged** index block is handled as Biopython handles it: the complaint becomes a `BiopythonParserWarning` and the walk takes over, except that entries already handed to the caller cannot be taken back, so a block that fails partway through raises `AssertionError("Partially populated index")` instead. Getting that right meant matching Biopython where it is least obvious. It reads the file header three times over (the proxy's constructor, the iteration, and the index search) and a fourth time when it falls back, so a file whose header padding is wrong warns once for each. It decodes the read names, so an invalid byte there is a `UnicodeDecodeError` -- a `ValueError`, which sends it down the same fall-back -- reported with Python's own wording, which `@biolibs/core`'s `pyDecodeUtf8` now produces. Its slow walk asserts that a read header took exactly as many bytes as it said, and prints the raw bytes with its complaint about a malformed one, where the other two readers print only the length. And it checks the end-of-file padding only when the index spared it the walk.

Two of those made `BinaryStream` more faithful as well. A read from beyond the end of the data returns nothing and leaves the position where it was, as Python's does -- a relative seek can put a file's position past its end, and reading there must not bring it back, which is what decides whether a damaged file's reads end on a multiple of 8. And a negative length other than -1 is refused with Python's `read length must be non-negative or -1`; the twobit reader asks for its bytes with `np.fromfile`, where a negative count means "everything left" instead, so it says so explicitly.

## Readers and writers

Every reader is a class (`FastaIterator`, ...) whose instances are iterators; every writer is a class (`FastaWriter`, ...) with `writeRecord`, `writeRecords`, `writeFile` and a static `asString(record)` (Python's `to_string`). `FastaWriter(target, wrap = 60, record2title = null)` takes a custom header function:

```ts
new FastaWriter(out, 80, (rec) => `${rec.id} len=${rec.length}`).writeFile(records);
```

`record.format("fasta")` on a `SeqRecord` now works (`@biolibs/seqio` registers its writers there).

The low-level parsers `simpleFastaParser(lines)` and `fastaTwoLineParser(lines)` yield `[title, sequence]` pairs.

Register your own format with `registerIterator(name, Class)` and `registerWriter(name, Class)`.

## Intentional differences from Python

- Sources are contents, not paths or handles (see above); `parse` takes no `alphabet` (it was removed from Biopython too).
- `read()` and `parse()` iterators have no context-manager protocol; `read()` closes for you, otherwise call `close()`.
- Where Python raises `AttributeError` for a wrong argument type, TypeScript throws `TypeError`.

## Source layout

```
packages/seqio/src/
  api.ts  handles.ts  errors.ts  interfaces.ts  registry.ts  index.ts
  indexing/ bytes.ts  proxies.ts  formats.ts  flat.ts  dict.ts  index.ts
  fasta/   parsers.ts  iterators.ts  writers.ts  index.ts
  fastq/   scores.ts  general-iterator.ts  iterators.ts  qual-iterator.ts  paired.ts  writers.ts  qual-writer.ts  converters.ts  errors.ts  index.ts
  tab/     iterator.ts  writer.ts  index.ts
  pir/     iterator.ts  writer.ts  index.ts
  swiss/   records.ts  text.ts  fields.ts  features.ts  parser.ts  iterator.ts  index.ts
  phd/     parser.ts  iterator.ts  writer.ts  index.ts
  ig/      iterator.ts  index.ts
  seqxml/  xml-types.ts  xml-chars.ts  xml-names.ts  prolog-token.ts  xml-scanner.ts  xml-pull.ts  xml-sax.ts  content-handler.ts  iterator.ts  xml-generator.ts  writer.ts  index.ts
  binary/  struct.ts  ascii.ts
  nib/ twobit/ gck/ xdna/ abi/ snapgene/ sff/ pdb/ gfa/ ace/   (one directory per format)
  range.ts                  ByteSource and its three sources, for reading part of a file; twobit/window.ts reads through one
  uniprot/ etree.ts  tostring.ts  util.ts  errors.ts  comments.ts  references.ts  features.ts  entry.ts  iterator.ts  index.ts
  alignio/ interfaces.ts  bridge.ts  phylip.ts  clustal.ts  stockholm.ts  msf.ts  emboss.ts  fasta-m10.ts  mauve.ts  maf.ts  nexus.ts  index.ts
  insdc/   text.ts  cleaner.ts  consumer.ts  scanner.ts  genbank-scanner.ts  embl-scanner.ts  iterators.ts
           insdc-string.ts  writer-base.ts  genbank-writer.ts  embl-writer.ts  converters.ts  index.ts
```
Each format family lives in its own directory and registers itself with `registry.ts`.
