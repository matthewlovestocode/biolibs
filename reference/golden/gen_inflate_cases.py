"""Golden cases for decompressing DEFLATE data that is cut short or wrong -> packages/core/test/golden/inflate-partial.json

Not a Biopython parity item: `Bio.bgzf` reads each block with `zlib.decompressobj(-15)`, which returns what it
has when the data stops early and raises only for data that cannot be DEFLATE. The port has to give the same
bytes and the same errors, so Python's zlib is asked about every prefix of some streams, about streams with one
byte changed, and about bytes that were never a stream at all.
"""
import json, os, random, zlib

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "packages", "core", "test", "golden", "inflate-partial.json")
rnd = random.Random(1951)


def raw(data, level):
    c = zlib.compressobj(level, zlib.DEFLATED, -15)
    return c.compress(data) + c.flush()


def ask(stream):
    d = zlib.decompressobj(-15)
    try:
        out = d.decompress(stream) + d.flush()
    except zlib.error as e:
        return {"in": stream.hex(), "error": str(e)}
    return {"in": stream.hex(), "out": out.hex(), "eof": d.eof, "consumed": len(stream) - len(d.unused_data)}


payloads = [
    b"",
    b"a",
    b"hello, world",
    b"ACGT" * 40,
    ("chr1\t100\t200\tname\t0\t+\n" * 12).encode(),
    bytes(rnd.getrandbits(8) for _ in range(90)),
    bytes(rnd.randrange(4) for _ in range(300)),
    b">seq1\nACGTACGTTTGACCA\n>seq2\nGGGGCCCCAAAATTTT\n" * 6,
    bytes(range(256)),
]

cases = []
seen = set()


def add(stream):
    if stream in seen:
        return
    seen.add(stream)
    cases.append(ask(stream))


for data in payloads:
    for level in (0, 1, 6, 9):
        stream = raw(data, level)
        for n in range(len(stream) + 1):            # every prefix, the whole stream last
            add(stream[:n])
        add(stream + b"trailing bytes")              # what follows a stream is left alone
        for _ in range(60):                          # one byte changed
            i = rnd.randrange(len(stream))
            add(stream[:i] + bytes([rnd.getrandbits(8)]) + stream[i + 1:])
        for _ in range(20):                          # one bit flipped
            i = rnd.randrange(len(stream))
            add(stream[:i] + bytes([stream[i] ^ (1 << rnd.randrange(8))]) + stream[i + 1:])

# Bytes that were never a stream: most are refused, each for whichever reason zlib meets first.
for _ in range(4000):
    add(bytes(rnd.getrandbits(8) for _ in range(rnd.randrange(1, 40))))
# Dynamic-block headers are where most of zlib's checks are, so lean on them: block type 2, then noise.
for _ in range(4000):
    add(bytes([(rnd.getrandbits(5) << 3) | 0b101]) + bytes(rnd.getrandbits(8) for _ in range(rnd.randrange(1, 60))))

json.dump({"cases": cases}, open(OUT, "w"))
errors = {}
for c in cases:
    if "error" in c:
        errors[c["error"]] = errors.get(c["error"], 0) + 1
print(len(cases), "cases ->", OUT)
for k, v in sorted(errors.items()):
    print("  ", v, k)
