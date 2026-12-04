# @biolibs/kegg

KEGG's flat-file entries for compounds, enzymes and genes, read and written back the way Biopython's
`Bio.KEGG` reads and writes them.

A KEGG entry is text whose lines start with a keyword in a field twelve characters wide; a line that starts
with twelve spaces continues the keyword above it, and `///` ends the entry.

- **`Compound`**, **`Enzyme`**, **`Gene`** — each a module with a `parse` and a `Record`; `Enzyme` also has `read`
- **`record.toString()`** writes an entry back in KEGG's layout, wrapped to 80 columns by Biopython's rules
- **The same answers for a damaged file** — including the errors, with Biopython's messages
- **One dependency**, `@biolibs/core`; nothing from Node or the browser

## What is verified

A generator gives the real Biopython hand-written files in KEGG's layout, whole and with a line dropped,
repeated, replaced or cut short, or a character changed. Every record `parse` gave before it finished or
failed is recorded field by field and as the text `str()` writes, with the exception type *and* message if
there was one. Records are also built directly, with values chosen to need wrapping in each way the rules
allow, and their text recorded. The tests replay all of it.

| Upstream module | Items at parity | Checklist |
|---|---|---|
| `Bio.KEGG.Compound` | **3 / 3** | [Bio.KEGG.Compound.md](../../docs/parity/Bio.KEGG.Compound.md) |
| `Bio.KEGG.Enzyme` | **4 / 4** | [Bio.KEGG.Enzyme.md](../../docs/parity/Bio.KEGG.Enzyme.md) |
| `Bio.KEGG.Gene` | **3 / 3** | [Bio.KEGG.Gene.md](../../docs/parity/Bio.KEGG.Gene.md) |

Against Biopython 1.88:

| Files parsed | Records built and written | Parser |
|---|---|---|
| 560 | 261 | `Compound` |
| 810 | 261 | `Enzyme` |
| 560 | 261 | `Gene` |

The files are written for the generator; none is a copy of a KEGG entry.

## Install

```sh
npm install @biolibs/kegg
```

## Reading and writing

```ts
import { Enzyme } from "@biolibs/kegg";

const text = [
  "ENTRY       EC 1.1.1.1                  Enzyme",
  "NAME        alcohol dehydrogenase;",
  "            ADH",
  "CLASS       Oxidoreductases",
  "GENES       HSA: 124(ADH1A) 125(ADH1B)",
  "///",
  "",
].join("\n");

const record = Enzyme.read(text);
record.entry;                           // "1.1.1.1"
record.name;                            // ["alcohol dehydrogenase", "ADH"]
record.classname;                       // ["Oxidoreductases"]
record.genes;                           // [["HSA", ["124", "125"]]]

record.toString();
// ENTRY       EC 1.1.1.1
// NAME        alcohol dehydrogenase
//             ADH
// CLASS       Oxidoreductases
// GENES       HSA: 124 125
// ///

[...Enzyme.parse(text + text)].length;  // 2
```

`parse` is a generator, as Biopython's is: a fault in the third entry is raised when the third is asked
for, after the first two have been given.

What comes back is what Biopython keeps, which is not everything in the file: the names in brackets after
gene identifiers are dropped, and keywords the parser does not know are passed over.

## From Python

| Biopython | Here |
|---|---|
| `from Bio.KEGG import Enzyme` | `import { Enzyme } from "@biolibs/kegg"` |
| `Enzyme.parse(handle)`, `Enzyme.read(handle)` | `Enzyme.parse(text)`, `Enzyme.read(text)` |
| `Compound.parse(handle)`, `Gene.parse(handle)` | `Compound.parse(text)`, `Gene.parse(text)` |
| `str(record)` | `record.toString()` |
| a tuple such as `("PATH", "map00010", "Glycolysis")` | an array |

A file is given as its text. Line ends are read as Python reads a text file.

## Where this differs from Biopython

- **Not ported:** `Bio.KEGG.REST`, which asks the KEGG server; `Bio.KEGG.KGML`, the pathway maps in XML; and
  `Bio.KEGG.Map`, which builds `Bio.Pathway` reactions.
- **Writing a value that Biopython never finishes.** Biopython's wrapping loops for ever when a continuation
  line is indented and what follows the indent has nowhere to break — a long unbroken word in a pathway name,
  say. `toString()` throws a `RuntimeError` there. 131 of the 783 built records are such cases, and the
  tests check that the port raises for exactly those.
- **Quirks are kept.** An entry the file ends in the middle of is not given; a file whose first line is a
  continuation fails with Python's `UnboundLocalError`; `Gene.Record`'s text has only the entry, the names
  and the database links, as Biopython's does.

## License

MIT. Ported from [Biopython](https://biopython.org), which is under the Biopython License Agreement and the
BSD 3-Clause License.
