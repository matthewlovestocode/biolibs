"""What the generators of Bio.SearchIO's format cases share: how a case is run and what is recorded of it.

A generator for a format makes its files, then calls these: parse_case, read_case, write_case, convert_case and
todict_case each run Biopython and append what it did to `cases`; finish() writes the golden file.

A text is stored once and cases point to it; a spoiled file is stored as the file and what was done to it.
"""
import hashlib, io, json, os, signal, tempfile, warnings
import Bio
from Bio import SearchIO
from Bio.SeqRecord import SeqRecord

TMP = tempfile.mkdtemp()

# Which of Bio.SearchIO's functions the cases call: the checklist ticks a function only if a case exercised it.
USED = set()

# ---------------------------------------------------------------------------------------------- recording
def enc(x):
    """A value with its type: Python's int and float print differently, and a port has one number type."""
    if x is None or isinstance(x, (bool, str)): return x
    if isinstance(x, int): return x
    if isinstance(x, float): return {"f": repr(x)}
    if isinstance(x, SeqRecord):
        return {"rec": [x.id, x.name, x.description, str(x.seq)], "annotations": [[k, enc(v)] for k, v in x.annotations.items()]}
    if isinstance(x, dict): return {"d": [[k, enc(v)] for k, v in x.items()]}
    if isinstance(x, (list, tuple)): return [enc(i) for i in x]
    if hasattr(x, "alignment") or type(x).__name__ == "MultipleSeqAlignment": return {"msa": [[r.id, str(r.seq)] for r in x]}
    raise TypeError(type(x))

def exc(e):
    return {"type": type(e).__name__, "msg": str(e)}

def public(o):
    """The attributes an object was given, by name: what a reader set on it, beyond what the class keeps for itself."""
    return [[k, enc(v)] for k, v in vars(o).items() if not k.startswith("_")]

def probe(o, names):
    out = {}
    for name in names:
        try:
            out[name] = {"v": enc(getattr(o, name))}
        except Exception as e:
            out[name] = {"exc": exc(e)}
    return out

FRAG_PROPS = ["hit_id", "query_id", "hit_description", "query_description", "hit_start", "hit_end", "query_start", "query_end", "hit_strand", "query_strand", "hit_frame", "query_frame",
              "hit_span", "query_span", "aln_span", "molecule_type", "hit", "query", "aln", "aln_annotation"]

def dump(qresult, light=False):
    if light:
        return {"str": str(qresult), "hits": [[str(hit), [str(hsp) for hsp in hit]] for hit in qresult]}
    return {"vars": public(qresult), "props": probe(qresult, ["id", "description", "hit_keys"]), "str": str(qresult), "repr": repr(qresult),
            "hits": [{"vars": public(hit), "props": probe(hit, ["id", "description", "id_all", "description_all", "query_id", "query_description"]), "str": str(hit),
                      "hsps": [{"vars": public(hsp), "str": str(hsp), "repr": repr(hsp),
                                "frags": [{"props": probe(frag, FRAG_PROPS), "vars": public(frag), "str": str(frag)} for frag in hsp]} for hsp in hit]} for hit in qresult]}

# How many seconds a reader is given before it is taken never to finish. A list, so that a generator can change it.
PATIENCE = [5]

class Hang(BaseException):
    pass
def alarm(*_):
    raise Hang()
signal.signal(signal.SIGALRM, alarm)

def patiently(case, run):
    """Run what a case is about, and record on it that Biopython never finished if it did not."""
    signal.setitimer(signal.ITIMER_REAL, PATIENCE[0])
    try:
        run()
    except Hang:
        for key in ("out", "exc", "counts"):
            case.pop(key, None)
        case["hang"] = True
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)

texts, text_index, cases = [], {}, []
def ref(text):
    if text not in text_index:
        text_index[text] = len(texts)
        texts.append(text)
    return text_index[text]

def source(lines, edit=None):
    """A file for a case: its text, or a text and what was done to one of its lines."""
    base = "\n".join(lines)
    if edit is None:
        return ref(base), base
    how, i, new = edit
    changed = list(lines)
    if how == "del": del changed[i]
    elif how == "sub": changed[i] = new
    elif how == "cut": changed = changed[:i] + [changed[i][:new]]
    return {"base": ref(base), "edit": [how, i, new]}, "\n".join(changed)

def on_disk(text):
    """The text as a file, open for reading. A handle and not a path: given a path, Bio.File.as_handle turns any
    TypeError raised while reading into a RuntimeError about its own generator, which says nothing of the reader."""
    path = os.path.join(TMP, "file")
    with open(path, "w", newline="", encoding="utf-8") as f:
        f.write(text)
    global opened
    if opened is not None:
        opened.close()
    opened = open(path, encoding="utf-8")
    return opened
opened = None

def run_parse(text, fmt, opts, light=False):
    """What parse yields from a file, and how it ends."""
    USED.add("parse")
    out = {"out": []}
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        signal.setitimer(signal.ITIMER_REAL, PATIENCE[0])
        try:
            for qresult in SearchIO.parse(on_disk(text), fmt, **opts):
                out["out"].append(dump(qresult, light))
        except Hang:
            return {"hang": True}
        except Exception as e:
            out["exc"] = exc(e)
        finally:
            signal.setitimer(signal.ITIMER_REAL, 0)
    if caught:
        out["warnings"] = [[w.category.__name__, str(w.message)] for w in caught]
    return out

def parse_case(lines, fmt, opts=None, edit=None, light=False):
    src, text = source(lines, edit)
    result = run_parse(text, fmt, opts or {}, light)
    cases.append({"kind": "parse", "fmt": fmt, "src": src, "opts": opts or {}, "light": light, **result})
    return "hang" not in result and "exc" not in result

def read_case(lines, fmt, opts=None):
    USED.add("read")
    src, text = source(lines)
    case = {"kind": "read", "fmt": fmt, "src": src, "opts": opts or {}}
    def run():
        try:
            case["out"] = dump(SearchIO.read(on_disk(text), fmt, **(opts or {})), True)
        except Exception as e:
            case["exc"] = exc(e)
    patiently(case, run)
    cases.append(case)

def dec(v):
    if isinstance(v, dict) and "f" in v: return float(v["f"])
    return v

def alter(qresults, edits):
    """Do to parsed QueryResults what a case says: ["set" | "del", path, attribute, value], or ["delsim", path]."""
    for edit in edits:
        obj = qresults[edit[1][0]]
        for i in edit[1][1:]:
            obj = obj[i]
        if edit[0] == "set": setattr(obj, edit[2], dec(edit[3]))
        elif edit[0] == "del": delattr(obj, edit[2])
        elif edit[0] == "delsim": del obj.aln_annotation["similarity"]

def write_case(lines, in_fmt, in_opts, out_fmt, out_opts=None, edits=(), single=False, take=None):
    USED.add("write")
    src, text = source(lines)
    signal.setitimer(signal.ITIMER_REAL, PATIENCE[0])
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            qresults = list(SearchIO.parse(on_disk(text), in_fmt, **in_opts))
    except (Exception, Hang):
        return None                                  # a file that cannot be read has nothing to write
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
    if take is not None:
        qresults = qresults[:take]
    alter(qresults, edits)                           # raises, to the caller, if the edits cannot follow each other
    handle = io.StringIO()
    case = {"kind": "write", "in": in_fmt, "src": src, "in_opts": in_opts, "fmt": out_fmt, "opts": out_opts or {}, "edits": list(edits), "single": single, "take": take}
    if single and not qresults:
        return None
    def run():
        try:
            case["counts"] = list(SearchIO.write(qresults[0] if single else qresults, handle, out_fmt, **(out_opts or {})))
        except Exception as e:
            case["exc"] = exc(e)
    patiently(case, run)
    case["written"] = ref(handle.getvalue())
    cases.append(case)
    return handle.getvalue() if "exc" not in case and "hang" not in case else None

def convert_case(lines, in_fmt, in_opts, out_fmt, out_opts=None):
    USED.add("convert")
    src, text = source(lines)
    handle = io.StringIO()
    case = {"kind": "convert", "in": in_fmt, "src": src, "in_opts": in_opts, "fmt": out_fmt, "opts": out_opts or {}}
    def run():
        try:
            case["counts"] = list(SearchIO.convert(on_disk(text), in_fmt, handle, out_fmt, in_kwargs=in_opts or None, out_kwargs=out_opts))
        except Exception as e:
            case["exc"] = exc(e)
    patiently(case, run)
    case["written"] = ref(handle.getvalue())
    cases.append(case)

KEYS = {"upper": lambda q: q.id.upper(), "same": lambda q: "same", "len": lambda q: len(q), "desc": lambda q: q.description}
def todict_case(lines, fmt, opts, key=None):
    USED.add("to_dict")
    src, text = source(lines)
    case = {"kind": "todict", "fmt": fmt, "src": src, "opts": opts, "key": key}
    def run():
        try:
            d = SearchIO.to_dict(SearchIO.parse(on_disk(text), fmt, **opts), **({"key_function": KEYS[key]} if key else {}))
            case["out"] = [[enc(k), str(v)] for k, v in d.items()]
        except Exception as e:
            case["exc"] = exc(e)
    patiently(case, run)
    cases.append(case)

def spoil(rng, doc, fmts, words, subs=80, cuts=15, opts=None):
    """A file with one line gone, one word changed for one of `words`, or cut short: each read by each of `fmts`."""
    opts = opts or {}
    for fmt in fmts:
        parse_case(doc, fmt, opts, light=True)
        for i in range(len(doc) - 1):
            parse_case(doc, fmt, opts, edit=("del", i, None), light=True)
    for _ in range(subs):
        i = rng.randrange(len(doc) - 1)
        parts = doc[i].split(" ")
        full = [j for j, w in enumerate(parts) if w]
        if not full:
            continue
        j = rng.choice(full)
        parts[j] = rng.choice(list(words) + [parts[j] + "1", parts[j][:-1], parts[j] + " " + parts[j], "", parts[j].lower(), parts[j].upper()])
        for fmt in fmts:
            parse_case(doc, fmt, opts, edit=("sub", i, " ".join(parts)), light=True)
    for _ in range(cuts):
        i = rng.randrange(len(doc) - 1)
        for fmt in fmts:
            parse_case(doc, fmt, opts, edit=("cut", i, rng.randrange(len(doc[i]) + 1)), light=True)

INDEX_KEYS = {"upper": lambda k: k.upper(), "same": lambda k: "same", "first": lambda k: k.split("|")[0]}
def bgzipped(data, step, path):
    """Write bytes to a path as BGZF: in one go if `step` is 0, or `step` bytes to a block. The replay makes the
    same file with the port's writer, whose output is Biopython's byte for byte, so the file is not recorded."""
    from Bio import bgzf
    w = bgzf.BgzfWriter(path, "wb")
    if step == 0:
        w.write(data)
    else:
        for i in range(0, len(data), step):
            w.write(data[i:i + step])
            w.flush()
    w.close()

def index_case(lines, fmt, opts=None, key=None, edit=None, bgzf=None, raw=None):
    """What SearchIO.index makes of a file: its keys, and for each the bytes it would read and what it reads from them.

    With `bgzf`, the file is BGZF-compressed first (see bgzipped); with `raw`, the file is those bytes and no text."""
    import re
    USED.add("index")
    path = os.path.join(TMP, "indexed")
    if raw is not None:
        case = {"kind": "index", "fmt": fmt, "hex": raw.hex(), "opts": opts or {}, "key": key}
        with open(path, "wb") as f:
            f.write(raw)
    else:
        src, text = source(lines, edit)
        case = {"kind": "index", "fmt": fmt, "src": src, "opts": opts or {}, "key": key}
        if bgzf is not None:
            case["bgzf"] = bgzf
            bgzipped(text.encode("utf-8"), bgzf, path)
        else:
            with open(path, "w", newline="", encoding="utf-8") as f:
                f.write(text)
    def run():
        try:
            idx = SearchIO.index(path, fmt, key_function=INDEX_KEYS[key] if key else None, **(opts or {}))
        except Exception as e:
            case["exc"] = exc(e)
            return
        try:
            out = {"repr": re.sub("<function <lambda> at 0x[0-9a-f]+>", "<function>", repr(idx)).replace(repr(path), "'FILE'"), "str": str(idx), "len": len(idx), "keys": list(idx), "entries": []}
            for k in idx:
                entry = {}
                try:
                    raw = idx.get_raw(k)
                    entry["raw"] = [len(raw), hashlib.sha1(raw).hexdigest()]      # the bytes, by their length and digest
                except Exception as e:
                    entry["raw_exc"] = exc(e)
                try:
                    qresult = idx[k]
                    entry["get"] = [str(qresult), [[hit.id, len(hit)] for hit in qresult]]   # what it is and what it holds: the readers' cases have the rest
                    entry["again"] = idx[k] is qresult
                except Exception as e:
                    entry["get_exc"] = exc(e)
                out["entries"].append(entry)
            try:
                idx["no such key"]
            except Exception as e:
                out["missing"] = exc(e)
            out["has"] = "no such key" in idx
            case["out"] = out
        finally:
            idx.close()
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        patiently(case, run)
    cases.append(case)
    return "out" in case

def index_suite(doc, fmt, opts=None, spoiled=True):
    """A file indexed as it is, keyed three other ways, and with each of its lines gone in turn."""
    index_case(doc, fmt, opts)
    for key in INDEX_KEYS:
        index_case(doc, fmt, opts, key)
    if spoiled:
        for i in range(len(doc) - 1):
            index_case(doc, fmt, opts, edit=("del", i, None))
    # The same file as BGZF: in one block, and in blocks small enough that queries and lines run across them.
    for step in (0, 4000, 300, 61):
        index_case(doc, fmt, opts, bgzf=step)
    index_case(doc, fmt, opts, "upper", bgzf=97)
    if spoiled:
        for i in range(0, len(doc) - 1, 4):
            index_case(doc, fmt, opts, edit=("del", i, None), bgzf=131)

def finish(out):
    """Write the golden file, and say what is in it."""
    json.dump({"biopython": Bio.__version__, "used": sorted(USED), "texts": texts, "cases": cases}, open(out, "w"), ensure_ascii=True, separators=(",", ":"))
    kinds = {}
    for c in cases:
        kinds[c["kind"]] = kinds.get(c["kind"], 0) + 1
    print(len(cases), "cases", kinds, sum("hang" in c for c in cases), "hang;", os.path.getsize(out) // 1024, "KB")
