"""Golden cases for Bio.SearchIO's Infernal formats -> packages/searchio/test/golden/infernal.json

  infernal-tab    cmscan's and cmsearch's table of hits (--tblout), in each of Infernal's three layouts (--fmt 1, 2, 3),
                  which the reader tells apart by the header
  infernal-text   the report they print: a table of matches by score, then each match's alignment

One random search is made here and laid out each way: queries, their matches to covariance models and to HMMs,
on either strand, each with an alignment that may be shown in several screenfuls and may leave stretches out.
With --noali the report has only the table, and the reader reads that instead.

A report that stops short is, in most places, one Biopython never finishes reading.

How a case is run and what is recorded of it is in searchio_cases.py, which every format's generator uses.
"""
import os, random
import searchio_cases
from searchio_cases import convert_case, finish, index_case, index_suite, parse_case, read_case, spoil, todict_case, write_case

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "packages", "searchio", "test", "golden", "infernal.json")
rng = random.Random(20261205)
searchio_cases.PATIENCE[0] = 1

RNA = "ACGU"
MODELS = [("U1", "RF00003", "U1 spliceosomal RNA"), ("tRNA", "RF00005", "tRNA"), ("5S_rRNA", "RF00001", "5S ribosomal RNA"), ("SNORD14", "RF00016", "Small nucleolar RNA SNORD14"), ("Cobalamin", "RF00174", "Cobalamin riboswitch"),
          ("LSU_rRNA_eukarya", "RF02543", "Eukaryotic large subunit ribosomal RNA")]

def match(rank, breaks=0):
    """One match: its scores, where it lies, and its alignment — in pieces if it leaves stretches out."""
    cm = rng.random() < 0.7
    forward = rng.random() < 0.6
    pieces = []
    mpos = rng.randrange(1, 20)
    mdl_from = mpos
    span = 0
    for p in range(breaks + 1):
        n = rng.randrange(6, 60)
        model, seq = "", ""
        for i in range(n):
            r = rng.random()
            a = rng.choice(RNA)
            if 0 < i < n - 1 and r < 0.05:
                model += "."; seq += a.lower()
            elif 0 < i < n - 1 and r < 0.10:
                model += a.lower(); seq += "-"
            else:
                model += a.lower() if rng.random() < 0.8 else a; seq += a if rng.random() < 0.8 else rng.choice(RNA)
        pieces.append({"model": model, "seq": seq, "sim": "".join(":" if m.upper() == s.upper() else rng.choice("+ ") for m, s in zip(model, seq)), "cs": "".join(rng.choice("<>(),_-:.") for _ in model),
                       "nc": "".join(rng.choice("   v") for _ in model), "pp": "".join(rng.choice("0123456789*") if c != "-" else "." for c in seq), "mgap": rng.randrange(1, 40), "sgap": rng.randrange(1, 300)})
    mspan = sum(sum(c.isalpha() for c in p["model"]) for p in pieces) + sum(p["mgap"] for p in pieces[1:])
    sspan = sum(sum(c.isalpha() for c in p["seq"]) for p in pieces) + sum(p["sgap"] for p in pieces[1:])
    sstart = rng.randrange(1, 800000)
    seq_from, seq_to = (sstart, sstart + sspan - 1) if forward else (sstart + sspan - 1, sstart)
    return {"rank": rank, "inc": "!" if rank < 3 else "?", "evalue": rng.choice((1.3e-20, 2.4e-9, 0.0031, 1.2, 0.0, 7.7e-150)), "score": round(rng.uniform(5, 150), 1), "bias": round(rng.uniform(0, 4), 1),
            "mdl": "cm" if cm else "hmm", "mdl_from": mdl_from, "mdl_to": mdl_from + mspan - 1, "seq_from": seq_from, "seq_to": seq_to, "strand": "+" if forward else "-", "trunc": rng.choice(("no", "no", "5'", "3'", "5'&3'")),
            "gc": round(rng.uniform(0.2, 0.7), 2), "avg": round(rng.uniform(0.5, 1), 2), "ends": [rng.choice(("[]", "..", "[.", ".]", "~]", "[~")) for _ in range(2)], "pass": rng.randrange(1, 6), "pieces": pieces,
            "olp": rng.choice("*^="), "mdl_len": rng.randrange(50, 3000)}

def search(queries=2, matches=3, by_model=True, breaks=0, empty=None, scattered=False):
    """A search's results: what either program would have to report, however it is asked to."""
    out = []
    for q in range(1, queries + 1):
        query = {"id": f"ENA|BK00693{q}.2|" if q % 2 else f"seq{q}", "acc": rng.choice(("-", f"BK00693{q}.2")), "desc": ["TPA_inf: Saccharomyces cerevisiae S288C chromosome II, complete sequence.", "", "a plasmid"][q % 3],
                 "len": rng.randrange(1000, 900000), "matches": []}
        for m in range(1, (0 if empty == q else matches) + 1):
            name, acc, desc = MODELS[(m * (1 if scattered else 2) + q) % (2 if scattered else len(MODELS))]
            query["matches"].append({**match(m, breaks if m == 1 else 0), "name": name, "acc": acc if m % 3 else "-", "desc": desc if m % 4 else "-", "clan": rng.choice(("-", "CL00001"))})
        out.append(query)
    return out

# ---------------------------------------------------------------------------------------------- the tables
HEADS = {1: ['target name', 'accession', 'query name', 'accession', 'mdl', 'mdl from', 'mdl to', 'seq from', 'seq to', 'strand', 'trunc', 'pass', 'gc', 'bias', 'score', 'E-value', 'inc', 'description of target'],
         2: ['idx', 'target name', 'accession', 'query name', 'accession', 'clan name', 'mdl', 'mdl from', 'mdl to', 'seq from', 'seq to', 'strand', 'trunc', 'pass', 'gc', 'bias', 'score', 'E-value', 'inc', 'olp', 'anyidx', 'afrct1',
             'afrct2', 'winidx', 'wfrct1', 'wfrct2', 'mdl len', 'seq len', 'description of target'],
         3: ['target name', 'accession', 'query name', 'accession', 'mdl', 'mdl from', 'mdl to', 'seq from', 'seq to', 'strand', 'trunc', 'pass', 'gc', 'bias', 'score', 'E-value', 'inc', 'mdl len', 'seq len', 'description of target']}

def tblout(results, fmt=1, header=True, footer=True, by_model=True):
    heads = HEADS[fmt]
    rows = []
    for query in results:
        for n, m in enumerate(query["matches"], 1):
            target, tacc, qname, qacc = (m["name"], m["acc"], query["id"], query["acc"]) if by_model else (query["id"], query["acc"], m["name"], m["acc"])
            common = [m["mdl"], m["mdl_from"], m["mdl_to"], m["seq_from"], m["seq_to"], m["strand"], m["trunc"], m["pass"], f"{m['gc']:.2f}", f"{m['bias']:.1f}", f"{m['score']:.1f}", f"{m['evalue']:.2g}", m["inc"]]
            if fmt == 1:
                cols = [target, tacc, qname, qacc] + common + [m["desc"]]
            elif fmt == 2:
                over = m["olp"] != "*"
                cols = [n, target, tacc, qname, qacc, m["clan"]] + common + [m["olp"], n + 1 if over else "-", "0.5" if over else "-", "1.000" if over else "-", '"' if m["olp"] == "=" else (n if over else "-"),
                        '"' if m["olp"] == "=" else ("0.25" if over else "-"), '"' if m["olp"] == "=" else ("0.75" if over else "-"), m["mdl_len"], query["len"], m["desc"]]
            else:
                cols = [target, tacc, qname, qacc] + common + [m["mdl_len"], query["len"], m["desc"]]
            rows.append([str(c) for c in cols])
    widths = [max([len(h)] + [len(r[i]) for r in rows]) for i, h in enumerate(heads)]
    lines = []
    if header:
        lines.append("#" + " ".join(f"{h:<{w - (i == 0)}}" for i, (h, w) in enumerate(zip(heads, widths))))
        lines.append("#" + " ".join("-" * (w - (i == 0)) for i, w in enumerate(widths)))
    for r in rows:
        lines.append(" ".join(f"{c:<{w}}" for c, w in zip(r[:-1], widths)) + " " + r[-1])
    if footer:
        lines += ["#", "# Program:         cmscan", "# Version:         1.1.4 (Dec 2020)", "# Pipeline mode:   SCAN", "# Query file:      seqs.fa", "# Target file:     Rfam.cm", "# [ok]"]
    lines.append("")
    return lines

# ---------------------------------------------------------------------------------------------- the report
def aln_block(model_name, seq_name, m, width=60, pp_spaces=False):
    """A match's alignment, a screenful at a time: for a CM six rows, for an HMM five."""
    rows = {k: "" for k in ("nc", "cs", "model", "sim", "seq", "pp")}
    for i, p in enumerate(m["pieces"]):
        if i:
            a, b = f"*[{p['mgap']:2d}]*", f"*[{p['sgap']:2d}]*"
            w = max(len(a), len(b))
            rows["model"] += a.ljust(w); rows["seq"] += b.ljust(w)
            rows["pp"] += (" " if pp_spaces else ".") * w
            for k in ("nc", "cs", "sim"):
                rows[k] += " " * w
        rows["model"] += p["model"]; rows["seq"] += p["seq"]; rows["nc"] += p["nc"]; rows["cs"] += p["cs"]; rows["sim"] += p["sim"]; rows["pp"] += p["pp"]
    namew = max(len(model_name), len(seq_name))
    numw = len(str(max(m["seq_from"], m["seq_to"], m["mdl_to"])))
    pad = " " * (2 + namew + 1 + numw + 1)
    lines = []
    n = len(rows["model"])
    for start in range(0, n, width):
        cut = {k: v[start:start + width] for k, v in rows.items()}
        if m["mdl"] == "cm":
            lines.append(pad + cut["nc"] + " NC")
        lines += [pad + cut["cs"] + " CS", f"  {model_name:>{namew}} {m['mdl_from']:>{numw}} {cut['model']} {m['mdl_to']}", pad + cut["sim"], f"  {seq_name:>{namew}} {m['seq_from']:>{numw}} {cut['seq']} {m['seq_to']}", pad + cut["pp"] + " PP", ""]
    return lines

def report(results, program="cmscan", ali=True, ok=True, width=60, pp_spaces=False, hmm_only=False):
    by_model = program == "cmscan"
    lines = [f"# {program} :: search {'sequence(s) against a CM database' if by_model else 'CM(s) against a sequence database'}", "# INFERNAL 1.1.4 (Dec 2020)", "# Copyright (C) 2020 Howard Hughes Medical Institute.",
             "# Freely distributed under the BSD open source license.", "# - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -",
             "# query sequence file:                   seqs.fa" if by_model else "# query CM file:                         U1.cm", f"# target {'CM' if by_model else 'sequence'} database:                    {'Rfam.cm' if by_model else 'genome.fa'}"]
    if not ali:
        lines.append("# show alignments in output:             no")
    lines += ["# number of worker threads:              4", "# - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -", ""]
    for query in results:
        lines.append(f"Query:       {query['id']}  [{'L' if by_model else 'CLEN'}={query['len']}]")
        if query["acc"] != "-":
            lines.append(f"Accession:   {query['acc']}")
        if query["desc"]:
            lines.append(f"Description: {query['desc']}")
        lines += ["Hit scores:", f" rank     E-value  score  bias  {'modelname' if by_model else 'sequence '}  start    end   mdl trunc   gc  description", " ----   --------- ------ -----  --------- ------ ------   --- ----- ----  -----------"]
        if not query["matches"]:
            lines += ["", "   [No hits detected that satisfy reporting thresholds]", "", "", "Hit alignments:", "", "   [No hits detected that satisfy reporting thresholds]", "", ""]
        else:
            threshold = False
            for m in query["matches"]:
                if m["inc"] == "?" and not threshold:
                    lines.append(" ------ inclusion threshold ------")
                    threshold = True
                lines.append(f" {'(' + str(m['rank']) + ')':>5} {m['inc']} {m['evalue']:9.2g} {m['score']:6.1f} {m['bias']:5.1f}  {m['name']:<9} {m['seq_from']:6d} {m['seq_to']:6d} {m['strand']} {m['mdl']:>4} {m['trunc']:>5} {m['gc']:4.2f}  {m['desc']}")
            lines += ["", ""]
            if ali:
                lines.append("Hit alignments:")
                for m in query["matches"]:
                    lines += [f">> {m['name']}  {m['desc']}", " rank     E-value  score  bias mdl mdl from   mdl to       seq from      seq to       acc trunc   gc",
                              " ----   --------- ------ ----- --- -------- --------    ----------- -----------      ---- ----- ----",
                              f" {'(' + str(m['rank']) + ')':>5} {m['inc']} {m['evalue']:9.2g} {m['score']:6.1f} {m['bias']:5.1f} {m['mdl']:>3} {m['mdl_from']:8d} {m['mdl_to']:8d} {m['ends'][0]} {m['seq_from']:11d} {m['seq_to']:11d} {m['strand']} "
                              f"{m['ends'][1]} {m["avg"]:4.2f} {m['trunc']:>5} {m['gc']:4.2f}", ""]
                    lines += aln_block(m["name"] if by_model else query["id"], query["id"] if by_model else m["name"], m, width, pp_spaces)
                lines.append("")
        lines += ["Internal HMM-only pipeline statistics summary: (run for model(s) with zero basepairs)" if hmm_only else "Internal CM pipeline statistics summary:", "----------------------------------------",
                  f"Query sequence(s):                                               1  ({2 * query['len']} residues searched)", "Target model(s):                                              2588  (350031 consensus positions)",
                  "Windows   passing  local HMM SSV           filter:          123  (0.1234); expected (0.35)", "# CPU time: 3.75u 0.13s 00:00:03.88 Elapsed: 00:00:01.42", "//"]
    if ok:
        lines.append("[ok]")
    lines.append("")
    return lines

# ---------------------------------------------------------------------------------------------- the cases
tab_docs, text_docs = [], []
for v in range(6):
    results = search(queries=1 + v % 3, matches=(3, 1, 5, 2, 4, 3)[v], breaks=(0, 1, 2, 0, 1, 0)[v], empty=2 if v == 3 else None, scattered=v in (2, 4))
    for fmt in (1, 2, 3):
        doc = tblout(results, fmt, footer=v % 2 == 0, by_model=v % 2 == 0)
        if parse_case(doc, "infernal-tab"):
            tab_docs.append(doc)
        read_case(doc, "infernal-tab")
        todict_case(doc, "infernal-tab", {}, (None, "len", "desc")[fmt - 1])
        for given in (1, 2, 3):
            parse_case(doc, "infernal-tab", {"_fmt": given})                         # the layout told, rightly and wrongly
        parse_case(tblout(results, fmt, header=False), "infernal-tab")               # no header to tell by
        parse_case(tblout(results, fmt, header=False), "infernal-tab", {"_fmt": fmt})
    for program in ("cmscan", "cmsearch"):
        for ali in (True, False):
            doc = report(results, program, ali=ali, ok=v % 2 == 0, width=(60, 30, 200)[v % 3], pp_spaces=v == 4, hmm_only=v == 5)
            if parse_case(doc, "infernal-text"):
                text_docs.append(doc)
            read_case(doc, "infernal-text")
            todict_case(doc, "infernal-text", {})
    parse_case(tblout(results, 1), "infernal-text")
    parse_case(report(results), "infernal-tab")

H1 = tblout(search(queries=1, matches=1), 1, footer=False)
ROW = H1[2]
for text in ([""], ["#"], ["#", "#"], H1[:1], H1[:2], H1[:2] + [""], H1, H1[:2] + [ROW, ROW, ""], [H1[0], "", ROW, ""], ["", H1[1], ROW, ""], [H1[0].replace("target name", "target nome"), H1[1], ROW, ""], [H1[0], H1[1].replace("- -", "---", 1), ROW, ""],
             [H1[1], H1[0], ROW, ""], [H1[0][1:], H1[1][1:], ROW, ""], H1[:2] + [" ".join(ROW.split()[:17]), ""], H1[:2] + [" ".join(ROW.split()[:18]), ""], H1[:2] + [ROW.replace(" cm ", " x  ").replace(" hmm ", " x   "), ""],
             H1[:2] + [ROW + "  extra   words", ""], H1[:2] + ["# comment", ROW, ""], H1[:2] + [ROW, "# comment", ROW, ""], H1[:2] + [ROW, "", ROW, ""], H1[:2] + ["\t" + ROW, ""]):
    parse_case(text, "infernal-tab")
    read_case(text, "infernal-tab")
for given in (0, 4, "1", True, None):
    parse_case(H1, "infernal-tab", {"_fmt": given})
HEAD = ["# cmscan :: search sequence(s) against a CM database", "# INFERNAL 1.1.4 (Dec 2020)", "# - - - -", "# target CM database:   Rfam.cm ", "# - - - -", ""]
for text in ([""], HEAD, HEAD + ["Query:  q  [L=5]", ""], HEAD + ["Query:  q  [L=5]", "Hit scores:", ""], HEAD + ["Query:  q  [L=5]", "Hit scores:", "//", ""], HEAD + ["Query:", "Hit scores:", "//", ""],
             HEAD + ["Query:  q  [L=x]", "Hit scores:", "//", ""], HEAD + ["Query:  q  [L=5]", "Accession:", "Hit scores:", "//", ""], HEAD + ["Query:  q  [L=5]", "Accession: A1 ", "Description: two  words ", "Hit scores:", "//", "[ok]", ""],
             HEAD + ["Query:  q  [L=5]", "Hit scores:", "   [No hits detected that satisfy reporting thresholds]", "Internal CM pipeline statistics summary:", "//", "[ok]", ""],
             HEAD + ["Query:  q  [L=5]", "Hit scores:", "   [No hits detected that satisfy reporting thresholds]", ""], HEAD + ["Query:  q  [L=5]", "Hit scores:", "Internal CM pipeline statistics summary:", "//", "not a query", "Hit scores:", "//", ""],
             HEAD + ["not a query", "Query:  q  [L=5]", "Hit scores:", "Internal HMM-only pipeline statistics summary:", "//", ""], ["# - - -", "# no colon here", "# - - -", ""], ["Query:  q  [L=5]", "Hit scores:", "Internal CM pipeline", "//", ""],
             HEAD + ["Query:  q  [L=5]", "Hit scores:", ">> U1 one space", ""], HEAD + ["Query:  q  [L=5]", "Hit scores:", ">> U1  d", " ----   --------- ------", " (1) ! 1e-5 9.0 0.0 cm 1 9 [] 5 13 + .. 0.9 no 0.5", ""],
             HEAD + ["Query:  q  [L=5]", "Hit scores:", ">> U1  d", " ----   --------- ------", " (1) ! 1e-5 9.0 0.0 cm 1 9 [] 5 13 + .. 0.9 no", ""]):
    parse_case(text, "infernal-text")
    read_case(text, "infernal-text")

WORDS = ("x", "-5", "0", "7", "1.5", "!", "?", "-", "+", "cm", "hmm", "no", '"', "*", ">>", "#", "//", "[ok]", "Query:", "Hit scores:", "*[ 3]*", "*[x]*", "PP", "CS", "NC")
small = search(queries=2, matches=2)
for fmt in (1, 2, 3):
    spoil(rng, tblout(small, fmt), ("infernal-tab",), WORDS, subs=70, cuts=10)
spoil(rng, report(search(queries=2, matches=2, breaks=1, empty=2), width=40), ("infernal-text",), WORDS, subs=200, cuts=25)
spoil(rng, report(search(queries=1, matches=3, scattered=True), "cmsearch", ali=False), ("infernal-text",), WORDS, subs=80, cuts=10)

OUTS = [("blast-tab", {}), ("blast-tab", {"comments": True, "fields": ["qseqid", "sseqid", "evalue", "bitscore", "qstart", "qend", "sstart", "send"]}), ("blast-xml", {}), ("blat-psl", {}), ("hmmer3-tab", {}), ("hmmsearch3-domtab", {})]
for n, doc in enumerate(tab_docs):
    write_case(doc, "infernal-tab", {}, *OUTS[n % len(OUTS)])
    convert_case(doc, "infernal-tab", {}, "blast-tab", OUTS[1][1])
for n, doc in enumerate(text_docs):
    for out, opts in OUTS[n % 2::2]:
        write_case(doc, "infernal-text", {}, out, opts)
    convert_case(doc, "infernal-text", {}, "blast-tab", OUTS[1][1])

# SearchIO.index: where each query's results are in a file, and what is read from there when a query is asked for.
for n, doc in enumerate(tab_docs):
    index_suite(doc, "infernal-tab", spoiled=n in (0, 1, 2))
for n, doc in enumerate(text_docs):
    index_suite(doc, "infernal-text", spoiled=n in (0, 1, 5))
for text in ([""], H1[:2] + [""], H1, HEAD):
    for fmt in ("infernal-tab", "infernal-text"):
        index_case(text, fmt)

finish(OUT)
