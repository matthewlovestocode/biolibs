# @biolibs/expasy

A TypeScript port of the four flat-file parsers in Biopython's `Bio.ExPASy`: `Enzyme`, `Prosite`, `Prodoc` and `cellosaurus`. **All 17 items** are at parity, verified against Biopython 1.88 on **2,714 recorded files** (605 ENZYME, 872 PROSITE, 686 Prodoc, 551 Cellosaurus), each through `parse` and `read`.

```ts
import { Enzyme, Prosite } from "@biolibs/expasy";

for (const record of Enzyme.parse(enzymeDat)) record.get("DE");   // Python: Enzyme.parse(handle)
const entry = Prosite.read(oneEntry);                              // Python: Prosite.read(handle)
entry?.pattern;
```

## How it is checked

`reference/golden/gen_expasy_cases.py` gives Biopython a hand-written file in each database's layout and several hundred edited copies of it: a line dropped, repeated, replaced by one from a list of lines chosen to reach each branch of the parser, or cut short, or a character changed. What is recorded is every record `parse` yielded before it finished or raised, the exception, what `read` returned or raised, and for the ENZYME and Cellosaurus records their `str()` and `repr()`.

The parsers have many unguarded assumptions, and the cases reach them: a `DR` line with the wrong number of fields is Python's unpacking error, a line before the first `ID` is a `TypeError` or `AttributeError` on `None`, a short reference line in Prodoc is an `IndexError`. The port raises the same type with the same message, except that `AttributeError` and `TypeError` are both a JavaScript `TypeError` and their text is not compared.

## How it works

- `py.ts` has `TextHandle`, which stands for Python's text file: iterating it gives lines with universal newlines, and `read()` or `readline()` afterwards gives what the loop left, which is how `read` detects a second record. It also has `unpack`, which words Python's two unpacking errors — differently for a list and for a generator, since Python cannot count the items of a generator it stopped reading.
- `enzyme.ts` and `cellosaurus.ts` build `Map` records with every key present from the start. Cellosaurus cross-references are `PyTuple`s so that `toString()` prints them as Python does.
- `prosite.ts` builds a `Record` with a field for each kind of line; the order in which Biopython evaluates a line decides which error a bad line gives, and is followed.
- `prodoc.ts` switches between reading text, references and the copyright notice as Biopython does, by replacing the function that reads the next line.

`@biolibs/core`'s `pyRepr` now escapes non-printable characters as Python's `repr` does (a no-break space is `\xa0`), since PROSITE's error messages quote the offending line with `repr` and `int()`'s quote the text.

## Not covered

- `Bio.ExPASy`'s own functions — `get_prodoc_entry`, `get_prosite_entry`, `get_prosite_raw`, `get_sprot_raw` — which fetch from the ExPASy servers.
- `Bio.ExPASy.ScanProsite`: `scan`, which runs a scan on the server, and `read`, which parses its XML.
