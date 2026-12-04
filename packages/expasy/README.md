# @biolibs/expasy

The flat files of four ExPASy databases — ENZYME, PROSITE, the PROSITE documentation and Cellosaurus —
read the way Biopython's `Bio.ExPASy` reads them.

- **`Enzyme`** — `enzyme.dat`, the nomenclature of EC numbers
- **`Prosite`** — `prosite.dat`: patterns, matrices and rules, with their numerical results and Swiss-Prot hits
- **`Prodoc`** — `prosite.doc`: the documentation entries, with their references
- **`cellosaurus`** — `cellosaurus.txt`: cell lines
- **The same answers for a damaged file** — including the errors, with Biopython's messages
- **One dependency**, `@biolibs/core`; nothing from Node or the browser

Each is a module with a `parse`, which gives every record of a file one at a time, a `read`, for a file that
holds exactly one, and a `Record`.

## What is verified

A generator gives the real Biopython hand-written files in each database's layout, whole and with a line
dropped, repeated, replaced or cut short, or a character changed. Every record `parse` gave before it
finished or failed, and what `read` made of the same file, are recorded — exception type *and* message, and
for the two dictionary records their `str()` and `repr()` — and the tests replay them.

| Upstream module | Items at parity | Checklist |
|---|---|---|
| `Bio.ExPASy.Enzyme` | **5 / 5** | [Bio.ExPASy.Enzyme.md](../../docs/parity/Bio.ExPASy.Enzyme.md) |
| `Bio.ExPASy.Prosite` | **3 / 3** | [Bio.ExPASy.Prosite.md](../../docs/parity/Bio.ExPASy.Prosite.md) |
| `Bio.ExPASy.Prodoc` | **4 / 4** | [Bio.ExPASy.Prodoc.md](../../docs/parity/Bio.ExPASy.Prodoc.md) |
| `Bio.ExPASy.cellosaurus` | **5 / 5** | [Bio.ExPASy.cellosaurus.md](../../docs/parity/Bio.ExPASy.cellosaurus.md) |

Against Biopython 1.88, each file through both `parse` and `read`:

| Files | Parser |
|---|---|
| 605 | `Enzyme` |
| 872 | `Prosite` |
| 686 | `Prodoc` |
| 551 | `cellosaurus` |

The files are written for the generator; none is a copy of a database release.

## Install

```sh
npm install @biolibs/expasy
```

## ENZYME

```ts
import { Enzyme } from "@biolibs/expasy";

const text = [
  "ID   1.1.1.1",
  "DE   alcohol dehydrogenase.",
  "AN   aldehyde reductase.",
  "CA   an alcohol + NAD(+) = an aldehyde + NADH.",
  "PR   PROSITE; PDOC00058;",
  "DR   P07327, ADH1A_HUMAN;  P28469, ADH1A_MACMU;",
  "//",
  "",
].join("\n");

const record = Enzyme.read(text)!;
record.get("ID");                       // "1.1.1.1"
record.get("AN");                       // ["aldehyde reductase."]
record.get("PR");                       // ["PDOC00058"]
record.get("DR");                       // [["P07327", "ADH1A_HUMAN"], ["P28469", "ADH1A_MACMU"]]
record.repr();                          // "Record (1.1.1.1, alcohol dehydrogenase.)"
```

The record is a `Map` with a key for each line code — `ID`, `DE`, `AN`, `CA`, `CF`, `CC`, `PR`, `DR` —
all present from the start.

## PROSITE

```ts
import { Prosite } from "@biolibs/expasy";

const text = [
  "ID   ADH_ZINC; PATTERN.",
  "AC   PS00059;",
  "DT   01-APR-1990 CREATED; 01-DEC-2004 DATA UPDATE; 12-OCT-2022 INFO UPDATE.",
  "DE   Zinc-containing alcohol dehydrogenases signature.",
  "PA   G-H-E-x-{EL}-G-{AP}-x(4)-[GA]-x(2)-[IVSAC].",
  "NR   /RELEASE=49.3,212425;",
  "NR   /TOTAL=233(233); /POSITIVE=228(228); /FALSE_NEG=20;",
  "CC   /TAXO-RANGE=A?EP?; /MAX-REPEAT=1;",
  "DR   P07327, ADH1A_HUMAN, T; Q07288, ADH_FRAAN  , F;",
  "DO   PDOC00058;",
  "//",
  "",
].join("\n");

const [record] = [...Prosite.parse(text)];
record.name;                            // "ADH_ZINC"
record.type;                            // "PATTERN"
record.accession;                       // "PS00059"
record.created;                         // "01-APR-1990"
record.pattern;                         // "G-H-E-x-{EL}-G-{AP}-x(4)-[GA]-x(2)-[IVSAC]."
record.nrSpSeqs;                        // 212425
record.nrTotal;                         // [233, 233]
record.nrFalseNeg;                      // 20
record.ccTaxoRange;                     // "A?EP?"
record.drPositive;                      // [["P07327", "ADH1A_HUMAN"]]
record.drFalsePos;                      // [["Q07288", "ADH_FRAAN"]]
record.pdoc;                            // "PDOC00058"
```

## Prodoc

```ts
import { Prodoc } from "@biolibs/expasy";

const text = [
  "{PDOC00100}",
  "{PS00107; PROTEIN_KINASE_ATP}",
  "{BEGIN}",
  "Protein kinases signatures.",
  "",
  "[ 1] Hanks S.K., Hunter T.",
  '     "Protein kinases 6."',
  "     FASEB J. 9:576-596(1995).",
  "{END}",
  "",
].join("\n");

const record = Prodoc.read(text)!;
record.accession;                       // "PDOC00100"
record.prositeRefs;                     // [["PS00107", "PROTEIN_KINASE_ATP"]]
record.text;                            // "Protein kinases signatures.\n\n"
record.references[0].number;            // "1"
record.references[0].authors;           // "Hanks S.K., Hunter T."
record.references[0].citation;          // '"Protein kinases 6."\nFASEB J. 9:576-596(1995).'
```

## Cellosaurus

```ts
import { cellosaurus } from "@biolibs/expasy";

const text = [
  "ID   HeLa",
  "AC   CVCL_0030",
  "DR   Wikidata; Q847482",
  "OX   NCBI_TaxID=9606; ! Homo sapiens",
  "CA   Cancer cell line",
  "//",
  "",
].join("\n");

const record = cellosaurus.read(text)!;
record.get("ID");                       // "HeLa"
record.get("DR");                       // [["Wikidata", "Q847482"]]
record.get("OX");                       // ["NCBI_TaxID=9606; ! Homo sapiens"]
record.repr();                          // "Record (HeLa, CVCL_0030)"
```

## From Python

| Biopython | Here |
|---|---|
| `from Bio.ExPASy import Enzyme` | `import { Enzyme } from "@biolibs/expasy"` |
| `Enzyme.parse(handle)`, `Enzyme.read(handle)` | `Enzyme.parse(text)`, `Enzyme.read(text)` |
| `record["ID"]` on an ENZYME or Cellosaurus record | `record.get("ID")` |
| `str(record)`, `repr(record)` | `record.toString()`, `record.repr()` |
| `record.prosite_refs`, `record.nr_total`, `record.dr_positive` | `record.prositeRefs`, `record.nrTotal`, `record.drPositive` |
| a tuple such as `(233, 233)` | an array, `[233, 233]` |
| `None` from `read` on a file with no record | `null` |
| a bare `Exception` | `PyException` |

A file is given as its text. Line ends are read as Python reads a text file.

## Where this differs from Biopython

- **Not ported:** the functions of `Bio.ExPASy` itself (`get_prodoc_entry`, `get_prosite_entry`,
  `get_prosite_raw`, `get_sprot_raw`), which fetch from the ExPASy servers, and `Bio.ExPASy.ScanProsite`,
  which runs a scan there and reads its XML.
- **Attribute names are camelCase.** Dictionary keys — the line codes — are unchanged.
- **A PROSITE comment qualifier that Biopython sets only when the file gives it** (`cc_matrix_type`,
  `cc_scaling_db`, `cc_author`, `cc_ft_key`, `cc_ft_desc`, `cc_version`) is `undefined` until then, where
  Python has no attribute at all.
- **Python's `AttributeError` and `TypeError`** — raised when a file's first line belongs inside a record —
  are both a JavaScript `TypeError` here, and their text is not Python's.
- **Quirks are kept.** `read` returns `null`, not an error, for a file with no record; a PROSITE entry the
  file ends in the middle of is dropped silently; text after a Prodoc entry's references is not kept.

## License

MIT. Ported from [Biopython](https://biopython.org), which is under the Biopython License Agreement and the
BSD 3-Clause License.
