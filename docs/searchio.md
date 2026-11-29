# `@biolibs/searchio`

A TypeScript port of Biopython's `Bio.SearchIO`, in stages. **The object model is ported**: `QueryResult`,
`Hit`, `HSP` and `HSPFragment`, **137 of 144 items** at parity ([checklist](parity/Bio.SearchIO.md)), verified
against Biopython 1.88 by **453 recorded programs of 31,962 steps**. The seven functions — `parse`, `read`,
`write`, `convert`, `to_dict`, `index`, `index_db` — and the nineteen formats behind them are not ported yet.

See [the package README](../packages/searchio/README.md) for the model, the mapping from Python, and where the
claim stops.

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

## Source layout

```
packages/searchio/src/
  model/
    query.ts      QueryResult
    hit.ts        Hit
    hsp.ts        HSP
    fragment.ts   HSPFragment, BaseHSP
    base.ts       BaseSearchObject, getattrStr, sliceList, sortedBy, deepCopy
```
