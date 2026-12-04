"""Shared by the generators for the line-oriented record parsers (Bio.Medline, Bio.ExPASy, Bio.KEGG).

Each of those parsers reads a text file a line at a time and gives records as it goes, so a case is a file
and what came out of it: the records given before anything went wrong, and the exception, if there was one.

Files are made from a few hand-written examples by small edits to their lines -- a line dropped, repeated,
replaced or cut short, a character changed -- which is how the parsers' many unguarded assumptions are
reached. An edited file is recorded as the name of the example and the edits, which the replay applies again,
so the golden file does not hold a thousand near-copies of the same text.
"""
import json, os, signal, tempfile


def exc(e):
    """An exception as the replay compares it: its class and its text."""
    return [type(e).__name__, str(e)]


def apply(text, edits):
    """A text after edits: ["del", i], ["dup", i], ["set", i, line], ["ins", i, line], ["chr", i, j, c], ["cut", n]."""
    for e in edits:
        if e[0] == "cut":
            text = text[: e[1]]
            continue
        ls = text.split("\n")
        if e[0] == "del":
            del ls[e[1]]
        elif e[0] == "dup":
            ls.insert(e[1], ls[e[1]])
        elif e[0] == "set":
            ls[e[1]] = e[2]
        elif e[0] == "ins":
            ls.insert(e[1], e[2])
        elif e[0] == "chr":
            ls[e[1]] = ls[e[1]][: e[2]] + e[3] + ls[e[1]][e[2] + 1 :]
        text = "\n".join(ls)
    return text


def mutants(rnd, name, text, junk, chars, n):
    """`n` edited copies of an example, as (source, text) pairs; the source is [name, edit, ...].

    `junk` are whole lines worth putting in a file of this format; `chars` are characters worth putting in a
    line. One or two edits are made to each copy.
    """
    out, seen = [], set()
    ls = text.split("\n")
    while len(out) < n:
        edits, cur = [], ls[:]
        for _ in range(rnd.choice((1, 1, 1, 2))):
            i = rnd.randrange(len(cur))
            kind = rnd.choice(("del", "dup", "set", "ins", "chr", "chr", "chr", "cut", "set"))
            if kind == "del":
                e = ["del", i]
            elif kind == "dup":
                e = ["dup", i]
            elif kind in ("set", "ins"):
                e = [kind, i, rnd.choice(junk)]
            elif kind == "chr":
                if not cur[i]:
                    continue
                e = ["chr", i, rnd.randrange(min(len(cur[i]), 40)), rnd.choice(chars)]
            else:
                e = ["cut", rnd.randrange(len("\n".join(cur)) + 1)]
            edits.append(e)
            cur = apply("\n".join(cur), [e]).split("\n")
        key = json.dumps(edits)
        if not edits or key in seen:
            continue
        seen.add(key)
        out.append(([name] + edits, "\n".join(cur)))
    return out


class Handles:
    """Real text files for the parsers to read: one temporary file, rewritten for each case."""

    def __init__(self):
        self.dir = tempfile.mkdtemp()
        self.path = os.path.join(self.dir, "case.txt")

    def open(self, text):
        """A text file holding `text`, opened as a user would open it."""
        with open(self.path, "w", encoding="utf-8", newline="") as h:
            h.write(text)
        return open(self.path, encoding="utf-8")


def collect(make, enc):
    """Run an iterator to its end: {"out": [records]} and, if it raised, "exc" as well."""
    out = []
    try:
        for r in make():
            out.append(enc(r))
    except Exception as e:
        return {"out": out, "exc": exc(e)}
    return {"out": out}


def call(fn, enc):
    """Call a function: {"v": value} or {"exc": ...}."""
    try:
        return {"v": enc(fn())}
    except Exception as e:
        return {"exc": exc(e)}


class Hang(Exception):
    """Raised by the alarm when a call has run too long to be going to finish."""


def timed(fn, seconds=0.25):
    """Call `fn`, giving up after `seconds`; Biopython's KEGG line wrapping does not always end."""
    def stop(*_):
        raise Hang()
    old = signal.signal(signal.SIGALRM, stop)
    signal.setitimer(signal.ITIMER_REAL, seconds)
    try:
        return fn()
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
        signal.signal(signal.SIGALRM, old)


def jsonable(v):
    """Tuples as lists, all the way down."""
    if isinstance(v, (list, tuple)):
        return [jsonable(x) for x in v]
    if isinstance(v, dict):
        return {k: jsonable(x) for k, x in v.items()}
    return v


def write(path, golden):
    """Write a golden file, compactly and with a stable key order."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as h:
        json.dump(golden, h, ensure_ascii=True, separators=(",", ":"), sort_keys=True)
        h.write("\n")
