"""Golden cases for Bio.bgzf -> packages/bgzf/test/golden/bgzf.json

BGZF is gzip written as a run of small blocks, each of which can be decompressed alone, so that a position in
the file can be named by where its block starts and how far into the block it is. Biopython is asked here to
write such files at every compression level, to read them back whole and at random, to list their blocks, and
to say what it makes of files that are cut short or have a byte changed.

A case is a short programme: an object is made, then a list of steps is run against it, and what each step
returned or raised is recorded together with what `tell()` said afterwards. Files are held in memory: the
handle given to Biopython is an `io.BytesIO`, which is what the port's own `BytesIO` stands for. A few cases go
through `bgzf.open` with a real file, since that is the only way to reach the checks it makes on a file name.
"""
import hashlib, io, json, os, random, struct, tempfile, warnings, zlib

from Bio import bgzf

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "packages", "bgzf", "test", "golden", "bgzf.json")
rnd = random.Random(4096)
LONG = 400          # values longer than this are recorded as a length and a digest
used = set()


class Buf(io.BytesIO):
    """A BytesIO that still says what it held after it is closed, as the port's does."""

    kept = None

    def close(self):
        if not self.closed:
            self.kept = self.getvalue()
        super().close()

    def held(self):
        return self.kept if self.closed else self.getvalue()


def enc(v):
    """A returned value, in a form JSON can hold and the port can rebuild."""
    if isinstance(v, bytes):
        return {"b": v.hex()} if len(v) <= LONG else {"b#": [len(v), hashlib.sha1(v).hexdigest()]}
    if isinstance(v, str):
        return {"s": v} if len(v) <= LONG else {"s#": [len(v), hashlib.sha1(v.encode("latin-1")).hexdigest()]}
    if isinstance(v, (list, tuple)):
        return [enc(x) for x in v]
    if v is None or isinstance(v, (bool, int)):
        return v
    return {"obj": type(v).__name__}


def exc(e):
    return [type(e).__name__, str(e)]


def attempt(f):
    """Run something and record what came of it."""
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error")
            return {"v": enc(f())}
    except Exception as e:
        return {"exc": exc(e)}


# ---- files -------------------------------------------------------------------------------------------------

files = {}      # name -> bytes


def written(data, level=6, chunk=None, flushes=()):
    """A BGZF file as Biopython writes it, given the data in chunks and flushed after some of them."""
    h = Buf()
    w = bgzf.BgzfWriter(fileobj=h, compresslevel=level)
    if chunk is None:
        w.write(data)
    else:
        for n, i in enumerate(range(0, len(data), chunk)):
            w.write(data[i:i + chunk])
            if n in flushes:
                w.flush()
    w.close()
    return h.held()


def block(data, extra=None, bsize=None, crc=None, isize=None, magic=b"\x1f\x8b\x08\x04", level=6):
    """One BGZF block built by hand, so that any one field of it can be made wrong."""
    c = zlib.compressobj(level, zlib.DEFLATED, -15)
    body = c.compress(data) + c.flush()
    if extra is None:
        total = 12 + 6 + len(body) + 8
        extra = b"BC" + struct.pack("<H", 2) + struct.pack("<H", (total - 1) if bsize is None else bsize)
    head = magic + struct.pack("<LBBH", 0, 0, 255, len(extra)) + extra
    tail = struct.pack("<I", zlib.crc32(data) if crc is None else crc) + struct.pack("<I", len(data) if isize is None else isize)
    return head + body + tail


TEXT = b"".join(b"@read%d\nACGTTGCA%s\n+\nIIIIHHHH\n" % (i, b"ACGT"[i % 4:i % 4 + 1] * (i % 7)) for i in range(40))
LINES = b"".join(b"line %d of the file\n" % i for i in range(9000))                 # ~190 kB: several blocks
NOISE = bytes(rnd.getrandbits(8) for _ in range(70000))                              # does not compress
MIXED = b"first line\nsecond line\r\nthird\rline\n\nno newline at the end"
HIGH = bytes(range(256)) * 3 + b"\n" + bytes(range(255, -1, -1))

files["empty"] = written(b"")
files["one"] = written(b"A")
files["text"] = written(TEXT)
files["mixed"] = written(MIXED)
files["high"] = written(HIGH)
files["lines"] = written(LINES)
files["lines1"] = written(LINES, level=1)
files["lines0"] = written(LINES[:140000], level=0, chunk=30000, flushes=range(10))  # level 0 cannot fill a block
files["chunks"] = written(TEXT * 3, chunk=97, flushes=(0, 3, 4, 20))                 # small blocks, one of them empty
files["tiny"] = written(MIXED, chunk=5, flushes=range(0, 20))                         # a block every five bytes
files["noise"] = written(NOISE, chunk=20000, flushes=(0, 1, 2))
files["exact"] = written(b"x" * 65535 + b"\n" + b"y" * 65535 + b"\n")                 # a newline ending each full block
files["noeof"] = files["text"][:-28]                                                 # no end-of-file marker
files["twice"] = files["text"] + files["mixed"]                                      # a marker in the middle
files["hand"] = block(b"one\n") + block(b"") + block(b"two\nthree") + block(b"\nfour\n")
files["extra"] = block(b"with other subfields\n", extra=b"XY\x03\x00abc" + b"BC\x02\x00" + struct.pack("<H", 12 + 13 + len(zlib.compress(b"with other subfields\n")[2:-4]) + 8 - 1)) + block(b"after\n")
files["gzip"] = __import__("gzip").compress(b"plain gzip, not BGZF\n", mtime=0)
files["nothing"] = b""
files["garbage"] = b"this is not a compressed file at all\n" * 3
files["twobc"] = block(b"x\n", extra=b"BC\x02\x00\x20\x00BC\x02\x00\x20\x00")
files["badbc"] = block(b"x\n", extra=b"BC\x03\x00\x20\x00\x00")
files["nobc"] = block(b"x\n", extra=b"XY\x02\x00\x20\x00")
files["noextra"] = block(b"x\n", extra=b"")
files["overrun"] = block(b"x\n", extra=b"BC\x02\x00\x20\x00XY\x09\x00")                  # a subfield longer than the field
files["badcrc"] = block(b"checksum\n", crc=12345)
files["badsize"] = block(b"length\n", isize=3)
files["small"] = block(b"block size too small\n", bsize=10)                           # asks for a negative read
files["short"] = block(b"block size a little short\n" * 4, bsize=40)
files["long"] = block(b"block size too long\n", bsize=400) + block(b"next\n")
files["stored"] = block(b"stored, not compressed\n", level=0) + block(b"then normal\n")

GOOD = ["empty", "one", "text", "mixed", "high", "lines", "lines1", "lines0", "chunks", "tiny", "noise", "exact",
        "noeof", "twice", "hand", "extra", "stored"]
BAD = ["gzip", "nothing", "garbage", "twobc", "badbc", "nobc", "noextra", "overrun", "badcrc", "badsize", "small",
       "short", "long"]


def contents(src):
    """The bytes a file reference stands for: a name, or a name and one edit."""
    data = files[src[0]]
    for e in src[1:]:
        if e[0] == "cut":
            data = data[:e[1]]
        elif e[0] == "sub":
            data = data[:e[1]] + bytes([e[2]]) + data[e[1] + 1:]
        elif e[0] == "del":
            data = data[:e[1]] + data[e[1] + 1:]
    return data


# ---- virtual offsets ---------------------------------------------------------------------------------------

offsets = []
pairs = [(0, 0), (0, 1), (0, 65535), (0, 65536), (1, 0), (1, 1), (1, 65535), (100000, 0), (100000, 10), (-1, 0), (0, -1),
         (2 ** 36, 65535), (2 ** 37 - 1, 65535), (5, 70000), (-5, -5)]
pairs += [(rnd.randrange(2 ** rnd.randrange(1, 37)), rnd.randrange(65536)) for _ in range(120)]
for a, b in pairs:
    used.add("make_virtual_offset")
    offsets.append({"fn": "make", "args": [a, b], **attempt(lambda: bgzf.make_virtual_offset(a, b))})
values = [0, 1, 65535, 65536, 65537, 131071, 6553600000, 6553600010, -1, -65536, -65537, 2 ** 53 - 1]
values += [rnd.randrange(2 ** rnd.randrange(1, 53)) for _ in range(120)]
for v in values:
    used.add("split_virtual_offset")
    offsets.append({"fn": "split", "args": [v], **attempt(lambda: bgzf.split_virtual_offset(v))})

# ---- listing blocks ----------------------------------------------------------------------------------------

blocks = []


def list_blocks(src, at=0):
    used.add("BgzfBlocks")
    h = Buf(contents(src))
    h.seek(at)
    out = []
    case = {"src": src, "at": at, "out": out}
    try:
        for row in bgzf.BgzfBlocks(h):
            out.append(list(row))
    except Exception as e:
        case["exc"] = exc(e)
    blocks.append(case)
    return out


layout = {name: list_blocks([name]) for name in GOOD}
for name in BAD:
    list_blocks([name])
list_blocks(["lines"], at=layout["lines"][1][0])        # a handle already part of the way in
list_blocks(["text"], at=3)                              # and one that is not at the start of a block

# ---- reading -----------------------------------------------------------------------------------------------

readers = []


def run_reader(src, steps, mode="rb", max_cache=100, at=0, via="fileobj"):
    """Make a reader over a file and run steps against it, recording each outcome and `tell()` after it."""
    case = {"src": src, "mode": mode, "max_cache": max_cache, "at": at, "via": via, "steps": steps}
    data = contents(src)
    path = None
    try:
        if via == "open":
            used.add("open")
            fd, path = tempfile.mkstemp()
            os.write(fd, data)
            os.close(fd)
            r = bgzf.open(path, mode)
        else:
            h = Buf(data)
            h.seek(at)
            r = bgzf.BgzfReader(fileobj=h, mode=mode, max_cache=max_cache)
        used.add("BgzfReader.__init__")
    except Exception as e:
        case["exc"] = exc(e)
        readers.append(case)
        if path:
            os.unlink(path)
        return
    if not isinstance(r, bgzf.BgzfReader):      # `open` with a write mode: the steps are not for a writer
        case["cls"] = type(r).__name__
        r._handle.close()
        readers.append(case)
        os.unlink(path)
        return
    results = []
    for op, *args in steps:
        used.add("BgzfReader." + {"next": "__next__", "lines": "__iter__", "with": "__enter__"}.get(op, op))
        if op == "lines":            # iterate to the end, with a limit so that a fault cannot run for ever
            def f():
                out = []
                for line in r:
                    out.append(line)
                    if len(out) >= args[0]:
                        break
                joined = (b"" if "b" in mode.lower() else "").join(out)
                return [len(out), joined]
        elif op == "next":
            f = lambda: next(r)
        elif op == "with":
            used.add("BgzfReader.__exit__")
            def f():
                with r as inner:
                    return inner is r
        else:
            f = lambda: getattr(r, op)(*args)
        res = attempt(f)
        res["tell"] = attempt(r.tell)
        results.append(res)
    case["results"] = results
    readers.append(case)
    if path:
        os.unlink(path)


WHOLE = [["lines", 100000], ["readline"], ["read", 10], ["next"]]
for name in GOOD + BAD:
    for mode in ("rb", "r"):
        run_reader([name], WHOLE, mode=mode)
        run_reader([name], [["readline"], ["readline"], ["read", 7], ["readline"], ["read", 0], ["read", 100000], ["read", 100000], ["readline"]], mode=mode)
    run_reader([name], [["read", 1]] * 6 + [["read", 65536], ["read", 65537], ["read", 1]])

# Modes: the five a reader takes, in either case, and the ones it refuses.
for mode in ("r", "rt", "tr", "rb", "br", "R", "RB", "Rt", "w", "a", "r+", "rb+", "", "x", "rw", "b", "t"):
    run_reader(["text"], [["read", 12], ["readline"]], mode=mode)
    run_reader(["text"], [["read", 12], ["readline"]], mode=mode, via="open")
for cache in (1, 2, 3, 0, -1):
    run_reader(["lines"], [["read", 70000], ["seek", 0], ["readline"], ["read", 200000], ["seek", 5], ["readline"]], max_cache=cache)

# The small things a reader says about itself, reading after it is closed, and a handle that starts part way in.
run_reader(["text"], [["seekable"], ["isatty"], ["fileno"], ["read", -1], ["read", -5], ["read", 3], ["close"], ["read", 3], ["readline"], ["next"], ["seek", 0], ["close"]])
run_reader(["text"], [["with"], ["read", 3], ["readline"]])
run_reader(["mixed"], [["next"]] * 8, mode="r")
run_reader(["lines"], [["readline"], ["read", 30]], at=layout["lines"][1][0])
run_reader(["lines"], [["readline"]], at=7)
run_reader(["text"], [["readline"]], at=len(files["text"]))
run_reader(["text"], [["readline"]], at=len(files["text"]) + 50)

# Random access: to the start of every block, into each, to its very end, past its end, and to places that
# are not blocks at all. The cache is kept small in some so that blocks are dropped and loaded again.
for name in ("lines", "chunks", "tiny", "noise", "hand", "exact", "twice", "lines0"):
    rows = layout[name]
    end = len(files[name])
    for cache in (100, 2, 1):
        steps = []
        for _ in range(60):
            kind = rnd.randrange(12)
            start, raw, _, size = rows[rnd.randrange(len(rows))]
            if kind < 5:
                steps.append(["seek", (start << 16) | (rnd.randrange(size) if size else 0)])
            elif kind == 5:
                steps.append(["seek", (start << 16) | size])                       # the end of the block
            elif kind == 6:
                steps.append(["seek", (start << 16) | min(size + 1 + rnd.randrange(50), 65535)])   # past its end
            elif kind == 7:
                steps.append(["seek", ((start + 1 + rnd.randrange(max(raw - 1, 1))) << 16) | rnd.randrange(40)])  # not a block
            elif kind == 8:
                steps.append(["seek", ((end + rnd.randrange(3) * 40) << 16) | rnd.randrange(2)])  # the end of the file, or past it
            elif kind == 9:
                steps.append(["seek", rnd.choice([-1, -65536, -70000, 65535, 3])])
            else:
                steps.append(["tell"])
            steps.append(rnd.choice([["readline"], ["read", rnd.randrange(1, 90)], ["read", rnd.randrange(60000, 140000)], ["next"], ["readline"], ["tell"]]))
        run_reader([name], steps, mode=rnd.choice(["rb", "r"]), max_cache=cache)

# Files with something wrong with them: cut short at every length, or with one byte changed or dropped.
DAMAGE = [["lines", 3000], ["readline"], ["read", 5]]
for name in ("text", "hand", "tiny", "extra", "stored", "one"):
    data = files[name]
    cuts = range(len(data)) if len(data) < 400 else sorted(set(list(range(0, 60)) + [rnd.randrange(len(data)) for _ in range(120)] + list(range(len(data) - 40, len(data)))))
    for n in cuts:
        run_reader([name, ["cut", n]], DAMAGE)
        list_blocks([name, ["cut", n]])
    # Every header and trailer byte of the first block, then bytes anywhere.
    first = layout[name][0][1]
    spots = list(range(0, 18)) + list(range(first - 8, first)) + [rnd.randrange(len(data)) for _ in range(150)]
    for i in spots:
        for b in {data[i] ^ 1, data[i] ^ 0x80, rnd.getrandbits(8), 0, 255} - {data[i]}:
            run_reader([name, ["sub", i, b]], DAMAGE, mode=rnd.choice(["rb", "r"]))
            list_blocks([name, ["sub", i, b]])
    for i in sorted(set(rnd.randrange(len(data)) for _ in range(60))):
        run_reader([name, ["del", i]], DAMAGE)
for n in sorted(set(rnd.randrange(len(files["lines"])) for _ in range(150))):
    run_reader(["lines", ["cut", n]], [["read", 65000], ["lines", 100000], ["readline"]])
    list_blocks(["lines", ["cut", n]])
for _ in range(150):
    i = rnd.randrange(len(files["lines"]))
    run_reader(["lines", ["sub", i, rnd.getrandbits(8)]], [["lines", 100000], ["readline"]])

# ---- writing -----------------------------------------------------------------------------------------------

writers = []
blobs = {}      # name -> bytes or text that a write step refers to, so that long ones are held once


def blob(v):
    key = hashlib.sha1(v if isinstance(v, bytes) else ("s:" + v).encode("utf-8", "surrogatepass")).hexdigest()[:12]
    blobs[key] = {"b": v.hex()} if isinstance(v, bytes) else {"s": v}
    return key


def run_writer(steps, mode="w", level=6, via="fileobj", initial=None, at=None):
    """Make a writer and run steps against it; record each outcome, `tell()` after it, and the file at the end."""
    case = {"mode": mode, "level": level, "via": via, "steps": steps}
    if initial is not None:
        case["initial"] = initial.hex()
    if at is not None:
        case["at"] = at
    path = None
    try:
        if via == "fileobj":
            h = Buf(initial or b"")
            if at is not None:
                h.seek(at)
            w = bgzf.BgzfWriter(fileobj=h, mode=mode, compresslevel=level)
        else:
            used.add("open")
            fd, path = tempfile.mkstemp()
            os.write(fd, initial or b"")
            os.close(fd)
            w = bgzf.open(path, mode) if via == "open" else bgzf.BgzfWriter(path, mode, compresslevel=level)
        used.add("BgzfWriter.__init__")
    except Exception as e:
        case["exc"] = exc(e)
        writers.append(case)
        if path:
            os.unlink(path)
        return
    if not isinstance(w, bgzf.BgzfWriter):      # `open` with a read mode: the steps are not for a reader
        case["cls"] = type(w).__name__
        w.close()
        writers.append(case)
        os.unlink(path)
        return
    results = []
    for op, *args in steps:
        used.add("BgzfWriter." + {"with": "__enter__"}.get(op, op))
        if op == "write":
            v = blobs[args[0]]
            data = bytes.fromhex(v["b"]) if "b" in v else v["s"]
            f = lambda: w.write(data)
        elif op == "with":
            used.add("BgzfWriter.__exit__")
            def f():
                with w as inner:
                    return inner is w
        else:
            f = lambda: getattr(w, op)(*args)
        res = attempt(f)
        if via == "fileobj":
            res["tell"] = attempt(w.tell)
        results.append(res)
    case["results"] = results
    if via == "fileobj":
        final = h.held()
    else:
        try:
            w._handle.close()
        except Exception:
            pass
        final = open(path, "rb").read()
        os.unlink(path)
    case["final"] = enc(final)
    writers.append(case)


def W(v):
    return ["write", blob(v)]


for level in (-1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9):
    run_writer([W(TEXT), ["close"]], level=level)
    run_writer([W(LINES), ["tell"], ["flush"], W(b"tail\n"), ["close"]], level=level)
    run_writer([W(NOISE[:30000]), ["flush"], W(TEXT), ["flush"], ["flush"], ["close"]], level=level)
    run_writer([["close"]], level=level)
for level in (10, 11, -2, 100):
    run_writer([W(TEXT), ["flush"], ["close"]], level=level)

# Text is written as Latin-1, whatever mode was asked for; anything outside it is refused.
for mode in ("w", "wb", "wt", "a", "ab", "r", "", "x", "W"):
    run_writer([W("plain text\n"), W(b"and bytes\n"), W("café ÿ\n"), ["close"]], mode=mode)
    run_writer([W("plain text\n"), ["close"]], mode=mode, via="file")
    run_writer([W("plain text\n"), ["close"]], mode=mode, via="open", initial=files["one"])
run_writer([W("ok\n"), W("Ā"), W("abΔΕcd"), W("x\U0001f600y"), W("a€b€"), ["close"]])
run_writer([W(""), W(b""), ["flush"], ["close"]])

# Appending adds blocks after what is there; a handle that is given is written to wherever it stands.
run_writer([W(b"appended\n"), ["close"]], mode="a", via="file", initial=files["text"][:-28])
run_writer([W(b"appended\n"), ["close"]], mode="w", via="file", initial=files["text"])
run_writer([W(b"over the start\n"), ["close"]], initial=files["text"])
run_writer([W(b"at the end\n"), ["close"]], initial=files["one"], at=len(files["one"]))
run_writer([W(b"past the end\n"), ["close"]], initial=files["one"], at=len(files["one"]) + 9)

# Where blocks fall: writes that fill a block exactly, by one byte less and one more, and many small ones.
for n in (65534, 65535, 65536, 65537, 131071, 131072, 131073, 200000):
    data = (LINES * 2)[:n]
    run_writer([W(data), ["tell"], ["close"]])
    run_writer([W(data), ["flush"], ["tell"], ["close"]])
    run_writer([W(data[:n // 2]), ["tell"], W(data[n // 2:]), ["tell"], ["flush"], ["close"]])
run_writer([W(b"x" * 65535), W(b"y"), ["tell"], W(b"z" * 65535), ["tell"], W(b"!"), ["tell"], ["close"]])
steps = []
for _ in range(400):
    n = rnd.randrange(1, 900)
    i = rnd.randrange(len(LINES) - n)
    steps.append(W(LINES[i:i + n]))
    if rnd.randrange(25) == 0:
        steps.append(["flush"])
    if rnd.randrange(10) == 0:
        steps.append(["tell"])
steps.append(["close"])
run_writer(steps)
run_writer(steps, level=1)

# Data that will not shrink: a full block of it cannot be written, and Biopython says so one of two ways.
for n in (65000, 65505, 65506, 65507, 65510, 65511, 65530, 65531, 65535, 65536, 70000):
    for level in (6, 0, 1):
        run_writer([W(NOISE[:n] if n <= len(NOISE) else NOISE), ["tell"], ["flush"], ["tell"], ["close"]], level=level)
run_writer([W(NOISE), ["tell"], W(b"more"), ["flush"], ["close"], ["close"]], level=0)
# Stored blocks, which is all level 0 writes: zlib splits them by how much it was handed at once.
for n in (1, 16384, 32767, 32768, 32769, 49152, 65504, 65531, 65532, 65533):
    run_writer([W(LINES[:n]), ["tell"], ["flush"], ["tell"], W(LINES[:n // 3]), ["close"]], level=0)

# The small things a writer says about itself, and what it does once closed.
run_writer([["seekable"], ["isatty"], ["fileno"], ["tell"], W(b"abc"), ["tell"], ["flush"], ["tell"], ["close"], ["tell"], W(b"late"), ["flush"], ["close"]])
run_writer([W(b"inside\n"), ["with"], W(b"after"), ["flush"]])

# ---- round trips -------------------------------------------------------------------------------------------
# What the port writes, the port must read; the replay does that with these, and checks the bytes against
# Biopython's too.
trips = [{"data": blob(d), "level": lv, "chunk": ch, "file": enc(written(d, level=lv, chunk=ch))}
         for d in (b"", TEXT, MIXED, HIGH, LINES[:70000], NOISE[:20000]) for lv in (1, 6, 9) for ch in (None, 1000)]

json.dump({"files": {k: v.hex() for k, v in files.items()}, "blobs": blobs, "offsets": offsets, "blocks": blocks,
           "readers": readers, "writers": writers, "trips": trips, "used": sorted(used)}, open(OUT, "w"))
kinds = {}
for group, cases in (("offsets", offsets), ("blocks", blocks), ("readers", readers), ("writers", writers)):
    for c in cases:
        outs = [c] if "results" not in c else c["results"]
        for r in outs:
            if "exc" in r:
                key = r["exc"][0] + ": " + r["exc"][1][:60]
                kinds[key] = kinds.get(key, 0) + 1
print(len(offsets), "offsets,", len(blocks), "block listings,", len(readers), "readers,", len(writers), "writers,", len(trips), "round trips ->", OUT)
print(sum(len(c.get("results", [])) for c in readers + writers), "steps;", os.path.getsize(OUT) // 1024, "kB")
for k, v in sorted(kinds.items(), key=lambda kv: -kv[1])[:60]:
    print("  ", v, k)
