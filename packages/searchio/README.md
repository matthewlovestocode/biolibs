# @biolibs/searchio

Sequence search results from any tool, in one model: a port of Biopython's `Bio.SearchIO`.

BLAST, HMMER, BLAT, Exonerate and the rest each write what they found in a format of their own, and each
means much the same thing by it: a query, the database sequences it resembled, and for each of those the
regions that matched. `Bio.SearchIO` reads them all into four classes, so that code written for one
tool's output works on another's.

**This is the first stage of the port.** The four classes are here, and verified. The readers and
writers for the individual formats are not ported yet, so for now the objects are built by hand, or by
other code. To read BLAST's XML today, use [`@biolibs/blast`](../blast).

## The model

```
QueryResult     one query's results
  Hit           one database sequence
    HSP         one match: the tool's statistics for it
      HSPFragment   one unbroken stretch of alignment: the sequences and the coordinates
```

```ts
import { HSP, HSPFragment, Hit, QueryResult } from "@biolibs/searchio";

const fragment = new HSPFragment("gi|123|", "query1", "ACGT-ACGT", "ACGTTACGT");
fragment.hitStart = 10;
fragment.hitEnd = 18;

const hsp = new HSP([fragment]);
hsp.evalue = 1.5e-22;                    // a statistic, attached as a reader would attach it
hsp.bitscore = 98.4;

const qresult = new QueryResult([new Hit([hsp])]);

qresult.id;                              // "query1" — taken from the fragment, through the HSP and the hit
qresult.get(0).id;                       // "gi|123|"
qresult.get("gi|123|").get(0).alnSpan;   // 9
qresult.toString();                      // what Python's print() gives
```

- **Kept in step.** A hit knows its id and the query's, and so does every HSP and fragment under it.
  Set one at the top and it is set all the way down, sequences' records included.
- **A list and a dictionary.** `qresult.get(0)` is the first hit; `qresult.get("gi|123|")` is the hit
  with that id, or with that among its other ids.
- **One fragment or several.** `hsp.hit`, `hsp.hitStrand` and the rest answer for an HSP's only
  fragment and refuse when there are several; `hsp.hitAll`, `hsp.hitStrandAll` answer for all of them.
  `hsp.hitStart` and `hsp.hitEnd` are the smallest start and the largest end.
- **Whatever the tool said.** A reader attaches what its format has — `evalue`, `bitscore`, `seqLen` —
  as plain properties, and they are carried along when an object is sliced, filtered or sorted.

## From Python

Names are the same, in camel case. What Python does with brackets and built-ins is done with methods.

| Python | TypeScript |
|---|---|
| `hsp.hit_start`, `hit.query_id`, `qresult.hit_keys`, `hsp.aln_span` | `hsp.hitStart`, `hit.queryId`, `qresult.hitKeys`, `hsp.alnSpan` |
| `x[0]`, `x["id"]`, `x[1:3]` | `x.get(0)`, `x.get("id")`, `x.get({ start: 1, stop: 3 })` |
| `x[0] = y`, `del x[0]` | `x.set(0, y)`, `x.delete(0)` |
| `len(x)`, `y in x`, `for y in x` | `x.length`, `x.has(y)`, `for (const y of x)` |
| `str(x)`, `repr(x)` | `x.toString()`, `x.repr()` |
| `qresult.hit_filter(f)`, `hsp_filter`, `hit_map`, `hsp_map` | `qresult.hitFilter(f)`, `hspFilter`, `hitMap`, `hspMap` |
| `qresult.sort(key=f, reverse=True, in_place=False)` | `qresult.sort(f, true, false)` |
| `qresult.pop("id", default)` | `qresult.pop("id", fallback)` |
| `hsp.evalue` on an HSP that has none: `AttributeError` | `undefined` |

## What is verified

`reference/golden/gen_searchio_model_cases.py` runs short programs against the real Biopython — make
these objects, do these things to them — and records what it answered after every step: a value, or an
exception with its message, and any warning. The tests run the same programs, step for step.

| Upstream module | Items at parity | Checklist |
|---|---|---|
| `Bio.SearchIO` | **137 / 144** | [Bio.SearchIO.md](../../docs/parity/Bio.SearchIO.md) |

**453 programs, 31,962 steps** against Biopython 1.88. Fifty-three are written by hand, one for each
thing the classes do; four hundred are random, because the rules interact.

Where the claim stops:

- **The seven functions are not ported**: `parse`, `read`, `write`, `convert`, `to_dict`, `index` and
  `index_db`, and with them every format. They are the seven unticked items.
- **`QueryResult.absorb` is not run on a hit the result already holds.** In Biopython that never
  returns: it appends the hit's HSPs to the list it is walking. The port does the same, and neither is tested.

Oddities that are Biopython's and are kept:

- A slice of a `QueryResult` shares the original's table of alternative ids, so `has` can say yes to an
  id whose hit the slice does not hold.
- Replacing a fragment in an HSP with one for another hit raises `AttributeError`, not `ValueError`:
  the message it means to give refers to an attribute an HSP does not have.

## Install

```bash
npm install @biolibs/searchio
```

ESM only, Node 20 or later, TypeScript declarations included.

## License

MIT — see [LICENSE](LICENSE).
