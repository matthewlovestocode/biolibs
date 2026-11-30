"""Golden cases for Bio.SeqIO.index -> packages/seqio/test/golden-index/seqio-index.json

The file texts come from the parse cases of the other SeqIO golden files (errors and all, since indexing a damaged
file may well succeed). For each, the file is written to disk, indexed, and every key's record and raw bytes recorded.

Some are indexed again as BGZF, which `index` reads through `Bio.bgzf`: a case with `bgzf` has its text compressed
first, in one go if that is 0 and otherwise with that many bytes to a block, so that records and lines run across
blocks. The replay makes the same file with the port's writer, whose output is Biopython's byte for byte.
"""
import json, os, random, tempfile, warnings
from Bio import SeqIO
from codec_feature import enc
from isolate import run_isolated, report_skipped   # shared: one forked child per case, retried if it dies

GOLD = os.path.join(os.path.dirname(__file__), "..", "..", "packages", "seqio", "test", "golden")
OUT = os.path.join(GOLD, "..", "golden-index", "seqio-index.json")   # not in golden/, which the format runner replays wholesale
rnd = random.Random(31)
cases = []

def tname(e): return "ValueError" if isinstance(e, UnicodeError) else type(e).__name__
def emsg(e):
    if isinstance(e, UnicodeError): return None
    return str(e.args[0]) if isinstance(e, KeyError) and e.args else str(e)

KEYFUNCS = {"none": None, "upper": lambda k: k.upper(), "first4": lambda k: k[:4], "const": lambda k: "x"}

def run(case):
    out = {}
    with tempfile.NamedTemporaryFile(delete=False, suffix=".dat") as f:
        # SFF is binary, so its cases carry latin-1-encoded bytes rather than text
        data = case["text"].encode("utf-8") if "text" in case else case["bytes"].encode("latin-1")
        path = f.name
        if case.get("bgzf") is None: f.write(data)
    if case.get("bgzf") is not None:
        from Bio import bgzf
        w = bgzf.BgzfWriter(path, "wb")
        step = case["bgzf"]
        if step == 0: w.write(data)
        else:
            for i in range(0, len(data), step):
                w.write(data[i:i + step]); w.flush()
        w.close()
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            d = SeqIO.index(path, case["format"], key_function=KEYFUNCS[case["keyfunc"]])
        except Exception as e:
            out["exc"] = {"type": tname(e), "msg": emsg(e)}; out["warnings"] = [str(x.message) for x in w]; os.unlink(path); return out
        keys = list(d)
        out["keys"] = keys
        out["len"] = len(d)
        items = []
        for k in keys[:8]:
            item = {"key": k}
            try: item["raw"] = d.get_raw(k).decode("latin-1")
            except Exception as e: item["raw_exc"] = {"type": tname(e), "msg": emsg(e)}
            try:
                r = d[k]; item["record"] = enc(r); item["same"] = d[k] is r
            except Exception as e: item["exc"] = {"type": tname(e), "msg": emsg(e)}
            items.append(item)
        out["items"] = items
        probes = []
        for k in ("__missing__", ""):
            for fn in (lambda: d[k], lambda: d.get_raw(k), lambda: k in d):
                try:
                    # Called once, not twice: `d[k]` is a lookup. An empty key can exist (a `tab` line with no id),
                    # so a probe may come back with a record, which is recorded as such rather than serialised.
                    value = fn()
                    probes.append({"result": "bytes" if isinstance(value, bytes) else value if isinstance(value, bool) else "record"})
                except Exception as e: probes.append({"exc": {"type": tname(e), "msg": emsg(e)}})
        out["probes"] = probes
        out["str"] = str(d)
        d.close()
    out["warnings"] = [str(x.message) for x in w]
    os.unlink(path)
    return out


SOURCES = {"fasta": ["fasta"], "fastq": ["fastq", "fastq-sanger", "fastq-solexa", "fastq-illumina"], "genbank": ["genbank", "gb"], "embl": ["embl"], "imgt": ["imgt"], "swiss": ["swiss"],
           "tab": ["tab"], "ig": ["ig"], "pir": ["pir"], "phd": ["phd"], "ace": ["ace"], "uniprot-xml": ["uniprot-xml"]}
for fname, formats in SOURCES.items():
    cs = json.load(open(os.path.join(GOLD, f"seqio-{fname}.json")))["cases"]
    # A byte format's parse cases carry `bytes` (latin-1) rather than `text`; UniProt XML is one, and
    # taking only `text` left its indexer with a single case -- which is to say, untested.
    texts = [(c["format"], "text" if "text" in c else "bytes", c.get("text", c.get("bytes")))
             for c in cs if c["kind"] == "parse" and c.get("format") in formats
             and ("text" in c or "bytes" in c)]
    rnd.shuffle(texts)
    for fmt, field, text in texts[:140]:
        if field == "text":
            try: text.encode("utf-8")
            except UnicodeEncodeError: continue
        case = {"format": fmt, field: text, "keyfunc": rnd.choice(["none", "none", "none", "upper", "first4", "const"])}
        res = run_isolated(run, case)
        if res is not None: case.update(res); cases.append(case)
    # The same files as BGZF. Only those that index as they are: what a damaged file does is in the cases above.
    done = 0
    for fmt, field, text in texts[:140]:
        if done >= 30: break
        if field == "text":
            try: text.encode("utf-8")
            except UnicodeEncodeError: continue
        plain = next((c for c in cases if c["format"] == fmt and c.get(field) == text and "bgzf" not in c), None)
        if plain is None or "exc" in plain: continue
        case = {"format": fmt, field: text, "keyfunc": plain["keyfunc"], "bgzf": (0, 47, 300, 2000)[done % 4]}
        res = run_isolated(run, case)
        if res is not None: case.update(res); cases.append(case); done += 1
    if fname == "fasta":   # QUAL files share the FASTA layout
        for fmt, _field, text in texts[:40]:
            case = {"format": "qual", "text": text, "keyfunc": "none"}
            res = run_isolated(run, case)
            if res is not None: case.update(res); cases.append(case)
# SFF: binary, and the only format with an index block of its own, which `index` reads when the file has one and
# falls back to scanning the reads when it does not.
sff = json.load(open(os.path.join(GOLD, "seqio-sff.json")))["cases"]
# Every file, damaged index blocks included: a Roche index that cannot be read makes Biopython warn and fall
# back to walking the reads, and one that fails partway through leaves it asserting instead.
sff_bytes = [(c["format"], c["bytes"]) for c in sff if c["kind"] == "parse" and "bytes" in c]
rnd.shuffle(sff_bytes)
for fmt, data in sff_bytes[:240]:
    case = {"format": fmt, "bytes": data, "keyfunc": rnd.choice(["none", "none", "none", "upper", "first4", "const"])}
    res = run_isolated(run, case)
    if res is not None: case.update(res); cases.append(case)

# Files that start as gzip does but cannot be indexed: plain gzip, and BGZF that is cut short or has a field wrong.
import gzip, io, struct, zlib
from Bio import bgzf as _bgzf
_text = b">a one\nACGT\nAC\n>b two\nGGTT\n>c three\nTTTTAAAA\n"
_path = tempfile.mkstemp()[1]
_w = _bgzf.BgzfWriter(_path, "wb"); _w.write(_text[:20]); _w.flush(); _w.write(_text[20:]); _w.close()
_good = open(_path, "rb").read(); os.unlink(_path)
def _block(data, extra):
    c = zlib.compressobj(6, zlib.DEFLATED, -15)
    body = c.compress(data) + c.flush()
    return b"\x1f\x8b\x08\x04" + struct.pack("<LBBH", 0, 0, 255, len(extra)) + extra + body + struct.pack("<II", zlib.crc32(data), len(data))
_first = struct.unpack("<H", _good[16:18])[0] + 1
for raw in (_good, gzip.compress(_text, mtime=0), b"\x1f\x8b", b"\x1f\x8b\x08\x04", b"\x1f\x8bnot gzip at all\n", _good[:10], _good[:17], _good[:40], _good[:_first - 3], _good[:_first + 9],
            _good[:-28], _good + b">d\nAC\n", _good[:_first] + b"junk" + _good[_first:], _good[:30] + bytes([_good[30] ^ 0x55]) + _good[31:],
            _good[:_first - 6] + b"\x00" + _good[_first - 5:], _block(_text, b"BC\x03\x00\x20\x00\x00"), _block(_text, b"XY\x02\x00\x20\x00"),
            _block(_text, b"BC\x02\x00\x20\x00BC\x02\x00\x20\x00"), _block(_text, b"BC\x02\x00\x20\x00XY\x09\x00"), _block(_text, b"")):
    case = {"format": "fasta", "bytes": raw.decode("latin-1"), "keyfunc": "none"}
    res = run_isolated(run, case)
    if res is not None: case.update(res); cases.append(case)

# argument errors
for fmt in ("", "FASTA", "clustal", "fastq-x"):
    case = {"format": fmt, "text": ">a\nAC\n", "keyfunc": "none"}
    res = run_isolated(run, case)
    if res is not None: case.update(res); cases.append(case)

report_skipped()
json.dump({"biopython": __import__("Bio").__version__, "cases": cases}, open(OUT, "w"))
print(len(cases), "cases,", sum(1 for c in cases if "bgzf" in c), "as BGZF,", sum(1 for c in cases if "exc" in c), "fail to index ->", OUT)
