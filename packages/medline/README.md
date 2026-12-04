# @biolibs/medline

Medline records — the tagged text PubMed exports when you choose the MEDLINE format — read the way
Biopython's `Bio.Medline` reads them.

Each line of a record is a mnemonic of up to four letters, a dash and a value; a line indented by six
spaces continues the one before; a blank line ends the record.

- **`parse`** gives every record of a file, one at a time; **`read`** gives the first
- **A record is a `Map`** from mnemonic to a string, or to a list of strings for anything that can repeat
- **The same answers for a damaged file** — including the errors, with Biopython's messages
- **One dependency**, `@biolibs/core`; nothing from Node or the browser

Nothing here fetches from PubMed. [`@biolibs/entrez`](../entrez) does that: `efetch` with
`rettype: "medline"` returns text this package reads.

## What is verified

A generator gives the real Biopython hand-written records, whole and with a line dropped, repeated, replaced
or cut short, or a character changed, as a file and as a list of lines. Every record `parse` gave before it
finished or failed, and what `read` gave, are recorded — exception type *and* message — and the tests replay
them.

| Upstream module | Items at parity | Checklist |
|---|---|---|
| `Bio.Medline` | **2 / 2** | [Bio.Medline.md](../../docs/parity/Bio.Medline.md) |

Against Biopython 1.88: **844 inputs**, each through both `parse` and `read`.

## Install

```sh
npm install @biolibs/medline
```

## Reading

```ts
import { parse, read } from "@biolibs/medline";

const text = [
  "PMID- 12230038",
  "TI  - The Bio* toolkits--a brief",
  "      overview.",
  "AU  - Mangalam H",
  "AU  - Stajich J",
  "MH  - Computational",
  "      Biology",
  "",
  "PMID- 16403221",
  "TI  - A high level interface to SCOP and ASTRAL.",
  "",
].join("\n");

const record = read(text);              // the first record
record.get("PMID");                     // "12230038"
record.get("TI");                       // "The Bio* toolkits--a brief overview."
record.get("AU");                       // ["Mangalam H", "Stajich J"]
record.get("MH");                       // ["Computational Biology"]
[...record.keys()];                     // ["PMID", "TI", "AU", "MH"]

[...parse(text)].map((r) => r.get("PMID"));   // ["12230038", "16403221"]
```

`parse` is a generator, as Biopython's is: a fault in the third record is raised when the third is asked
for, after the first two have been given.

Which mnemonics hold one string and which a list is fixed by `TEXT_KEYS`, Biopython's list of the fields
that occur once: a title is a string even if it ran over three lines, and an author is a list even if there
is only one.

## From Python

| Biopython | Here |
|---|---|
| `Medline.parse(handle)` | `parse(text)` |
| `Medline.read(handle)` | `read(text)` |
| `Medline.parse(list_of_lines)` | `parse(lines)` — any iterable of strings |
| `record["TI"]`, `record.get("TI")` | `record.get("TI")` |
| `"TI" in record` | `record.has("TI")` |
| `KeyError`, `StopIteration` | `KeyError` from `@biolibs/core`, `StopIteration` from here |

A file is given as its text. Line ends are read as Python reads a text file: `\r\n` and a lone `\r` both
count as `\n`. Lines given as a list are taken as they are.

## Where this differs from Biopython

- **A record is a `Map`, not a dictionary subclass**, so it is read with `get` and `has`.
- **`read` on an empty input** throws `StopIteration`, which is what Python's `next()` raises there and
  Biopython lets out.
- **Quirks are kept.** A continuation line that follows a blank line is filed under whichever key the record
  before it ended on, and fails with a `KeyError` naming that key, exactly as in Biopython.

## License

MIT. Ported from [Biopython](https://biopython.org), which is under the Biopython License Agreement and the
BSD 3-Clause License.
