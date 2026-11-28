"""Golden cases for Bio.Blast.parse, read and write -> packages/blast/test/golden/blast-parser.json

Bio.Blast reads BLAST's XML — the original format, through its DTD, and XML2, through its XML Schema — into
Records of Record of Hit of HSP, and writes them back in either format. The cases here are BLAST output for
every program Biopython knows (blastn, megablast, blastp, blastx, tblastn, tblastx, rpsblast, psiblast), and
output that is wrong in every way a file can be; what Biopython makes of each is recorded in full.

The documents are made here, not collected: each HSP is a random gapped alignment, and its ranges, frames and
counts are worked out from it the way BLAST works them out, so that they agree with each other as Biopython
insists they do. XML2 documents are what Biopython's own writer makes of those, which the reader must read
back; a few are then altered by hand to carry what only XML2 has.

  parse    every record of a document, with the repr and str of everything in it, or the records before the fault
  read     the one record of a document, or why there is not exactly one
  use      a Records object used as an iterator and as a list, in the orders that behave differently
  record   a Record asked for hits by position, by id and by slice
  write    records written as XML and as XML2, byte for byte
  fuzz     good documents broken one character at a time, or cut short
  html     html.unescape and the reference's escaping, on their own
"""
import html, io, json, os, random, tempfile
import Bio
from Bio import Blast, StreamModeError
from Bio.Blast import _writers

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "packages", "blast", "test", "golden", "blast-parser.json")
rng = random.Random(20261128)

# Which of the result classes' own methods the cases reach: the checklist ticks a method only if a case
# exercised it, so each one is wrapped to say so itself.
CALLED = set()
def traced(cls, name, function):
    import functools
    @functools.wraps(function)
    def wrapper(*args, **kwargs):
        CALLED.add(f"{cls.__name__}.{name}")
        return function(*args, **kwargs)
    return wrapper
for cls in (Blast.HSP, Blast.Hit, Blast.Record, Blast.Records, Blast.NotXMLError, Blast.CorruptedXMLError):
    for name, function in list(vars(cls).items()):
        if callable(function) and not isinstance(function, (staticmethod, classmethod, type, property)):
            setattr(cls, name, traced(cls, name, function))

# ---------------------------------------------------------------------------------------------- documents
AA = "ACDEFGHIKLMNPQRSTVWY"
NT = "ACGT"
REFERENCE = ('Stephen F. Altschul, Thomas L. Madden, Alejandro A. Sch&amp;auml;ffer, Jinghui Zhang, Zheng Zhang, Webb Miller, and David J. Lipman (1997), '
             '&quot;Gapped BLAST and PSI-BLAST: a new generation of protein database search programs&quot;, Nucleic Acids Res. 25:3389-3402.')
PROTEIN_QUERY = {"blastn": False, "megablast": False, "blastp": True, "blastx": False, "tblastn": True, "tblastx": False, "rpsblast": True, "psiblast": True}
PROTEIN_TARGET = {"blastn": False, "megablast": False, "blastp": True, "blastx": True, "tblastn": False, "tblastx": False, "rpsblast": True, "psiblast": True}
TRANSLATED_QUERY = ("blastx", "tblastx")
TRANSLATED_TARGET = ("tblastn", "tblastx")

def aligned(n, alphabet):
    """Two rows of a gapped alignment, n columns, no gap in the first or last column and never in both rows at once."""
    q, h = [], []
    for i in range(n):
        r = rng.random()
        a = rng.choice(alphabet)
        if 0 < i < n - 1 and r < 0.07:
            q.append("-"); h.append(a)
        elif 0 < i < n - 1 and r < 0.14:
            q.append(a); h.append("-")
        else:
            q.append(a); h.append(a if rng.random() < 0.75 else rng.choice(alphabet))
    return "".join(q), "".join(h)

def frame_range(length, total, frame):
    """A one-based range of 3*length nucleotides in a sequence of `total`, lying in the given reading frame."""
    room = (total - 3 * length) // 3 - 1
    k = rng.randrange(max(1, room))
    if frame > 0:
        start = 3 * k + frame - 1
    else:
        start = total - (3 * k + (-frame - 1)) - 3 * length
    return start + 1, start + 3 * length

def hsp_xml(program, num, query_length, target_length, strand_tag=False):
    protein = PROTEIN_QUERY[program] or program in TRANSLATED_QUERY
    n = rng.randrange(12, 70)
    qseq, hseq = aligned(n, AA if (protein or PROTEIN_TARGET[program]) else NT)
    qlen, hlen = len(qseq.replace("-", "")), len(hseq.replace("-", ""))
    if program in TRANSLATED_QUERY:
        query_frame = rng.choice((-3, -2, -1, 1, 2, 3))
        query_from, query_to = frame_range(qlen, query_length, query_frame)
    else:
        start = rng.randrange(query_length - qlen)
        query_from, query_to = start + 1, start + qlen
        query_frame = 1 if program in ("blastn", "megablast") else 0
    if program in TRANSLATED_TARGET:
        hit_frame = rng.choice((-3, -2, -1, 1, 2, 3))
        hit_from, hit_to = frame_range(hlen, target_length, hit_frame)
    else:
        start = rng.randrange(target_length - hlen)
        hit_from, hit_to = start + 1, start + hlen
        hit_frame = 0
        if program in ("blastn", "megablast"):
            hit_frame = rng.choice((1, -1))
            if hit_frame == -1:
                hit_from, hit_to = hit_to, hit_from
    identity = sum(a == b for a, b in zip(qseq, hseq))
    gaps = qseq.count("-") + hseq.count("-")
    if protein or PROTEIN_TARGET[program]:
        midline = "".join(a if a == b else ("+" if "-" not in (a, b) and rng.random() < 0.3 else " ") for a, b in zip(qseq, hseq))
        positive = identity + midline.count("+")
    else:
        midline = "".join("|" if a == b else " " for a, b in zip(qseq, hseq))
        positive = identity
    bits = round(rng.uniform(20, 900), rng.choice((1, 3, 4)))
    evalue = rng.choice(("0", "%.5e" % rng.uniform(1e-120, 1e-3), "%.4g" % rng.uniform(0.001, 9)))
    lines = ["    <Hsp>", f"      <Hsp_num>{num}</Hsp_num>", f"      <Hsp_bit-score>{bits}</Hsp_bit-score>", f"      <Hsp_score>{rng.randrange(40, 2000)}</Hsp_score>",
             f"      <Hsp_evalue>{evalue}</Hsp_evalue>", f"      <Hsp_query-from>{query_from}</Hsp_query-from>", f"      <Hsp_query-to>{query_to}</Hsp_query-to>",
             f"      <Hsp_hit-from>{hit_from}</Hsp_hit-from>", f"      <Hsp_hit-to>{hit_to}</Hsp_hit-to>", f"      <Hsp_query-frame>{query_frame}</Hsp_query-frame>",
             f"      <Hsp_hit-frame>{hit_frame}</Hsp_hit-frame>", f"      <Hsp_identity>{identity}</Hsp_identity>"]
    if rng.random() < 0.9:
        lines.append(f"      <Hsp_positive>{positive}</Hsp_positive>")
    if rng.random() < 0.8:
        lines.append(f"      <Hsp_gaps>{gaps}</Hsp_gaps>")
    lines += [f"      <Hsp_align-len>{n}</Hsp_align-len>", f"      <Hsp_qseq>{qseq}</Hsp_qseq>", f"      <Hsp_hseq>{hseq}</Hsp_hseq>"]
    if rng.random() < 0.9:
        lines.append(f"      <Hsp_midline>{midline}</Hsp_midline>")
    lines.append("    </Hsp>")
    return "\n".join(lines)

DESCRIPTIONS = ["Homo sapiens wingless-type MMTV integration site family member 2 (WNT2), transcript variant 1, mRNA", "hypothetical protein", "",
                "PREDICTED: uncharacterized protein LOC100 [Pan troglodytes] &gt;gi|2|ref|XP_2.1| similar to a rather long description that goes on for well over eighty columns of text",
                "Unknown (protein for IMAGE:3459481) [Homo sapiens]", "café au lait — non-ASCII", "tab\there  and   spaces"]

def document(program, queries=1, hits=3, run_query=True, mbstat=False, message=False, query_seq=False, dtd="http://www.ncbi.nlm.nih.gov/dtd/NCBI_BlastOutput.dtd", iteration_query=True):
    query_length = rng.randrange(400, 900)
    lines = ['<?xml version="1.0"?>', f'<!DOCTYPE BlastOutput PUBLIC "-//NCBI//NCBI BlastOutput/EN" "{dtd}">', "<BlastOutput>",
             f"  <BlastOutput_program>{program}</BlastOutput_program>", f"  <BlastOutput_version>{program.upper()} 2.2.27+</BlastOutput_version>",
             f"  <BlastOutput_reference>{REFERENCE}</BlastOutput_reference>", "  <BlastOutput_db>nr</BlastOutput_db>"]
    if run_query:
        lines += ["  <BlastOutput_query-ID>Query_1</BlastOutput_query-ID>", "  <BlastOutput_query-def>the first query, described</BlastOutput_query-def>",
                  f"  <BlastOutput_query-len>{query_length}</BlastOutput_query-len>"]
        if query_seq:
            lines.append("  <BlastOutput_query-seq>" + "".join(rng.choice(AA if PROTEIN_QUERY[program] else NT) for _ in range(query_length)) + "</BlastOutput_query-seq>")
    lines += ["  <BlastOutput_param>", "    <Parameters>"]
    if PROTEIN_QUERY[program] or PROTEIN_TARGET[program]:
        lines.append("      <Parameters_matrix>BLOSUM62</Parameters_matrix>")
    lines.append(f"      <Parameters_expect>{rng.choice(('10', '0.01', '1e-05', '1000'))}</Parameters_expect>")
    if program == "psiblast":
        lines.append("      <Parameters_include>0.002</Parameters_include>")
    if program in ("blastn", "megablast"):
        lines += ["      <Parameters_sc-match>1</Parameters_sc-match>", "      <Parameters_sc-mismatch>-2</Parameters_sc-mismatch>"]
    lines += ["      <Parameters_gap-open>11</Parameters_gap-open>", "      <Parameters_gap-extend>1</Parameters_gap-extend>", "      <Parameters_filter>L;m;</Parameters_filter>"]
    if rng.random() < 0.3:
        lines += ["      <Parameters_pattern>C-x(2)-C</Parameters_pattern>", "      <Parameters_entrez-query>txid9606[ORGN]</Parameters_entrez-query>"]
    lines += ["    </Parameters>", "  </BlastOutput_param>", "<BlastOutput_iterations>"]
    for q in range(1, queries + 1):
        lines += ["<Iteration>", f"  <Iteration_iter-num>{q}</Iteration_iter-num>"]
        if iteration_query:
            lines += [f"  <Iteration_query-ID>Query_{q}</Iteration_query-ID>", f"  <Iteration_query-def>{DESCRIPTIONS[(q + hits) % len(DESCRIPTIONS)]}</Iteration_query-def>",
                      f"  <Iteration_query-len>{query_length}</Iteration_query-len>"]
        nhits = hits if q != 2 else 0
        lines.append("<Iteration_hits>")
        for h in range(1, nhits + 1):
            target_length = rng.randrange(500, 5000)
            lines += ["<Hit>", f"  <Hit_num>{h}</Hit_num>", f"  <Hit_id>gi|{rng.randrange(10**6, 10**9)}|ref|NP_{h:06d}.{q}|</Hit_id>",
                      f"  <Hit_def>{DESCRIPTIONS[(h * 3 + q) % len(DESCRIPTIONS)]}</Hit_def>", f"  <Hit_accession>NP_{h:06d}</Hit_accession>", f"  <Hit_len>{target_length}</Hit_len>", "  <Hit_hsps>"]
            for n in range(1, rng.randrange(1, 4) + 1):
                lines.append(hsp_xml(program, n, query_length, target_length))
            lines += ["  </Hit_hsps>", "</Hit>"]
        lines.append("</Iteration_hits>")
        lines += ["  <Iteration_stat>", "    <Statistics>", f"      <Statistics_db-num>{rng.randrange(10**4, 10**8)}</Statistics_db-num>",
                  f"      <Statistics_db-len>{rng.randrange(10**7, 10**11)}</Statistics_db-len>", "      <Statistics_hsp-len>0</Statistics_hsp-len>",
                  f"      <Statistics_eff-space>{rng.choice(('0', '8.24e+10', '1234567890', '0.5'))}</Statistics_eff-space>", "      <Statistics_kappa>0.041</Statistics_kappa>",
                  "      <Statistics_lambda>0.267</Statistics_lambda>", "      <Statistics_entropy>0.14</Statistics_entropy>", "    </Statistics>", "  </Iteration_stat>"]
        if nhits == 0 or message:
            lines.append("  <Iteration_message>No hits found</Iteration_message>")
        lines.append("</Iteration>")
    lines.append("</BlastOutput_iterations>")
    if mbstat:
        lines += ["  <BlastOutput_mbstat>", "    <Statistics>", "      <Statistics_db-num>7</Statistics_db-num>", "      <Statistics_db-len>99</Statistics_db-len>",
                  "      <Statistics_hsp-len>0</Statistics_hsp-len>", "      <Statistics_eff-space>0</Statistics_eff-space>", "      <Statistics_kappa>-1</Statistics_kappa>",
                  "      <Statistics_lambda>1.37</Statistics_lambda>", "      <Statistics_entropy>1e-05</Statistics_entropy>", "    </Statistics>", "  </BlastOutput_mbstat>"]
    lines += ["</BlastOutput>", ""]
    return "\n".join(lines)

# ---------------------------------------------------------------------------------------------- recording
def num(x):
    """A number with its type: Python's int and float print differently, and a port has one number type."""
    if isinstance(x, bool) or x is None or isinstance(x, str):
        return x
    if isinstance(x, float):
        return {"f": repr(x)}
    return int(x)

def enc_seqrecord(r):
    if r is None:
        return None
    try:
        length = len(r)
    except TypeError:
        length = None
    return {"repr": repr(r), "len": length, "annotations": [[k, num(v)] for k, v in r.annotations.items()],
            "features": [[f.type, str(f.location), [[k, v] for k, v in f.qualifiers.items()]] for f in r.features]}

def enc_hsp(h):
    return {"num": getattr(h, "num", None), "score": num(h.score), "annotations": [[k, num(v)] for k, v in h.annotations.items()],
            "coordinates": [[int(x) for x in row] for row in h.coordinates], "target": enc_seqrecord(h.target), "query": enc_seqrecord(h.query),
            "repr": repr(h), "str": str(h)}

def enc_hit(h):
    out = {"num": getattr(h, "num", None), "target": enc_seqrecord(h.target), "hsps": [enc_hsp(x) for x in h], "repr": repr(h)}
    if hasattr(h, "targets"):
        out["targets"] = [enc_seqrecord(t) for t in h.targets]
    if len(h) > 0:
        out["str"] = str(h)
    return out

def enc_dict(d):
    return None if d is None else [[k, num(v)] for k, v in d.items()]

RUN = ("program", "version", "reference", "db", "param", "mbstat")
def enc_run(x):
    out = {}
    for key in RUN:
        if hasattr(x, key):
            value = getattr(x, key)
            out[key] = enc_dict(value) if isinstance(value, dict) else value
    return out

def enc_record(r):
    out = {"num": getattr(r, "num", None), "query": enc_seqrecord(r.query), "stat": enc_dict(getattr(r, "stat", None)), "message": getattr(r, "message", None),
           "hits": [enc_hit(h) for h in r], "repr": repr(r), "str": str(r), "run": enc_run(r)}
    return out

def exc(e):
    return {"type": type(e).__name__, "msg": str(e)}

class TextStream:
    def __init__(self, data): self.data = data.decode("latin-1")
    def read(self, n=-1): return "" if n == 0 else self.data

workdir = tempfile.mkdtemp()
os.chdir(workdir)
def on_disk(data, name="blast.xml"):
    with open(name, "wb") as stream:
        stream.write(data)
    return name

cases = []
def b(xml):
    return xml if isinstance(xml, bytes) else xml.encode("utf-8")

# The same document is read, written, read again and used in a dozen ways, so each text is kept once and the
# cases refer to it by number.
texts, numbered = [], {}
def ref(data):
    text = data.decode("latin-1")
    if text not in numbered:
        numbered[text] = len(texts)
        texts.append(text)
    return numbered[text]

def parse_case(kind, xml, light=False, text=False, keep=True):
    data = b(xml)
    out = {"kind": kind, "fn": "parse", "xml": ref(data) if keep else None, "light": light, "text": text}
    records = []
    try:
        parsed = Blast.parse(TextStream(data) if text else on_disk(data))
        out["header"] = {**enc_run(parsed), "query": enc_seqrecord(getattr(parsed, "query", None)), "repr": repr(parsed)}
        for record in parsed:
            records.append({"repr": repr(record), "hits": [repr(h) for h in record], "hsps": [[repr(x) for x in h] for h in record]} if light else enc_record(record))
        out["after"] = enc_run(parsed)
    except Exception as e:
        out["exc"] = exc(e)
    out["records"] = records
    cases.append(out)

def read_case(kind, xml, text=False):
    data = b(xml)
    out = {"kind": kind, "fn": "read", "xml": ref(data), "text": text}
    try:
        out["record"] = enc_record(Blast.read(TextStream(data) if text else on_disk(data)))
    except Exception as e:
        out["exc"] = exc(e)
    cases.append(out)

def use_case(xml, script):
    """Use one Records object as an iterator and as a list, step by step, saying what each step gave."""
    data = b(xml)
    steps = []
    try:
        records = Blast.parse(on_disk(data))
        for step in script:
            if step == "next":
                try:
                    steps.append(repr(next(records)))
                except StopIteration:
                    steps.append("StopIteration")
            elif step == "len":
                steps.append(len(records))
            elif step == "iterate":
                steps.append([repr(r) for r in records])
            elif step == "str":
                steps.append(str(records))
            elif step == "repr":
                steps.append(repr(records))
            elif step == "slice":
                part = records[:]
                steps.append([type(part).__name__, repr(part), [repr(r) for r in part.data], enc_run(part)])
            elif step == "slice1":
                part = records[1:]
                steps.append([type(part).__name__, [repr(r) for r in part.data], enc_run(part)])
            elif step == "mbstat":
                steps.append(enc_dict(getattr(records, "mbstat", None)))
            elif step == "close":
                records.__exit__(None, None, None)
                steps.append(None)
            else:
                steps.append(repr(records[int(step)]))
    except Exception as e:
        steps.append({"exc": exc(e)})
    cases.append({"kind": "use", "fn": "use", "xml": ref(data), "script": script, "steps": steps})

def record_case(xml):
    data = b(xml)
    record = Blast.parse(on_disk(data))[0]   # a document that cannot be read has no business here: let it stop the run
    out = {"kind": "record", "fn": "record", "xml": ref(data), "keys": record.keys()}
    probes = []
    ids = record.keys()
    for key in ids[:2] + ["no such id", 0, -1, len(record), -len(record) - 1, 1.5, None]:
        entry = {"key": key}
        try:
            entry["get"] = repr(record[key])
        except Exception as e:
            entry["get_exc"] = exc(e)
        entry["has"] = key in record
        try:
            entry["index"] = record.index(key)
        except Exception as e:
            entry["index_exc"] = exc(e)
        probes.append(entry)
    out["probes"] = probes
    out["slices"] = [[bounds, enc_record(record[slice(*bounds)])] for bounds in ([None, None], [1, None], [None, 2], [1, 2], [-2, None], [5, 99])]
    hit = record[0] if len(record) else None
    if hit is not None:
        gets = []
        for index in (0, -1, len(hit), -len(hit) - 1):
            try:
                gets.append([index, repr(hit[index])])
            except Exception as e:
                gets.append([index, {"exc": exc(e)}])
        out["hit"] = {"gets": gets, "slices": [[bounds, type(hit[slice(*bounds)]).__name__, repr(hit[slice(*bounds)]), [repr(x) for x in hit[slice(*bounds)]]] for bounds in ([None, None], [1, None], [None, 1])]}
    cases.append(out)

def write_case(kind, xml, fmt, text=False):
    data = b(xml)
    out = {"kind": kind, "fn": "write", "xml": ref(data), "fmt": fmt, "text": text}
    stream = io.StringIO() if text else io.BytesIO()
    try:
        records = Blast.parse(on_disk(data))
        out["count"] = Blast.write(records, stream, fmt)
    except Exception as e:
        out["exc"] = exc(e)
    if not text:
        out["written"] = ref(stream.getvalue())
    cases.append(out)
    return stream.getvalue() if not text and "exc" not in out else None

PROGRAMS = ("blastn", "megablast", "blastp", "blastx", "tblastn", "tblastx", "rpsblast", "psiblast")
GOOD = {}
for program in PROGRAMS:
    GOOD[program] = document(program, queries=3, hits=4, mbstat=program == "megablast", query_seq=program == "blastp")
    GOOD[program + "-bare"] = document(program, queries=2, hits=2, run_query=False)
GOOD["https"] = document("blastp", hits=2, dtd="https://www.ncbi.nlm.nih.gov/dtd/NCBI_BlastOutput.dtd")
GOOD["relative"] = document("blastn", hits=2, dtd="NCBI_BlastOutput.dtd")
GOOD["many-hits"] = document("blastp", queries=1, hits=40, run_query=False)
GOOD["one-hit"] = document("blastx", queries=1, hits=1)
GOOD["message"] = document("tblastn", queries=1, hits=2, message=True)
GOOD["no-iteration-query"] = document("blastp", queries=2, hits=2, iteration_query=False)

XML2 = {}
for name, xml in GOOD.items():
    parse_case("docs", xml)
    for fmt in ("XML", "xml2"):
        written = write_case("write", xml, fmt)
        if written is not None:
            parse_case("rewritten", written)
            if fmt == "xml2":
                XML2[name] = written.decode("utf-8")
                write_case("write", written, "XML2")
                write_case("write", written, "XML")
write_case("write", GOOD["blastp"], "Tabular")
write_case("write", GOOD["blastp"], "XML", text=True)

def swap(xml, old, new):
    assert old in xml, old
    return xml.replace(old, new, 1)

# Biopython writes a hit that was read from the original format without the <description> a real XML2 file wraps
# its names in, and a search space as the float it read; and because such a record has an iteration number, it
# opens an <Iteration> that it closes only for psiblast. Real XML2 has the wrapper, a whole number, and no
# <Iteration> outside psiblast, so those are put right here: these documents stand for BLAST's own XML2 output.
import re
def real_xml2(xml):
    if "<program>psiblast</program>" not in xml:
        xml = re.sub(r" *<Iteration>\n *<iter-num>\d+</iter-num>\n", "", xml)
    xml = re.sub(r"( *<id>.*?</accession>\n)", r"<description>\n<HitDescr>\n\1</HitDescr>\n</description>\n", xml, flags=re.S)
    return re.sub(r"<eff-space>[^<]*</eff-space>", lambda m: "<eff-space>%d</eff-space>" % rng.randrange(10**12), xml)
REAL = {name: real_xml2(xml) for name, xml in XML2.items()}
for name, xml in REAL.items():
    parse_case("xml2", xml)
    write_case("write", xml, "XML2")
    write_case("write", xml, "XML")

# What only XML2 has: several targets for one hit, with a taxon each; masked ranges of the query; strands in words.
x2 = REAL["blastp-bare"]
EXTRA = [
    swap(x2, "</HitDescr>", "<taxid>9606</taxid>\n<sciname>Homo sapiens</sciname>\n</HitDescr>\n<HitDescr><id>gi|2|second</id><accession>SECOND</accession><title>a second name for the same sequence</title><taxid>10090</taxid></HitDescr>"),
    swap(x2, "<hits>", "<query-masking><Range><from>5</from><to>20</to></Range></query-masking><query-masking><Range><from>31</from><to>40</to></Range></query-masking>\n<hits>"),
    swap(REAL["blastn-bare"], "<hit-to>", "<query-strand>Plus</query-strand><hit-strand>Plus</hit-strand><hit-to>"),
    swap(REAL["blastn-bare"], "<hit-to>", "<query-strand>Minus</query-strand><hit-to>"), swap(REAL["blastn-bare"], "<hit-to>", "<hit-strand>Minus</hit-strand><hit-to>"),
    swap(x2, "<description>", "<description></description><description>"), swap(x2, "<HitDescr>", "<HitDescr></HitDescr><HitDescr>"),
    swap(x2, "<expect>", "<cbs>2</cbs><query-gencode>1</query-gencode><db-gencode>11</db-gencode><expect>"),
    swap(x2, "<expect>", "<bl2seq-mode>1</bl2seq-mode><expect>"),
    swap(x2, "<eff-space>", "<eff-space>").replace("<eff-space>0.5<", "<eff-space>12<").replace("<eff-space>8.24e+10<", "<eff-space>8<"),
    swap(x2, "xs:schemaLocation", "xs:nope"), swap(x2, "http://www.ncbi.nlm.nih.gov http://www.ncbi.nlm.nih.gov/data_specs/schema_alt/NCBI_BlastOutput2.xsd", "onlyone"),
    swap(x2, 'xmlns="http://www.ncbi.nlm.nih.gov"', 'xmlns="http://example.org"'), swap(x2, "NCBI_BlastOutput2.xsd", "NoSuch.xsd"),
    swap(x2, "<program>blastp</program>", "<program>blastp</program><error><Err><code>1</code><message>m</message></Err></error>"),
]
for xml in EXTRA:
    parse_case("xml2", xml)
    write_case("write", xml, "XML2")
    write_case("write", xml, "XML")

# ---------------------------------------------------------------------------------------------- what is not right
N = document("blastn", queries=2, hits=2)
P = document("blastp", queries=1, hits=2, query_seq=True)
ODD = [
    "", " ", "junk", "<a/>", "<a>\n<b/></a>\n", "<?xml version='1.0'?>", "<?xml version='1.0'?><a/>", "<html><body>CPU usage limit was exceeded</body></html>",
    N.replace('<?xml version="1.0"?>\n', ""), swap(N, "http://www.ncbi.nlm.nih.gov/dtd/NCBI_BlastOutput.dtd", "NCBI_BlastOutput.mod.dtd"), swap(N, "-//NCBI//NCBI BlastOutput/EN", "-//NCBI//Other/EN"),
    swap(N, '<!DOCTYPE BlastOutput PUBLIC "-//NCBI//NCBI BlastOutput/EN" "http://www.ncbi.nlm.nih.gov/dtd/NCBI_BlastOutput.dtd">\n', ""),
    swap(N, "<BlastOutput_program>blastn</BlastOutput_program>", "<BlastOutput_program>blastz</BlastOutput_program>"), swap(N, "<BlastOutput_program>blastn</BlastOutput_program>", ""),
    swap(N, "<BlastOutput_db>nr</BlastOutput_db>", "<BlastOutput_db>nr</BlastOutput_db><BlastOutput_unknown>x</BlastOutput_unknown>"), swap(N, "<BlastOutput_db>nr</BlastOutput_db>", "<BlastOutput_db>n<b>r</b></BlastOutput_db>"),
    swap(N, "<BlastOutput_db>nr</BlastOutput_db>", "stray text<BlastOutput_db>nr</BlastOutput_db>"), swap(N, "<Hsp_query-frame>1</Hsp_query-frame>", "<Hsp_query-frame>2</Hsp_query-frame>"),
    swap(N, "<Hsp_hit-frame>", "<Hsp_hit-frame>3"), swap(N, "<Hsp_align-len>", "<Hsp_align-len>1"), swap(N, "<Hsp_identity>", "<Hsp_identity>x"), swap(N, "<Hsp_bit-score>", "<Hsp_bit-score>x"),
    swap(N, "<Hsp_query-from>", "<Hsp_query-from>9"), swap(N, "<Hsp_hit-from>", "<Hsp_hit-from>9"), swap(N, "<Hit_len>", "<Hit_len>x"), swap(N, "<Hit_len>", "<Hit_len>1"),
    swap(N, "</Hsp>", "</Hsp></Hsp>"), swap(N, "</Hit>", ""), swap(N, "</BlastOutput_iterations>", ""), swap(N, "</BlastOutput>", ""), swap(N, "</BlastOutput>\n", "</BlastOutput>\n<more/>"),
    swap(N, "<Iteration_query-len>", "<Iteration_query-len>-"), swap(N, "<Parameters_expect>", "<Parameters_expect>e"), swap(N, "<Statistics_eff-space>", "<Statistics_eff-space>x"),
    swap(N, "<Hsp_num>1</Hsp_num>", ""), swap(N, "<Hsp_score>", "<Hsp_scor>").replace("</Hsp_score>", "</Hsp_scor>", 1), swap(N, "<Hit_num>1</Hit_num>", ""), swap(N, "<Iteration_iter-num>1</Iteration_iter-num>", ""),
    swap(N, "<Hit_id>", "<Hit_id>&amp;&lt;&#x41;"), swap(N, "<Hit_def>", "<Hit_def><![CDATA[<raw> & ]]>"), swap(N, "<Hit_def>", "<Hit_def>&undefined;"), swap(N, "<Hsp_qseq>", "<Hsp_qseq>é"),
    swap(P, "<Hsp_qseq>", "<Hsp_qseq> "), swap(P, "<BlastOutput_query-seq>", "<BlastOutput_query-seq>A"), swap(P, "<Hsp_positive>", "<Hsp_density>3</Hsp_density><Hsp_positive>"),
    swap(P, "<Hsp_query-to>", "<Hsp_pattern-from>1</Hsp_pattern-from><Hsp_pattern-to>9</Hsp_pattern-to><Hsp_query-to>"), swap(P, "Sch&amp;auml;ffer", "Sch&amp;#228;ffer &amp;notanentity; &amp;amp &amp;#x110000; &amp;#128; &amp;#0;"),
    swap(document("blastx", hits=1), "<Hsp_query-from>", "<Hsp_query-from>1"), swap(document("tblastn", hits=1), "<Hsp_hit-to>", "<Hsp_hit-to>1"), swap(document("tblastx", hits=1), "<Hsp_query-frame>", "<Hsp_query-frame>-"),
    document("blastp", queries=1, hits=0), document("blastp", queries=2, hits=1, run_query=False, iteration_query=False),
    N.replace("\n", "\r\n"), "﻿" + N, N.replace('<?xml version="1.0"?>', '<?xml version="1.0" encoding="ISO-8859-1"?>'),
]
for xml in ODD:
    parse_case("odd", xml)
    read_case("odd", xml)
for name in ("one-hit", "blastp", "blastn-bare", "message"):
    read_case("read", GOOD[name])
read_case("read", REAL["blastp-bare"])
read_case("read", real_xml2(write_case("write", document("blastp", queries=1, hits=2, run_query=False), "XML2").decode("utf-8")))
parse_case("docs", N, text=True)
read_case("read", N, text=True)

for script in (["next", "next", "next", "next", "next"], ["len", "0", "2", "-1", "3", "iterate", "iterate"], ["next", "len", "next", "iterate", "0"], ["iterate", "len", "iterate", "next"],
               ["slice", "next", "iterate"], ["next", "slice", "slice1"], ["str"], ["repr", "mbstat", "iterate", "mbstat"], ["next", "close", "next"], ["close", "len"], ["len", "close", "iterate", "next"],
               ["next", "next", "next", "len", "iterate"]):
    use_case(GOOD["megablast"], script)
    use_case(GOOD["many-hits"], script)
for name in ("blastp", "many-hits", "blastn-bare", "one-hit"):
    record_case(GOOD[name])
record_case(REAL["blastp-bare"])

# ---------------------------------------------------------------------------------------------- one character at a time
ALPHABET = '<>/&;="\' x-0\n'
SEEDS = {"blastn": document("blastn", queries=2, hits=2), "blastx": document("blastx", queries=1, hits=2),
         "tblastn2": real_xml2(write_case("write", document("tblastn", queries=2, hits=2, run_query=False), "XML2").decode("utf-8")),
         "blastp2": real_xml2(write_case("write", document("blastp", queries=1, hits=3, run_query=False), "XML2").decode("utf-8"))}
def edited(seed, how, i, ch):
    """One edit of a text: a character dropped, put in or replaced, or everything from a place on cut off."""
    if how == 0:
        return seed[:i] + seed[i + 1:]
    if how == 1:
        return seed[:i] + ch + seed[i:]
    if how == 2:
        return seed[:i] + ch + seed[i + 1:]
    return seed[:i]
for name, seed in SEEDS.items():
    for _ in range(230):
        edit = [rng.randrange(4), rng.randrange(len(seed) + 1), rng.choice(ALPHABET)]
        # The text is the seed with one edit, so that is what is kept: the port makes the same edit.
        parse_case("fuzz", edited(seed, *edit), light=True, keep=False)
        cases[-1]["xml"] = {"seed": name, "edit": edit}

# ---------------------------------------------------------------------------------------------- html
def reference_out(text):
    try:
        return html.escape(text).encode("ASCII", "htmlentityreplace").decode("ascii")
    except Exception as e:
        return {"exc": exc(e)}
HTML = ["plain", "Sch&auml;ffer", "&amp;&lt;&gt;&quot;&apos;", "&auml", "&notit;", "&notin;", "&notinE;x", "&#228;", "&#xE4;", "&#XE4", "&#0;", "&#128;", "&#x80;", "&#x110000;", "&#xD800;", "&#1;", "&#65533;",
        "&#999999999999999999999;", "&", "&;", "&#;", "&#x;", "a&b", "&ampamp;", "&AMP;", "&Aacute;&aacute;", "&NotEqualTilde;", "&nvlt;", "x &lt y", "&#38;#38;", "&gt&lt", "é — éè", "<\"'>&", "naïve", "Δ"]
html_cases = [{"text": t, "unescape": html.unescape(t), "escape": html.escape(t), "reference": reference_out(t)} for t in HTML]

os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump({"biopython": Bio.__version__, "called": sorted(CALLED), "texts": texts, "seeds": {k: b(v).decode("latin-1") for k, v in SEEDS.items()}, "cases": cases, "html": html_cases},
          open(OUT, "w"), ensure_ascii=True, separators=(",", ":"))
import collections
print(len(cases), "cases", dict(collections.Counter(c["kind"] for c in cases)), "->", OUT)
print(collections.Counter((c["kind"], c.get("exc", {}).get("type"), c.get("exc", {}).get("msg", "")[:50]) for c in cases if c["kind"] in ("docs", "rewritten", "write", "xml2", "read")).most_common(40))
