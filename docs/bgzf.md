# @biolibs/bgzf

A TypeScript port of Biopython's `Bio.bgzf`: BGZF, the blocked gzip of BAM, tabix and `bgzip` files. **All 27 items** are at parity, verified against Biopython 1.88 with **6,486 recorded readers** (13,391 steps), **5,867 block listings**, **155 writers** (1,528 steps), 267 virtual-offset cases and 36 round trips. See [the checklist](parity/Bio.bgzf.md), and [the package README](../packages/bgzf/README.md) for the API with worked examples.

```ts
import { BgzfReader, BgzfWriter, bgzfBlocks } from "@biolibs/bgzf";

const writer = new BgzfWriter();                 // Python: BgzfWriter(fileobj=handle)
writer.write(">seq1\nACGT\n");
const second = writer.tell();                    // a virtual offset
writer.write(">seq2\nTTGA\n");
writer.close();

const reader = new BgzfReader(writer.getvalue()); // Python: BgzfReader(fileobj=handle, mode="r")
reader.seek(second);
reader.readline();                               // ">seq2\n"
[...bgzfBlocks(writer.getvalue())];              // [[0, 48, 0, 22], [48, 28, 22, 0]]
```

## How it is checked

`reference/golden/gen_bgzf_cases.py` has Biopython write files at every level, read them whole and at random, list their blocks, and read about six thousand files that are cut short or have a byte changed or removed. A case is a list of steps against one reader or writer; each step's result or exception (type and message) and the `tell()` after it are recorded. The writer cases also record the file left at the end, so the port's output is compared with Biopython's byte for byte.

Two things underneath had to be exact for that:

- **Writing.** `core`'s compressor is zlib's own algorithm, so levels 1 to 9 come out the same. Level 0 does not go through it: zlib splits stored blocks by how the data arrives, and Biopython hands it a block and then asks it to finish, which gives a split `zlib.compress` does not give. `writer.ts` reproduces that split.
- **Reading damaged files.** Biopython decompresses each block with `zlib.decompressobj(-15)`, which returns what it has when the data stops early, ignores what follows the stream, and raises only for data that cannot be DEFLATE. `core` gained `inflateRawPartial` for this, and its table-building now refuses what zlib refuses, in zlib's words (`gen_inflate_cases.py`, 12,349 cases).

## From Python

- **Bytes, not file names.** A file is a `Uint8Array`, or a `BytesIO` (Python's `io.BytesIO`, as far as BGZF uses one) when where the handle stands matters. A writer's `getvalue()` returns the file.
- **`__next__`** is `nextLine()`; **`with`** has no counterpart, so call `close()`.
- **Virtual offsets are numbers**, exact to 2**53: `makeVirtualOffset` throws `OverflowError` for a block starting 2**37 bytes or more into a file, where Biopython allows 2**48.
- **A negative read of a handle is "everything"**, as with `BytesIO`; a real file in Python refuses one. Only a block whose stated size is smaller than its own header gets there.
- **One zlib message differs on a Mac**: Apple's zlib says "invalid literal/length/distance code" where stock zlib, and the port, name which of the two it was. The replay allows for it.

## Where it is used

`index` in `searchio` and `seqio` reads a BGZF file through `BgzfReader`, as Biopython's `index` does: 1,589 and 377 of their recorded cases are BGZF or gzip files.
