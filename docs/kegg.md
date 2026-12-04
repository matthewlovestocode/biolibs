# @biolibs/kegg

A TypeScript port of the three flat-file modules in Biopython's `Bio.KEGG`: `Compound`, `Enzyme` and `Gene`. **All 10 items** are at parity, verified against Biopython 1.88 on **1,930 recorded files** and **783 records built directly**.

```ts
import { Enzyme } from "@biolibs/kegg";

for (const record of Enzyme.parse(text)) {    // Python: Enzyme.parse(handle)
  record.entry;                                // "1.1.1.1"
  record.toString();                           // Python: str(record)
}
```

## How it is checked

`reference/golden/gen_kegg_cases.py` gives Biopython a hand-written file of each kind and several hundred edited copies. Every record `parse` yielded before it finished or raised is recorded attribute by attribute and as the text `str()` gives, with the exception if there was one; for enzymes, what `read` made of the file as well.

`str()` wraps long values, and files rarely have values long enough to exercise that, so 261 records of each kind are also built directly with values chosen for it: just under, at and over the width; breakable at spaces, only at hyphens, at ` + ` and ` = `, or nowhere; with line breaks inside them; with leading and trailing spaces.

## How it works

- `py.ts` has the Python behaviour the parsers lean on: lines with universal newlines, the unpacking errors, `split(None, n)`, `splitlines()`.
- `compound.ts`, `enzyme.ts` and `gene.ts` are Biopython's loops: the first twelve characters of a line are its keyword, or blank to continue the last one, and `///` yields the record.
- `wrap.ts` is `_wrap_kegg` and `_write_kegg`. A wrap rule is an indent for continuation lines and a list of places a line may be broken, tried in order.

## Where Biopython's wrapping does not end

`_wrap_kegg` breaks a line at the last place a rule allows within the width and starts the remainder with the rule's indent. If what follows the indent has nowhere to break within the width, the only break found is in the indent itself, the remainder is the same line again, and the loop never ends. A pathway name with one long unbroken word is enough.

The generator stops a `str()` that has not returned in a quarter of a second and records it as never finishing: 131 of the 783 built records. The port detects the repeat and throws `RuntimeError`, and the replay checks it does so for exactly those records.

## Not covered

- `Bio.KEGG.REST`, which asks the KEGG server.
- `Bio.KEGG.KGML`, the pathway maps in XML and their object model.
- `Bio.KEGG.Map`, which builds `Bio.Pathway` reactions; `Bio.Pathway` is not ported.
