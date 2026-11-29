"""Golden cases for Bio.SearchIO's functions and its BLAST formats -> packages/searchio/test/golden/blast.json

Bio.SearchIO.parse, read, write, convert and to_dict, over the two formats BLAST writes for programs to read:
its tabular output ("blast-tab": -outfmt 6, and 7 with comments) and its XML ("blast-xml": -outfmt 5).

The files are made here, not collected: each HSP is a random gapped alignment, and its coordinates and counts
are worked out from it, so that the files are ones BLAST could have written. Then they are spoiled, a line at a
time, because most of what a reader does is decide what to make of a file that is not quite right.

  parse     every QueryResult of a file, with everything in it — or the ones before the fault, and the fault
  read      the one QueryResult of a file, or why there is not exactly one
  write     QueryResults read from one file, perhaps altered, written in either format: the text, to the character
  convert   one file to another
  todict    QueryResults by key
  format    what each function says of a format it does not know

A text is stored once and cases point to it; a spoiled file is stored as the file and what was done to it.
"""
import io, json, os, random, signal, tempfile, warnings
import Bio
from Bio import SearchIO
from Bio.SeqRecord import SeqRecord

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "packages", "searchio", "test", "golden", "blast.json")
rng = random.Random(20261128)
TMP = tempfile.mkdtemp()

# Which of Bio.SearchIO's functions the cases call: the checklist ticks a function only if a case exercised it.
USED = set()

# ---------------------------------------------------------------------------------------------- files
AA = "ACDEFGHIKLMNPQRSTVWY"
NT = "ACGT"

def aligned(n, alphabet):
    """Two rows of a gapped alignment, n columns, no gap in the first or last column and never in both rows at once."""
    q, h = [], []
    for i in range(n):
        r = rng.random()
        a = rng.choice(alphabet)
        if 0 < i < n - 1 and r < 0.08:
            q.append("-"); h.append(a)
        elif 0 < i < n - 1 and r < 0.16:
            q.append(a); h.append("-")
        else:
            q.append(a); h.append(a if rng.random() < 0.75 else rng.choice(alphabet))
    return "".join(q), "".join(h)

PROTEIN_QUERY = {"blastn": False, "megablast": False, "blastp": True, "blastx": False, "tblastn": True, "tblastx": False, "rpsblast": True}
PROTEIN_TARGET = {"blastn": False, "megablast": False, "blastp": True, "blastx": True, "tblastn": False, "tblastx": False, "rpsblast": True}
DESCRIPTIONS = ["Homo sapiens wingless-type MMTV integration site family member 2 (WNT2), mRNA", "hypothetical protein", "",
                "PREDICTED: protein LOC100 [Pan troglodytes] &gt;gi|2|ref|XP_2.1| similar to another  &gt;gi|3|gb|AAA3.1|", "Unknown (protein for IMAGE:3459481) [Homo sapiens]",
                "it's &quot;quoted&quot; &amp; 5 &lt; 6", "two  spaces and a tab\there"]

def hsp_xml(program, num, query_length, target_length):
    protein = PROTEIN_QUERY[program] or PROTEIN_TARGET[program] or program == "tblastx"
    n = rng.randrange(8, 36)
    qseq, hseq = aligned(n, AA if protein else NT)
    qlen, hlen = len(qseq.replace("-", "")), len(hseq.replace("-", ""))
    qmul = 3 if program in ("blastx", "tblastx") else 1
    hmul = 3 if program in ("tblastn", "tblastx") else 1
    start = rng.randrange(query_length - qmul * qlen)
    query_from, query_to = start + 1, start + qmul * qlen
    start = rng.randrange(target_length - hmul * hlen)
    hit_from, hit_to = start + 1, start + hmul * hlen
    query_frame = rng.choice((-3, -2, -1, 1, 2, 3)) if qmul == 3 else (1 if program in ("blastn", "megablast") else 0)
    hit_frame = rng.choice((-3, -2, -1, 1, 2, 3)) if hmul == 3 else (rng.choice((1, -1)) if program in ("blastn", "megablast") else 0)
    if program in ("blastn", "megablast") and hit_frame == -1:
        hit_from, hit_to = hit_to, hit_from
    identity = sum(a == b for a, b in zip(qseq, hseq))
    gaps = qseq.count("-") + hseq.count("-")
    if protein:
        midline = "".join(a if a == b else ("+" if "-" not in (a, b) and rng.random() < 0.3 else " ") for a, b in zip(qseq, hseq))
    else:
        midline = "".join("|" if a == b else " " for a, b in zip(qseq, hseq))
    bits = rng.choice((round(rng.uniform(20, 99), 1), round(rng.uniform(100, 900), 3), round(rng.uniform(10000, 30000), 1), float(rng.randrange(30, 300))))
    evalue = rng.choice(("0", "%.5e" % rng.uniform(1e-120, 1e-3), "%.4g" % rng.uniform(0.001, 9), "1e-190", "3.2e-150", "0.05", "0.5", "42"))
    lines = ["        <Hsp>", f"          <Hsp_num>{num}</Hsp_num>", f"          <Hsp_bit-score>{bits}</Hsp_bit-score>", f"          <Hsp_score>{rng.randrange(40, 2000)}</Hsp_score>",
             f"          <Hsp_evalue>{evalue}</Hsp_evalue>", f"          <Hsp_query-from>{query_from}</Hsp_query-from>", f"          <Hsp_query-to>{query_to}</Hsp_query-to>",
             f"          <Hsp_hit-from>{hit_from}</Hsp_hit-from>", f"          <Hsp_hit-to>{hit_to}</Hsp_hit-to>"]
    if rng.random() < 0.1:
        lines += ["          <Hsp_pattern-from>3</Hsp_pattern-from>", "          <Hsp_pattern-to>9</Hsp_pattern-to>"]
    lines += [f"          <Hsp_query-frame>{query_frame}</Hsp_query-frame>", f"          <Hsp_hit-frame>{hit_frame}</Hsp_hit-frame>", f"          <Hsp_identity>{identity}</Hsp_identity>",
              f"          <Hsp_positive>{identity + midline.count('+')}</Hsp_positive>"]
    if rng.random() < 0.8:
        lines.append(f"          <Hsp_gaps>{gaps}</Hsp_gaps>")
    lines.append(f"          <Hsp_align-len>{n}</Hsp_align-len>")
    if rng.random() < 0.1:
        lines.append("          <Hsp_density>0.5</Hsp_density>")
    lines += [f"          <Hsp_qseq>{qseq}</Hsp_qseq>", f"          <Hsp_hseq>{hseq}</Hsp_hseq>"]
    if rng.random() < 0.9:
        lines.append(f"          <Hsp_midline>{midline}</Hsp_midline>")
    lines.append("        </Hsp>")
    return lines

def document(program, queries=1, hits=3, run_query=True, iteration_query=True, ids="gi", query_ids="Query_", duplicate=False, version=None):
    """A BLAST XML file, as a list of lines."""
    query_length = rng.randrange(400, 900)
    lines = ['<?xml version="1.0"?>', '<!DOCTYPE BlastOutput PUBLIC "-//NCBI//NCBI BlastOutput/EN" "http://www.ncbi.nlm.nih.gov/dtd/NCBI_BlastOutput.dtd">', "<BlastOutput>",
             f"  <BlastOutput_program>{program}</BlastOutput_program>", f"  <BlastOutput_version>{version or program.upper() + ' 2.2.27+'}</BlastOutput_version>",
             "  <BlastOutput_reference>Altschul et al. (1997), &quot;Gapped BLAST and PSI-BLAST&quot;, Nucleic Acids Res. 25:3389-3402.</BlastOutput_reference>", "  <BlastOutput_db>db/nr one</BlastOutput_db>"]
    if run_query:
        lines += ["  <BlastOutput_query-ID>Query_1</BlastOutput_query-ID>", "  <BlastOutput_query-def>first the query, described</BlastOutput_query-def>",
                  f"  <BlastOutput_query-len>{query_length}</BlastOutput_query-len>"]
    lines += ["  <BlastOutput_param>", "    <Parameters>"]
    if PROTEIN_QUERY[program] or PROTEIN_TARGET[program]:
        lines.append("      <Parameters_matrix>BLOSUM62</Parameters_matrix>")
    lines.append(f"      <Parameters_expect>{rng.choice(('10', '0.01', '1e-05', '1000', '1e+20'))}</Parameters_expect>")
    if program in ("blastn", "megablast"):
        lines += ["      <Parameters_sc-match>1</Parameters_sc-match>", "      <Parameters_sc-mismatch>-2</Parameters_sc-mismatch>"]
    lines += ["      <Parameters_gap-open>11</Parameters_gap-open>", "      <Parameters_gap-extend>1</Parameters_gap-extend>", "      <Parameters_filter>L;m;</Parameters_filter>"]
    if rng.random() < 0.3:
        lines += ["      <Parameters_pattern>C-x(2)-C</Parameters_pattern>", "      <Parameters_entrez-query>txid9606[ORGN]</Parameters_entrez-query>", "      <Parameters_include>0.002</Parameters_include>"]
    lines += ["    </Parameters>", "  </BlastOutput_param>", "  <BlastOutput_iterations>"]
    for q in range(1, queries + 1):
        lines += ["    <Iteration>", f"      <Iteration_iter-num>{q}</Iteration_iter-num>"]
        if iteration_query:
            qid = f"{query_ids}{q}" if query_ids in ("Query_", "lcl|") else f"{query_ids}{q}.1"
            lines += [f"      <Iteration_query-ID>{qid}</Iteration_query-ID>", f"      <Iteration_query-def>{['seq%d the  %dth query' % (q, q), 'lonely', '', DESCRIPTIONS[5]][(q + hits) % 4]}</Iteration_query-def>",
                      f"      <Iteration_query-len>{query_length}</Iteration_query-len>"]
        nhits = hits if q != 2 else 0
        lines.append("      <Iteration_hits>")
        for h in range(1, nhits + 1):
            target_length = rng.randrange(500, 5000)
            hit_id = {"gi": f"gi|{rng.randrange(10**6, 10**9)}|ref|NP_{h:06d}.{q}|", "ord": f"gnl|BL_ORD_ID|{h - 1}", "plain": f"hit{h}"}[ids]
            if duplicate and h > 1:
                hit_id = "gi|7|ref|NP_000007.1|" if ids != "ord" else hit_id
            hit_def = DESCRIPTIONS[(h * 3 + q) % len(DESCRIPTIONS)]
            if ids == "ord":
                hit_def = ("same" if duplicate else f"real{h}") + ("" if h == 3 else " " + hit_def)
            lines += ["        <Hit>", f"          <Hit_num>{h}</Hit_num>", f"          <Hit_id>{hit_id}</Hit_id>",
                      f"          <Hit_def>{hit_def}</Hit_def>", f"          <Hit_accession>NP_{h:06d}</Hit_accession>", f"          <Hit_len>{target_length}</Hit_len>", "          <Hit_hsps>"]
            for n in range(1, rng.randrange(1, 3) + 1):
                lines += hsp_xml(program, n, query_length, target_length)
            lines += ["          </Hit_hsps>", "        </Hit>"]
        lines.append("      </Iteration_hits>")
        if rng.random() < 0.9:
            lines += ["      <Iteration_stat>", "        <Statistics>", f"          <Statistics_db-num>{rng.randrange(10**4, 10**8)}</Statistics_db-num>",
                      f"          <Statistics_db-len>{rng.randrange(10**7, 10**11)}</Statistics_db-len>", "          <Statistics_hsp-len>0</Statistics_hsp-len>",
                      f"          <Statistics_eff-space>{rng.choice(('0', '8.24e+10', '1234567890', '0.5', '1e+22'))}</Statistics_eff-space>", "          <Statistics_kappa>0.041</Statistics_kappa>",
                      "          <Statistics_lambda>0.267</Statistics_lambda>", "          <Statistics_entropy>0.14</Statistics_entropy>", "        </Statistics>", "      </Iteration_stat>"]
        if nhits == 0:
            lines.append("      <Iteration_message>No hits found</Iteration_message>")
        lines.append("    </Iteration>")
    lines += ["  </BlastOutput_iterations>", "</BlastOutput>", ""]
    return lines

LONG = {'qseqid': 'query id', 'qacc': 'query acc.', 'qaccver': 'query acc.ver', 'qlen': 'query length', 'sseqid': 'subject id', 'sacc': 'subject acc.', 'saccver': 'subject acc.ver',
        'slen': 'subject length', 'length': 'alignment length', 'bitscore': 'bit score', 'score': 'score', 'evalue': 'evalue', 'nident': 'identical', 'pident': '% identity',
        'positive': 'positives', 'ppos': '% positives', 'mismatch': 'mismatches', 'gaps': 'gaps', 'qstart': 'q. start', 'qend': 'q. end', 'sstart': 's. start', 'send': 's. end',
        'qframe': 'query frame', 'sframe': 'sbjct frame', 'frames': 'query/sbjct frames', 'qseq': 'query seq', 'sseq': 'subject seq', 'gapopen': 'gap opens', 'qgi': 'query gi',
        'sallseqid': 'subject ids', 'sgi': 'subject gi', 'sallgi': 'subject gis', 'btop': 'BTOP', 'sallacc': 'subject accs.', 'staxids': 'subject tax ids',
        'sscinames': 'subject sci names', 'scomnames': 'subject com names', 'sblastnames': 'subject blast names', 'sskingdoms': 'subject super kingdoms', 'stitle': 'subject title',
        'salltitles': 'subject titles', 'sstrand': 'subject strand', 'qcovs': '% subject coverage', 'qcovhsp': '% hsp coverage'}
STD = ['qseqid', 'sseqid', 'pident', 'length', 'mismatch', 'gapopen', 'qstart', 'qend', 'sstart', 'send', 'evalue', 'bitscore']
ALL_FIELDS = list(LONG)

def tab_file(fields, queries=2, hits=2, comments=False, protein=False, rid=False, program="BLASTN", empty_second=True):
    """A BLAST tabular file with the given columns, as a list of lines."""
    lines = []
    for q in range(1, queries + 1):
        qv = {"qseqid": f"gi|{1000 + q}|ref|NM_{q:06d}.2|", "qacc": f"NM_{q:06d}", "qaccver": f"NM_{q:06d}.2", "qlen": rng.randrange(200, 900), "qgi": 1000 + q}
        rows = []
        nhits = 0 if (q == 2 and comments and empty_second) else hits
        for h in range(1, nhits + 1):
            ids = [f"gi|{5000 + 10 * q + h}|ref|NP_{h:06d}.{q}|", f"gi|{7000 + h}|gb|AAA{h}.1|"][: 1 + (h % 2)]
            hv = {"sseqid": ids[0], "sallseqid": ";".join(ids), "sacc": f"NP_{h:06d}", "saccver": f"NP_{h:06d}.{q}", "sallacc": ";".join(f"ACC{i}" for i in range(len(ids))),
                  "sgi": 5000 + 10 * q + h, "sallgi": ";".join(str(7000 + i) for i in range(len(ids))), "slen": rng.randrange(300, 5000), "staxids": "9606;10090" if h % 2 else "N/A",
                  "sscinames": "Homo sapiens;Mus musculus" if h % 2 else "N/A", "scomnames": "human;house mouse" if h % 2 else "N/A", "sblastnames": "primates;rodents",
                  "sskingdoms": "Eukaryota", "stitle": f"title of hit {h}, described", "salltitles": "first title<>second title" if h % 2 else "only title",
                  "sstrand": "N/A" if protein else rng.choice(("plus", "minus")), "qcovs": rng.randrange(5, 101)}
            for _ in range(rng.randrange(1, 3)):
                n = rng.randrange(8, 30)
                qseq, hseq = aligned(n, AA if protein else NT)
                qlen, hlen = len(qseq.replace("-", "")), len(hseq.replace("-", ""))
                qs = rng.randrange(1, 150); ss = rng.randrange(1, 250)
                qstart, qend, sstart, send = qs, qs + qlen - 1, ss, ss + hlen - 1
                if not protein and rng.random() < 0.4:
                    sstart, send = send, sstart
                if not protein and rng.random() < 0.1:
                    qstart, qend = qend, qstart
                ident = sum(a == b for a, b in zip(qseq, hseq))
                gaps = qseq.count("-") + hseq.count("-")
                pos = ident + rng.randrange(0, n - ident - gaps + 1)
                qframe, sframe = (0, 0) if protein else (1, -1 if sstart > send else 1)
                sv = {"bitscore": rng.choice(("%.1f" % rng.uniform(20, 99), "%d" % rng.uniform(100, 900), "1.234e+04")), "score": rng.randrange(40, 2000),
                      "evalue": rng.choice(("0.0", "%.0e" % rng.uniform(1e-120, 1e-4), "%.3f" % rng.uniform(0.001, 0.09), "%.2f" % rng.uniform(0.1, 0.9), "%.1f" % rng.uniform(1, 9), "42", "2e-150")),
                      "nident": ident, "pident": "%.2f" % (100 * ident / n), "positive": pos, "ppos": "%.2f" % (100 * pos / n), "mismatch": n - ident - gaps, "gaps": gaps,
                      "gapopen": sum(1 for s in (qseq, hseq) for i in range(1, len(s)) if s[i] == "-" and s[i - 1] != "-"), "btop": "".join(a + b if a != b else "1" for a, b in zip(qseq, hseq)),
                      "qcovhsp": rng.randrange(1, 101), "length": n, "qstart": qstart, "qend": qend, "sstart": sstart, "send": send, "qframe": qframe, "sframe": sframe,
                      "frames": f"{qframe}/{sframe}", "qseq": qseq, "sseq": hseq}
                rows.append("\t".join(str({**qv, **hv, **sv}.get(f, "x")) for f in fields))
        if comments:
            lines += [f"# {program} 2.2.27+", f"# Query: {qv['qseqid']}" + ("" if q % 3 == 0 else f" query {q}, described")]
            if rid:
                lines.append("# RID: X3R7GAUS014")
            lines.append("# Database: db/minirefseq_mrna")
            if rows:
                lines.append("# Fields: " + ", ".join(LONG.get(f, f) for f in fields))
            lines.append(f"# {nhits} hits found")
        lines += rows
    if comments:
        lines.append(f"# BLAST processed {queries} queries")
    lines.append("")
    return lines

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

class Hang(Exception):
    pass
def alarm(*_):
    raise Hang()
signal.signal(signal.SIGALRM, alarm)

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
        signal.setitimer(signal.ITIMER_REAL, 5)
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
    try:
        case["out"] = dump(SearchIO.read(on_disk(text), fmt, **(opts or {})), True)
    except Exception as e:
        case["exc"] = exc(e)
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
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            qresults = list(SearchIO.parse(on_disk(text), in_fmt, **in_opts))
    except Exception:
        return None                                  # a file that cannot be read has nothing to write
    if take is not None:
        qresults = qresults[:take]
    alter(qresults, edits)                           # raises, to the caller, if the edits cannot follow each other
    handle = io.StringIO()
    case = {"kind": "write", "in": in_fmt, "src": src, "in_opts": in_opts, "fmt": out_fmt, "opts": out_opts or {}, "edits": list(edits), "single": single, "take": take}
    if single and not qresults:
        return None
    try:
        case["counts"] = list(SearchIO.write(qresults[0] if single else qresults, handle, out_fmt, **(out_opts or {})))
    except Exception as e:
        case["exc"] = exc(e)
    case["written"] = ref(handle.getvalue())
    cases.append(case)
    return handle.getvalue() if "exc" not in case else None

def convert_case(lines, in_fmt, in_opts, out_fmt, out_opts=None):
    USED.add("convert")
    src, text = source(lines)
    handle = io.StringIO()
    case = {"kind": "convert", "in": in_fmt, "src": src, "in_opts": in_opts, "fmt": out_fmt, "opts": out_opts or {}}
    try:
        case["counts"] = list(SearchIO.convert(on_disk(text), in_fmt, handle, out_fmt, in_kwargs=in_opts or None, out_kwargs=out_opts))
    except Exception as e:
        case["exc"] = exc(e)
    case["written"] = ref(handle.getvalue())
    cases.append(case)

KEYS = {"upper": lambda q: q.id.upper(), "same": lambda q: "same", "len": lambda q: len(q), "desc": lambda q: q.description}
def todict_case(lines, fmt, opts, key=None):
    USED.add("to_dict")
    src, text = source(lines)
    case = {"kind": "todict", "fmt": fmt, "src": src, "opts": opts, "key": key}
    try:
        d = SearchIO.to_dict(SearchIO.parse(on_disk(text), fmt, **opts), **({"key_function": KEYS[key]} if key else {}))
        case["out"] = [[enc(k), str(v)] for k, v in d.items()]
    except Exception as e:
        case["exc"] = exc(e)
    cases.append(case)

# ---------------------------------------------------------------------------------------------- blast-xml
RAW = [{}, {"use_raw_query_ids": True}, {"use_raw_hit_ids": True}, {"use_raw_query_ids": True, "use_raw_hit_ids": True}]
xml_docs = []
for program in PROTEIN_QUERY:
    for variant in range(4):
        doc = document(program, queries=1 + variant % 3, hits=(3, 2, 1, 0)[variant], run_query=variant != 1, ids=("gi", "ord", "plain", "gi")[variant],
                       query_ids=("Query_", "lcl|", "gi|99|gb|Q", "Query_")[(variant + len(program)) % 4])
        xml_docs.append(doc)
        for opts in RAW if variant < 2 else RAW[:1]:
            parse_case(doc, "blast-xml", opts)
# The queries named only at the head of the file; hits BLAST found twice; versions that are not versions.
fallback = document("blastp", queries=2, hits=2, iteration_query=False)
parse_case(fallback, "blast-xml")
parse_case(document("blastp", queries=1, hits=1, iteration_query=False, run_query=False), "blast-xml")
for ids, hits in (("gi", 3), ("gi", 2), ("ord", 3), ("ord", 2)):
    twice = document("blastn", queries=3, hits=hits, ids=ids, duplicate=True)
    xml_docs.append(twice)
    for opts in RAW:
        parse_case(twice, "blast-xml", opts)
for version in ("BLASTP 2.2.26+", "blastp 2.2.18 [Mar-02-2008]", "BLASTP 2.2.28", "2.10.1+", "no numbers here", ""):
    parse_case(document("blastp", version=version), "blast-xml")
parse_case(document("psiblast" if False else "rpsblast", queries=3, hits=1), "blast-xml")
for text in (["<BlastOutput>", "</BlastOutput>", ""], ["<BlastOutput><BlastOutput_iterations><Iteration></Iteration></BlastOutput_iterations></BlastOutput>"],
             ["<a><Iteration><Iteration_query-ID>q</Iteration_query-ID><Iteration_query-def>d</Iteration_query-def><Iteration_query-len>5</Iteration_query-len></Iteration>",
              "<Iteration><Iteration_query-ID>q2</Iteration_query-ID><Iteration_query-def/><Iteration_query-len> 7 </Iteration_query-len><Iteration_hits>",
              "<Hit><Hit_id>h</Hit_id><Hit_def>d</Hit_def></Hit><Hit><Hit_id>h2</Hit_id><Hit_def>d2  e &gt;x  y</Hit_def><Hit_hsps><Hsp/><Hsp><Hsp_qseq>AC</Hsp_qseq></Hsp></Hit_hsps></Hit>",
              "</Iteration_hits></Iteration></a>"],
             [""], ["not xml at all"], ["<BlastOutput>", "  <BlastOutput_program>blastp"], ['<?xml version="1.0"?>', "<BlastOutput><BlastOutput_version>x 1.2.3</BlastOutput_version></Wrong>"]):
    parse_case(text, "blast-xml")
    read_case(text, "blast-xml")

# A file with one line gone, or one value that is not what it should be, or cut short.
small = [document("blastn", queries=2, hits=2, ids="ord"), document("tblastn", queries=3, hits=1), document("blastx", queries=1, hits=2, iteration_query=False)]
for doc in small:
    parse_case(doc, "blast-xml", light=True)
    for i in range(len(doc) - 1):
        parse_case(doc, "blast-xml", edit=("del", i, None), light=True)
    for i in range(len(doc) - 1):
        line = doc[i]
        if ">" in line and "</" in line and rng.random() < 0.6:
            tag_end = line.index(">") + 1
            new = line[:tag_end] + rng.choice(("", "x", "-5", "1.5", " 7 ", "0", "Query_9", "lcl|1 x y", "9" * 15)) + line[line.index("</"):]
            parse_case(doc, "blast-xml", edit=("sub", i, new), light=True)
    for _ in range(25):
        i = rng.randrange(len(doc) - 1)
        parse_case(doc, "blast-xml", edit=("cut", i, rng.randrange(len(doc[i]) + 1)), light=True)

# The document type declaration, cut off at every character and written wrongly: a reader that does not load the
# DTD still has to say of a broken declaration what expat says.
for i in range(len(small[0][1]) + 1):
    parse_case(small[0], "blast-xml", edit=("cut", 1, i), light=True)
for text in ('<!DOCTYPE a SYSTEM', '<!DOCTYPE a SYSTEM ', '<!DOCTYPE a SYSTEM "x" ', '<!DOCTYPE a SYSTEM "x" y', '<!DOCTYPE a PUBLIC "x" "y" z', '<!DOCTYPE a b', '<!DOCTYPE a b ><a/>',
             '<!DOCTYPE a SYSTEMx', "<!DOCTYPE a PUBLIC 'x", '<!DOCTYPE a PUBLIC "x"', '<!DOCTYPE', '<!DOCTYPE ', '<!DOCTYPE a:b', '<!DOCTYPE a SYSTEM "x"><BlastOutput/>',
             '<!DOCTYPE a PUBLIC "x" "y" z><a/>', '<!DOCTYPE a><a/>', '<!DOCTYPE a [<!ELEMENT a ANY>]><a/>', '<!DOCTYPE a SYSTEM "x" [<!ENTITY SYSTEM "y">] ><a/>'):
    parse_case([text], "blast-xml", light=True)

# ---------------------------------------------------------------------------------------------- blast-tab
SETS = [STD, ["qseqid", "sseqid", "evalue", "bitscore"], ALL_FIELDS, ["qacc", "sacc", "length", "qstart", "qend", "sstart", "send", "frames"],
        ["qaccver", "sallseqid", "qseq", "sseq", "nident", "gaps", "mismatch"], ["qseqid", "sallseqid", "sseqid", "qlen", "slen", "qframe", "sframe", "score", "btop"],
        ["sallseqid", "qseqid", "saccver", "sacc", "qstart", "sstart", "qcovs", "qcovhsp", "positive", "ppos"], STD + ["qseq", "sseq", "gaps", "nident", "positive", "qframe", "sframe"],
        ["qseqid", "sseqid", "qstart", "send"], ["qseqid", "sseqid", "madeup", "evalue"], ["qseqid", "evalue"], ["sseqid", "evalue"]]
tab_docs = []
for i, fields in enumerate(SETS):
    for comments in (False, True):
        protein = i % 3 == 1
        doc = tab_file(fields, queries=1 + i % 3, hits=1 + (i + 1) % 3, comments=comments, protein=protein, rid=i % 2 == 0, program="BLASTP" if protein else "TBLASTX" if i == 5 else "BLASTN")
        opts = {"comments": True} if comments else ({} if fields is STD else {"fields": fields})
        if parse_case(doc, "blast-tab", opts):
            tab_docs.append((doc, opts, fields))
        if comments:
            parse_case(doc, "blast-tab", {})                        # a commented file read as a plain one
            parse_case(doc, "blast-tab", {"comments": True, "fields": ["qseqid"]})
        else:
            parse_case(doc, "blast-tab", {"comments": True, **opts})    # and a plain one read as commented
            if fields is not STD:
                parse_case(doc, "blast-tab", {"fields": " ".join(fields)})
                parse_case(doc, "blast-tab", {})                    # the wrong columns
std_plus = tab_file(STD + ["qlen", "slen"], queries=2, hits=2)
for fields in ("std qlen slen", ["std", "qlen", "slen"], " std qlen slen ", "qlen std slen", "std  qlen slen", ["qlen", "slen"], "", [], "qseqid", "std std"):
    parse_case(std_plus, "blast-tab", {"fields": fields})
for doc, opts in ((["", "q\th\t1\t1\t0\t0\t1\t1\t1\t1\t1\t1", ""], {}), ([""], {}), ([""], {"comments": True}), (["# BLASTN 2.2.27+", ""], {"comments": True}), (["# BLASTN", ""], {"comments": True}),
                  (["# BLASTN 2.2.27+", "# Query: q", "# Database: d", "# 0 hits found", "# BLAST processed 1 queries", ""], {"comments": True}),
                  (["# BLASTN 2.2.27+", "# Query: q", "# Database: d", "# Fields: query id, subject id, nonsense", "# 1 hits found", "q\th\tx", ""], {"comments": True}),
                  (["# BLASTN 2.2.27+", "# Query: q", "# Database: d", "# Fields: query id, evalue", "# 1 hits found", "q\t1", ""], {"comments": True}),
                  (["q\th\t1\t1\t0\t0\t1\t1\t1\t1\t1\t1", "", "q2\th\t1\t1\t0\t0\t1\t1\t1\t1\t1\t1", ""], {}),
                  (["q\th\t1\t1\t0\t0\t1\t1\t1\t1\t1\t1\r", "q\th2\t1\t1\t0\t0\t1\t1\t1\t1\t1\t1\r", ""], {}),
                  (["q\th\t1\t1\t0\t0\t1\t1\t1\t1\t1\t1", "q\th2\t1\t1\t0\t0\t1\t1\t1\t1\t1\t1"], {}),
                  (["q\th\t1\t1\t0\t0\t1\t1\t1\t1\t1\t1", "q2\th\t1\t1\t0\t0\t1\t1\t1\t1\t1\t1", "q\th\t1\t1\t0\t0\t1\t1\t1\t1\t1\t1", ""], {}),
                  (["q\th\t1\t1\t0\t0\t1\t1\t1\t1\t1\t1", "q\th2\t1\t1\t0\t0\t1\t1\t1\t1\t1\t1", "q\th\t1\t1\t0\t0\t1\t1\t1\t1\t1\t1", ""], {}),
                  (["  q\th\t1\t1\t0\t0\t1\t1\t1\t1\t1\t1  ", ""], {}), (["q\th\t1\t1\t0\t0\t1\t1\t1\t1\t1", ""], {}), (["q\t\t1\t1\t0\t0\t1\t1\t1\t1\t1\t1", "\th\t1\t1\t0\t0\t1\t1\t1\t1\t1\t1", ""], {}),
                  (["q\th\t1/2\tACG\tAC-", ""], {"fields": "qseqid sseqid frames qseq sseq"}), (["q\th\t1\tACG\tAC-", ""], {"fields": "qseqid sseqid frames qseq sseq"}),
                  (["q\th\t4/1\tACG\tAC-", ""], {"fields": "qseqid sseqid frames qseq sseq"}), (["q\th\tACG\tAC", ""], {"fields": "qseqid sseqid qseq sseq"}),
                  (["q\th\t5", "q\th\t9", ""], {"fields": "qseqid sseqid qstart"}), (["q\th\t5", ""], {"fields": "qseqid sseqid send"})):
    parse_case(doc, "blast-tab", opts)
    read_case(doc, "blast-tab", opts)

commented = [tab_file(STD, queries=3, hits=2, comments=True, rid=True), tab_file(["qseqid", "sallseqid", "evalue", "qstart", "qend", "frames"], queries=2, hits=1, comments=True, empty_second=False)]
plain = [tab_file(STD, queries=2, hits=2), tab_file(ALL_FIELDS, queries=1, hits=2)]
for doc, opts in [(d, {"comments": True}) for d in commented] + [(plain[0], {}), (plain[1], {"fields": ALL_FIELDS})]:
    parse_case(doc, "blast-tab", opts, light=True)
    for i in range(len(doc) - 1):
        parse_case(doc, "blast-tab", opts, edit=("del", i, None), light=True)
    for _ in range(60):
        i = rng.randrange(len(doc) - 1)
        if doc[i].startswith("#"):
            new = rng.choice((doc[i].replace(": ", ":"), doc[i].replace("# ", "#"), doc[i].lower(), doc[i] + " processed", doc[i].replace(", ", ","), doc[i].split(" ")[0] + " " + doc[i].split(" ")[1],
                              "# Query: Fields", "# BLAST", "#", "# 2 hits found"))
        else:
            cols = doc[i].split("\t")
            j = rng.randrange(len(cols))
            cols[j] = rng.choice(("", "x", "-5", "1.5", "0", " 7 ", "1e-3", "a;b", "N/A", "3/x", "9/9"))
            new = "\t".join(cols if rng.random() < 0.9 else cols[:-1])
        parse_case(doc, "blast-tab", opts, edit=("sub", i, new), light=True)

# ---------------------------------------------------------------------------------------------- read, to_dict, formats
for doc in xml_docs[:6]:
    read_case(doc, "blast-xml")
for doc, opts, _ in tab_docs[:8]:
    read_case(doc, "blast-tab", opts)
for doc in (xml_docs[0], xml_docs[2], xml_docs[-1]):
    for key in (None, "upper", "same", "len", "desc"):
        todict_case(doc, "blast-xml", {}, key)
for doc, opts, _ in tab_docs[:4]:
    for key in (None, "same", "len"):
        todict_case(doc, "blast-tab", opts, key)

for fn in ("parse", "read", "write", "convert_in", "convert_out"):
    for fmt in (None, 5, "BLAST-XML", "Blast-Tab", "nope", "blast-text", "hmmer3-text", "", " blast-tab", ["blast-tab"] if False else 1.5, True):
        if fmt == "hmmer3-text" and fn in ("parse", "read", "convert_in"):
            continue                                 # a format Biopython reads: it is no mistake to ask for it
        case = {"kind": "format", "fn": fn, "format": fmt}
        try:
            if fn == "parse": list(SearchIO.parse(on_disk("\n".join(std_plus)), fmt))
            elif fn == "read": SearchIO.read(on_disk("\n".join(std_plus)), fmt)
            elif fn == "write": SearchIO.write([], io.StringIO(), fmt)
            elif fn == "convert_in": SearchIO.convert(on_disk("\n".join(plain[0])), fmt, io.StringIO(), "blast-tab")
            else: SearchIO.convert(on_disk("\n".join(plain[0])), "blast-tab", io.StringIO(), fmt)
            case["ok"] = True
        except Exception as e:
            case["exc"] = exc(e)
        cases.append(case)

# ---------------------------------------------------------------------------------------------- write
XML_OUT = [{}, {"use_raw_query_ids": False}, {"use_raw_hit_ids": False}, {"use_raw_query_ids": False, "use_raw_hit_ids": False}]
TAB_OUT = [{}, {"comments": True}, {"fields": ["qseqid", "sseqid", "evalue", "bitscore", "qstart", "qend", "sstart", "send", "qseq", "sseq", "qlen", "slen"]},
           {"comments": True, "fields": ["qseqid", "qlen", "sseqid", "sallseqid", "sacc", "slen", "score", "nident", "positive", "gaps", "length", "qframe", "sframe", "frames", "pident", "ppos", "mismatch", "gapopen"]},
           {"fields": ["qseqid", "sseqid", "qcovhsp"]}, {"fields": ["qseqid", "sseqid", "madeup", "evalue"]}, {"comments": True, "fields": ["qseqid", "madeup"]}, {"fields": "qseqid sseqid"},
           {"comments": True, "fields": "qs"}, {"fields": ["qacc"]}, {"fields": ["sgi", "evalue"]}, {"fields": []}, {"fields": ["btop"]}]
for n, doc in enumerate(xml_docs):
    for in_opts in (RAW if n % 4 < 2 else RAW[:1]):
        for out_opts in XML_OUT if not in_opts else XML_OUT[:2]:
            written = write_case(doc, "blast-xml", in_opts, "blast-xml", out_opts)
            if written is not None and not in_opts and not out_opts:
                parse_case(written.split("\n"), "blast-xml", light=True)      # and what was written, read back
        for out_opts in TAB_OUT if not in_opts and n % 3 == 0 else TAB_OUT[:2]:
            write_case(doc, "blast-xml", in_opts, "blast-tab", out_opts)
    convert_case(doc, "blast-xml", {}, "blast-tab", {"comments": n % 2 == 0})
    convert_case(doc, "blast-xml", RAW[n % 4], "blast-xml", XML_OUT[n % 4])
    write_case(doc, "blast-xml", {}, "blast-xml", single=True)
    write_case(doc, "blast-xml", {}, "blast-tab", {"comments": True}, single=True)
    write_case(doc, "blast-xml", {}, "blast-xml", take=0)
    write_case(doc, "blast-xml", {}, "blast-tab", {"comments": n % 2 == 1}, take=0)
for n, (doc, opts, fields) in enumerate(tab_docs):
    for out_opts in ({"fields": fields}, {"fields": fields, "comments": True}, {}, {"comments": True}, TAB_OUT[2], TAB_OUT[3]):
        written = write_case(doc, "blast-tab", opts, "blast-tab", out_opts)
        if written is not None and out_opts.get("fields") is fields:
            parse_case(written.split("\n"), "blast-tab", {"fields": fields, "comments": "comments" in out_opts}, light=True)
    write_case(doc, "blast-tab", opts, "blast-xml")
    write_case(doc, "blast-tab", opts, "blast-xml", {"use_raw_query_ids": False, "use_raw_hit_ids": False})
    convert_case(doc, "blast-tab", opts, "blast-tab", {"fields": fields, "comments": n % 2 == 0})
    convert_case(doc, "blast-tab", opts, "blast-xml")
convert_case(["q\th\t1\t1\t0\t0\t1\t1\t1\t1\t1", ""], "blast-tab", {}, "blast-tab")
convert_case([""], "blast-tab", {}, "blast-xml")
convert_case([""], "blast-tab", {}, "blast-tab", {"comments": True})
convert_case(small[0][:40], "blast-xml", {}, "blast-xml")

# QueryResults that were read and then changed, written: what a writer does for want of each thing it writes.
QR_SET = [("description", None), ("description", "new &<>\"' text"), ("id", None), ("id", "renamed"), ("rid", "RID123"), ("version", None), ("program", "tblastn"), ("blast_id", ""), ("blast_id", None),
          ("blast_id", "Query_77"), ("seq_len", None), ("param_evalue_threshold", {"f": "1e-05"}), ("stat_eff_space", {"f": "1e+20"}), ("stat_kappa", {"f": "3.0"}), ("target", None), ("reference", "a < b")]
QR_DEL = ["seq_len", "blast_id", "reference", "param_matrix", "param_evalue_threshold", "param_gap_open", "param_filter", "stat_db_num", "stat_db_len", "stat_hsp_len", "stat_eff_space",
          "stat_kappa", "stat_lambda", "stat_entropy", "version", "rid"]
HIT_SET = [("description", None), ("description", "plain"), ("blast_id", "gnl|BL_ORD_ID|9"), ("blast_id", None), ("accession", None), ("seq_len", {"f": "12.5"}), ("id", "other")]
HIT_DEL = ["accession", "seq_len", "blast_id"]
HSP_SET = [("evalue", v) for v in (None, {"f": "0.0"}, {"f": "1e-200"}, {"f": "1e-120"}, {"f": "5e-05"}, {"f": "0.0009"}, {"f": "0.05"}, {"f": "0.5"}, {"f": "5.0"}, {"f": "50.0"}, {"f": "1e-99"}, 3)] + \
          [("bitscore", v) for v in (None, {"f": "12345.6"}, {"f": "9999.0"}, {"f": "150.2"}, {"f": "99.9"}, {"f": "99.95"}, {"f": "55.55"}, 80)] + \
          [("ident_pct", {"f": "99.123"}), ("ident_num", None), ("query_coverage", {"f": "87.6"}), ("density", {"f": "2.0"}), ("bitscore_raw", 7), ("gap_num", 0), ("pos_num", None)]
HSP_DEL = ["evalue", "bitscore", "bitscore_raw", "ident_num", "pos_num", "gap_num", "ident_pct", "mismatch_num", "gapopen_num", "density"]
FRAG_SET = [(a, v) for a in ("query_frame", "hit_frame") for v in (None, 0, 1, -2)] + [(a, v) for a in ("query_strand", "hit_strand") for v in (None, -1, 0, 1)] + \
           [("query_start", None), ("query_end", None), ("hit_start", None), ("hit_end", None), ("query", None), ("hit", None), ("aln_span", 5), ("query_start", 0)]
edit_docs = [(xml_docs[0], "blast-xml", {}), (xml_docs[4], "blast-xml", {}), (xml_docs[1], "blast-xml", {}), (tab_docs[0][0], "blast-tab", tab_docs[0][1]), (tab_docs[5][0], "blast-tab", tab_docs[5][1])]
EDIT_OUT = [("blast-xml", {}), ("blast-xml", {"use_raw_query_ids": False, "use_raw_hit_ids": False}), ("blast-tab", {}), ("blast-tab", {"comments": True}),
            ("blast-tab", {"fields": ["qseqid", "sseqid", "qstart", "qend", "sstart", "send", "frames", "qseq", "sseq", "nident", "gaps", "length", "qcovhsp", "score"]})]
def edits_for(doc, fmt, opts):
    qresults = list(SearchIO.parse(on_disk("\n".join(doc)), fmt, **opts))
    qr = next(i for i, q in enumerate(qresults) if len(q))
    out = [("set", [qr], a, v) for a, v in QR_SET] + [("del", [qr], a) for a in QR_DEL if a in vars(qresults[qr])]
    out += [("set", [qr, 0], a, v) for a, v in HIT_SET] + [("del", [qr, 0], a) for a in HIT_DEL if a in vars(qresults[qr][0])]
    out += [("set", [qr, 0, 0], a, v) for a, v in HSP_SET] + [("del", [qr, 0, 0], a) for a in HSP_DEL if a in vars(qresults[qr][0][0])]
    out += [("set", [qr, 0, 0, 0], a, v) for a, v in FRAG_SET]
    if "similarity" in qresults[qr][0][0][0].aln_annotation:
        out.append(("delsim", [qr, 0, 0, 0]))
    return [list(e) for e in out]
for doc, fmt, opts in edit_docs:
    possible = edits_for(doc, fmt, opts)
    for edit in possible:
        for out_fmt, out_opts in EDIT_OUT if fmt == "blast-xml" else EDIT_OUT[2:]:
            write_case(doc, fmt, opts, out_fmt, out_opts, edits=[edit])
    for _ in range(40):
        chosen = rng.sample(possible, 3)
        out_fmt, out_opts = rng.choice(EDIT_OUT if fmt == "blast-xml" else EDIT_OUT[2:])
        try:
            write_case(doc, fmt, opts, out_fmt, out_opts, edits=chosen)
        except (AttributeError, KeyError):
            pass                                     # edits that cannot follow each other: the same thing deleted twice

json.dump({"biopython": Bio.__version__, "used": sorted(USED), "texts": texts, "cases": cases}, open(OUT, "w"), ensure_ascii=True, separators=(",", ":"))
kinds = {}
for c in cases:
    kinds[c["kind"]] = kinds.get(c["kind"], 0) + 1
print(len(cases), "cases", kinds, sum("hang" in c for c in cases), "hang;", os.path.getsize(OUT) // 1024, "KB")
