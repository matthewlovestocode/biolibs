# @biolibs/medline

A TypeScript port of Biopython's `Bio.Medline`: the tagged text PubMed exports as MEDLINE. **Both items** are at parity, verified against Biopython 1.88 on **844 recorded inputs**, each through `parse` and `read`.

```ts
import { parse } from "@biolibs/medline";

for (const record of parse(text)) {           // Python: Medline.parse(handle)
  record.get("PMID");                          // a string
  record.get("AU");                            // a list of strings
}
```

## How it is checked

`reference/golden/gen_medline_cases.py` gives Biopython four hand-written files — one record, several records, and the same with `\r\n` and `\r` line ends — and about eight hundred edited copies: a line dropped, repeated, replaced by one from a list of awkward lines, or cut short, or a character changed. The same texts are also given as lists of lines, with and without their line ends. What is recorded is every record `parse` yielded before it finished or raised, the exception, and what `read` returned.

## How it works

- `lines.ts` turns a string into the lines Python would read from a text file (universal newlines), and passes any other iterable through as lines already.
- `parse.ts` is Biopython's loop: a line starting with six spaces continues the current key; any other non-blank line starts a value under its first four characters; a blank line ends the record. When a record ends, the fields in `TEXT_KEYS` are joined with spaces and the rest stay lists.
- `record.ts` has `Record`, a `Map`, and `TEXT_KEYS`.

Two details are Biopython's and are kept because the cases record them. A continuation of `MH` or `AD` is appended to the last entry with its separating space, where a continuation of anything else becomes a new entry. And the loop that joins a finished record's fields reuses the variable holding the current key, so a continuation line straight after a blank line raises `KeyError` naming the previous record's last key.

## Not covered

Nothing in `Bio.Medline` is left out. Fetching records is [`@biolibs/entrez`](entrez.md)'s job.
