"""Golden cases for Bio.SearchIO's HMMER formats -> packages/searchio/test/golden/hmmer.json

Six format names over four kinds of file:

  hmmer3-tab          HMMER 3's table of hits (--tblout), read and written
  hmmscan3-domtab     its table of domains (--domtblout) as hmmscan writes it: the profiles are the hits
  hmmsearch3-domtab,  and as hmmsearch and phmmer write it: the profiles are the queries. Read and written.
  phmmer3-domtab
  hmmer3-text         the report hmmscan, hmmsearch and phmmer print, with the alignments. Read.
  hmmer2-text         the report HMMER 2's hmmpfam and hmmsearch print. Read.

The files are made here from one random search — queries, their hits, each hit's domains, each domain's
alignment — laid out the way each program lays it out. Then they are spoiled a line at a time. The text readers
look for the next line they know by reading until they find it, so a report cut short is one Biopython never
finishes reading; those cases are recorded as that and not run again.

How a case is run and what is recorded of it is in searchio_cases.py, which every format's generator uses.
"""
import os, random
from Bio import SearchIO
import searchio_cases
from searchio_cases import convert_case, finish, index_case, index_suite, on_disk, parse_case, read_case, todict_case, write_case

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "packages", "searchio", "test", "golden", "hmmer.json")
rng = random.Random(20261130)
searchio_cases.PATIENCE[0] = 1

AA = "ACDEFGHIKLMNPQRSTVWY"
DESCS = ["Globin", "Immunoglobulin I-set domain", "", "Pou domain - N-terminal to homeobox domain", "Bacterial regulatory proteins, tetR family", "KH domain"]

# ---------------------------------------------------------------------------------------------- one search
def domain(index):
    """One domain of a hit: where it lies in the profile and in the sequence, and its alignment."""
    n = rng.randrange(8, 70)
    model, seq = [], []
    for i in range(n):
        r = rng.random()
        a = rng.choice(AA)
        if 0 < i < n - 1 and r < 0.06:
            model.append("."); seq.append(a.lower())
        elif 0 < i < n - 1 and r < 0.12:
            model.append(a.lower()); seq.append("-")
        else:
            model.append(a.lower() if rng.random() < 0.8 else a); seq.append(a if rng.random() < 0.6 else rng.choice(AA))
    model, seq = "".join(model), "".join(seq)
    mid = "".join(m if m.upper() == s else ("+" if m != "." and s != "-" and rng.random() < 0.3 else " ") for m, s in zip(model, seq))
    hmm_from = rng.randrange(1, 60); ali_from = rng.randrange(1, 300)
    hmm_to = hmm_from + sum(c != "." for c in model) - 1
    ali_to = ali_from + sum(c != "-" for c in seq) - 1
    return {"index": index, "included": rng.random() < 0.8, "score": round(rng.uniform(-5, 300), 1), "bias": round(rng.uniform(0, 3), 1), "cevalue": rng.choice((6.7e-25, 3.2e-5, 0.0012, 1.5, 0.0)),
            "ievalue": rng.choice((9.2e-21, 1.1e-3, 0.018, 14.0, 1e-200)), "hmm": (hmm_from, hmm_to), "ali": (ali_from, ali_to), "env": (max(1, ali_from - rng.randrange(0, 4)), ali_to + rng.randrange(0, 4)),
            "ends": [rng.choice(("[.", "..", ".]", "[]")) for _ in range(3)], "acc": round(rng.uniform(0.5, 1), 2), "model": model, "seq": seq, "mid": mid,
            "pp": "".join(rng.choice("123456789*") if c != "-" else "." for c in seq), "cs": "".join(rng.choice("HHHETTSS-") if c != "." else "." for c in model) if rng.random() < 0.5 else None}

def search(queries=2, hits=3, long_names=False, empty=None, no_domains=False):
    """A search's results: what any of the programs would have to report."""
    out = []
    for q in range(1, queries + 1):
        query = {"id": f"gi|{4885470 + q}|ref|NP_{q:06d}.1|" if long_names or q % 2 else f"seq{q}", "acc": rng.choice(("-", f"Q{q:05d}.2")), "desc": ["myoglobin [Homo sapiens]", "", "POU domain, class 5"][q % 3],
                 "len": rng.randrange(100, 900), "hits": []}
        for h in range(1, (0 if empty == q else hits) + 1):
            name = f"{['Globin', 'Ig_3', 'Pou', 'TetR_N', 'KH_1', 'Homeobox'][(h + q) % 6]}{'_very_long_profile_name_indeed' if long_names and h == 1 else ''}{'' if h < 7 else h}"
            domains = [] if (no_domains and h == hits) else [domain(i + 1) for i in range(rng.randrange(1, 4))]
            query["hits"].append({"id": name, "acc": rng.choice(("-", f"PF{h:05d}.{q + 10}")), "desc": DESCS[(h * 2 + q) % len(DESCS)], "len": rng.randrange(40, 400),
                                  "evalue": rng.choice((6e-21, 1.2e-8, 0.0012, 0.012, 3.5, 0.0, 1e-150)), "score": round(rng.uniform(5, 400), 1), "bias": round(rng.uniform(0, 5), 1),
                                  "exp": round(rng.uniform(1, 3), 1), "included": h <= max(1, hits - 1), "domains": domains,
                                  "counts": [rng.randrange(0, 4) for _ in range(7)]})
        out.append(query)
    return out

# ---------------------------------------------------------------------------------------------- the tables
def tblout(results, header=True, footer=True):
    lines = []
    if header:
        lines += ["#                                                               --- full sequence ---- --- best 1 domain ---- --- domain number estimation ----",
                  "# target name        accession  query name           accession    E-value  score  bias   E-value  score  bias   exp reg clu  ov env dom rep inc description of target",
                  "#------------------- ---------- -------------------- ---------- --------- ------ ----- --------- ------ -----   --- --- --- --- --- --- --- --- ---------------------"]
    for query in results:
        for hit in query["hits"]:
            best = hit["domains"][0] if hit["domains"] else {"ievalue": 1.0, "score": 0.0, "bias": 0.0}
            lines.append("%-20s %-10s %-20s %-10s %9.2g %6.1f %5.1f %9.2g %6.1f %5.1f %5.1f %3d %3d %3d %3d %3d %3d %3d %s" % (
                hit["id"], hit["acc"], query["id"], query["acc"], hit["evalue"], hit["score"], hit["bias"], best["ievalue"], best["score"], best["bias"], hit["exp"], *hit["counts"], hit["desc"] or "-"))
    if footer:
        lines += ["#", "# Program:         hmmscan", "# Version:         3.1b2 (February 2015)", "# Query file:      seqs.fa", "# [ok]"]
    lines.append("")
    return lines

def domtblout(results, hmm_as_hit, header=True, footer=False):
    lines = []
    if header:
        lines += ["#                                                                            --- full sequence --- -------------- this domain -------------   hmm coord   ali coord   env coord",
                  "# target name        accession   tlen query name           accession   qlen   E-value  score  bias   #  of  c-Evalue  i-Evalue  score  bias  from    to  from    to  from    to  acc description of target",
                  "#------------------- ---------- ----- -------------------- ---------- ----- --------- ------ ----- --- --- --------- --------- ------ ----- ----- ----- ----- ----- ----- ----- ---- ---------------------"]
    for query in results:
        for hit in query["hits"]:
            for d in hit["domains"]:
                lines.append("%-20s %-10s %5d %-20s %-10s %5d %9.2g %6.1f %5.1f %3d %3d %9.2g %9.2g %6.1f %5.1f %5d %5d %5d %5d %5d %5d %4.2f %s" % (
                    hit["id"], hit["acc"], hit["len"], query["id"], query["acc"], query["len"], hit["evalue"], hit["score"], hit["bias"], d["index"], len(hit["domains"]), d["cevalue"], d["ievalue"],
                    d["score"], d["bias"], *d["hmm"], *d["ali"], *d["env"], d["acc"], hit["desc"] or ("-" if hit["counts"][0] else "")))
    if footer:
        lines += ["#", "# Program:         hmmscan", "# [ok]"]
    lines.append("")
    return lines

# ---------------------------------------------------------------------------------------------- HMMER 3's report
def aln_block3(model_name, seq_name, d, hmm_is_first=True, width=60):
    lines = [f"  == domain {d['index']}    score: {d['score']} bits;  conditional E-value: {d['cevalue']:.2g}"]
    namew = max(len(model_name), len(seq_name))
    numw = max(len(str(d["hmm"][1])), len(str(d["ali"][1])))
    pad = " " * (2 + namew + 1 + numw + 1)
    mpos, spos = d["hmm"][0], d["ali"][0]
    for start in range(0, len(d["model"]), width):
        m, s = d["model"][start:start + width], d["seq"][start:start + width]
        mn, sn = sum(c != "." for c in m), sum(c != "-" for c in s)
        if d["cs"]:
            lines.append(pad + d["cs"][start:start + width] + " CS")
        lines.append("  %*s %*s %s %-*s" % (namew, model_name, numw, mpos if mn else "-", m, numw, mpos + mn - 1 if mn else "-"))
        lines.append(pad + d["mid"][start:start + width])
        lines.append("  %*s %*s %s %-*s" % (namew, seq_name, numw, spos if sn else "-", s, numw, spos + sn - 1 if sn else "-"))
        lines.append(pad + d["pp"][start:start + width] + " PP")
        lines.append("")
        mpos += mn; spos += sn
    return lines

def text3(results, program="hmmscan", ali=True, ok=True, version="3.0 (March 2010)", width=60):
    by_model = program == "hmmscan"
    what = "profile database" if by_model else "sequence database"
    lines = [f"# {program} :: search {'sequence(s) against a profile database' if by_model else 'profile(s) against a sequence database'}", f"# HMMER {version}; http://hmmer.org/",
             "# Copyright (C) 2010 Howard Hughes Medical Institute.", "# Freely distributed under the GNU General Public License (GPLv3).",
             "# - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -", "# query sequence file:             s00.faa" if by_model else "# query HMM file:                  globins4.hmm",
             f"# target {'HMM' if by_model else 'sequence'} database:             /data/{'Pfam-A.hmm' if by_model else 'uniprot_sprot.fasta'}"]
    if not ali:
        lines.append("# show alignments in output:       no")
    lines += ["# - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -", ""]
    for query in results:
        lines.append(f"Query:       {query['id']}  [{'L' if by_model else 'M'}={query['len']}]")
        if query["acc"] != "-":
            lines.append(f"Accession:   {query['acc']}")
        if query["desc"]:
            lines.append(f"Description: {query['desc']}")
        col = "Model   " if by_model else "Sequence"
        lines += ["Scores for complete sequence (score includes all domains):", "   --- full sequence ---   --- best 1 domain ---    -#dom-",
                  f"    E-value  score  bias    E-value  score  bias    exp  N  {col} Description", "    ------- ------ -----    ------- ------ -----   ---- --  -------- -----------"]
        if not query["hits"]:
            lines += ["", "   [No hits detected that satisfy reporting thresholds]", "", "", f"Domain annotation for each {'model' if by_model else 'sequence'} (and alignments):", "",
                      "   [No targets detected that satisfy reporting thresholds]", "", ""]
        else:
            threshold = False
            for hit in query["hits"]:
                if not hit["included"] and not threshold:
                    lines.append("  ------ inclusion threshold ------")
                    threshold = True
                best = hit["domains"][0] if hit["domains"] else {"ievalue": 1.0, "score": 0.0, "bias": 0.0}
                lines.append("  %9.2g %6.1f %5.1f  %9.2g %6.1f %5.1f  %5.1f %2d  %-8s %s" % (hit["evalue"], hit["score"], hit["bias"], best["ievalue"], best["score"], best["bias"], hit["exp"],
                                                                                    len(hit["domains"]), hit["id"], hit["desc"][:20]))
            lines += ["", "", f"Domain annotation for each {'model' if by_model else 'sequence'} (and alignments):"]
            for hit in query["hits"]:
                lines.append(f">> {hit['id']}  {hit['desc']}")
                if not hit["domains"]:
                    lines += ["   [No individual domains that satisfy reporting thresholds (although complete target did)]", ""]
                    continue
                lines += ["   #    score  bias  c-Evalue  i-Evalue hmmfrom  hmm to    alifrom  ali to    envfrom  env to     acc",
                          " ---   ------ ----- --------- --------- ------- -------    ------- -------    ------- -------    ----"]
                for d in hit["domains"]:
                    lines.append(" %3d %s %6.1f %5.1f %9.2g %9.2g %7d %7d %s %7d %7d %s %7d %7d %s %4.2f" % (d["index"], "!" if d["included"] else "?", d["score"], d["bias"], d["cevalue"], d["ievalue"],
                                 *d["hmm"], d["ends"][0], *d["ali"], d["ends"][1], *d["env"], d["ends"][2], d["acc"]))
                lines.append("")
                if ali:
                    lines.append("  Alignments for each domain:")
                    for d in hit["domains"]:
                        lines += aln_block3(hit["id"] if by_model else query["id"], query["id"] if by_model else hit["id"], d, width=width)
            lines += ["", ""]
        lines += ["Internal pipeline statistics summary:", "-------------------------------------", f"Query sequence(s):                         1  ({query['len']} residues)",
                  "Target model(s):                          13672  (2396357 nodes)", "Passed MSV filter:                       364  (0.0266238); expected 273.4 (0.02)",
                  "Initial search space (Z):              13672  [actual number of targets]", "# CPU time: 0.33u 0.16s 00:00:00.49 Elapsed: 00:00:00", "# Mc/sec: 753.11", "//"]
    if ok:
        lines.append("[ok]")
    lines.append("")
    return lines

# ---------------------------------------------------------------------------------------------- HMMER 2's report
def text2(results, program="hmmpfam", ali=True, width=50):
    pfam = program == "hmmpfam"
    lines = [f"{program} - search {'one or more sequences against HMM database' if pfam else 'a sequence database with a profile HMM'}", "HMMER 2.3.2 (Oct 2003)",
             "Copyright (C) 1992-2003 HHMI/Washington University School of Medicine", "Freely distributed under the GNU General Public License (GPL)",
             "- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -"]
    lines += ["HMM file:                 /data/Pfam_fs", "Sequence file:            seqs.fa"] if pfam else ["HMM file:                   globins4.hmm [globins4]", "Sequence database:          /data/uniprot.fa",
                                                                                                            "per-sequence score cutoff:  [none]"]
    lines += ["- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -", ""]
    for query in results:
        qname = query["id"].replace("|", "_")[:10] if pfam else query["id"]
        lines += [f"Query sequence: {query['id']}" if pfam else f"Query HMM:   {query['id']}", f"Accession:      {query['acc'] if query['acc'] != '-' else '[none]'}",
                  f"Description:    {query['desc'] or '[none]'}"]
        if not pfam:
            lines.append("  [HMM has been calibrated; E-values are empirical estimates]")
        col = "Model   " if pfam else "Sequence"
        lines += ["", f"Scores for {'sequence family classification' if pfam else 'complete sequences'} (score includes all domains):",
                  f"{col} Description                                    Score    E-value  N ", "-------- -----------                                    -----    ------- ---"]
        hits = [h for h in query["hits"] if h["domains"]]
        if not hits:
            lines.append("\t[no hits above thresholds]")
        for hit in hits:
            lines.append("%-8s %-40.40s %7.1f %10.2g %3d" % (hit["id"], hit["desc"], hit["score"], hit["evalue"], len(hit["domains"])))
        lines += ["", "Parsed for domains:", f"{col} Domain  seq-f seq-t    hmm-f hmm-t      score  E-value", "-------- ------- ----- -----    ----- -----      -----  -------"]
        if not hits:
            lines.append("\t[no hits above thresholds]")
        rows = [(hit, d) for hit in hits for d in hit["domains"]]
        if rng.random() < 0.5:
            rows.sort(key=lambda r: r[1]["ali"][0])                # hmmpfam lists the domains in the sequence's order, not the hits'
        for hit, d in rows:
            lines.append("%-8s %3d/%-3d %5d %5d %s %5d %5d %s %7.1f %8.2g" % (hit["id"], d["index"], len(hit["domains"]), *d["ali"], d["ends"][1], *d["hmm"], d["ends"][0], d["score"], d["ievalue"]))
        lines.append("")
        if ali:
            lines.append("Alignments of top-scoring domains:")
            if not hits:
                lines.append("\t[no hits above thresholds]")
            for hit, d in rows:
                lines.append(f"{hit['id']}: domain {d['index']} of {len(hit['domains'])}, from {d['ali'][0]} to {d['ali'][1]}: score {d['score']}, E = {d['ievalue']:.2g}")
                model, mid, seq = "*->" + d["model"] + "<-*", "   " + d["mid"] + "   ", "   " + d["seq"] + "   "
                cs = ("   " + d["cs"] + "   ") if d["cs"] else None
                spos = d["ali"][0]
                for start in range(0, len(model), width):
                    s = seq[start:start + width]
                    sn = sum(c not in "- " for c in s)
                    if cs:
                        lines.append("                CS " + cs[start:start + width].rstrip())
                    lines.append(" " * 19 + model[start:start + width])
                    lines.append((" " * 19 + mid[start:start + width]).rstrip())
                    name = qname if pfam else hit["id"]
                    lines.append("  %10.10s %5s %s %-5s" % (name, spos if sn else "-", s.strip() if start == 0 or s.strip() else s, spos + sn - 1 if sn else "-") if s.strip() else "")
                    lines.append("")
                    spos += sn
        if not pfam:
            lines += ["Histogram of all scores:", "score    obs    exp  (one = represents 1 sequences)", "-----    ---    ---", "   10      3      0|===", "", "% Statistical details of theoretical EVD fit:",
                      "              mu =   -10.6639", "", "Total sequences searched: 1", ""]
        lines.append("//")
    lines.append("")
    return lines

# ---------------------------------------------------------------------------------------------- the cases
def spoil(doc, fmt, opts=None, subs=60, cuts=15, tabular=True):
    """A file with one line gone, one value changed, or cut short."""
    opts = opts or {}
    parse_case(doc, fmt, opts, light=True)
    for i in range(len(doc) - 1):
        parse_case(doc, fmt, opts, edit=("del", i, None), light=True)
    for _ in range(subs):
        i = rng.randrange(len(doc) - 1)
        words = doc[i].split(" ")
        full = [j for j, w in enumerate(words) if w]
        if not full:
            continue
        j = rng.choice(full)
        words[j] = rng.choice(("x", "-5", "0", "7", "1.5", "!", "?", "-", "1e-5", "inf", ">>", "#", "//", "[ok]", words[j] + "1", words[j][:-1], words[j] + " " + words[j], ""))
        parse_case(doc, fmt, opts, edit=("sub", i, " ".join(words)), light=True)
    for _ in range(cuts):
        i = rng.randrange(len(doc) - 1)
        parse_case(doc, fmt, opts, edit=("cut", i, rng.randrange(len(doc[i]) + 1)), light=True)

DOMTABS = [("hmmscan3-domtab", True), ("hmmsearch3-domtab", False), ("phmmer3-domtab", False)]
tab_docs, dom_docs, text_docs = [], [], []
for variant in range(6):
    results = search(queries=1 + variant % 3, hits=1 + variant % 4, long_names=variant == 2, empty=2 if variant == 4 else None, no_domains=variant == 5)
    doc = tblout(results, header=variant != 1, footer=variant % 2 == 0)
    if parse_case(doc, "hmmer3-tab"):
        tab_docs.append(doc)
    read_case(doc, "hmmer3-tab")
    todict_case(doc, "hmmer3-tab", {})
    for fmt, hmm_as_hit in DOMTABS:
        doc = domtblout(results, hmm_as_hit, header=variant != 1, footer=variant % 2 == 1)
        if parse_case(doc, fmt):
            dom_docs.append((doc, fmt))
        read_case(doc, fmt)
        todict_case(doc, fmt, {}, "len")
    parse_case(tblout(results), "hmmscan3-domtab")                  # each table read as the other
    parse_case(domtblout(results, True), "hmmer3-tab")
    for program in ("hmmscan", "hmmsearch", "phmmer", "jackhmmer", "nhmmer"):
        for ali in (True, False):
            doc = text3(results, program, ali=ali, ok=variant % 2 == 0, version=("3.0 (March 2010)", "3.1b2 (February 2015)", "3.3.2 (Nov 2020)")[variant % 3], width=(60, 30, 200)[variant % 3])
            if parse_case(doc, "hmmer3-text"):
                text_docs.append((doc, "hmmer3-text"))
            read_case(doc, "hmmer3-text")
    for program in ("hmmpfam", "hmmsearch"):
        for ali in (True, False):
            doc = text2(results, program, ali=ali, width=(50, 25, 50)[variant % 3])
            if parse_case(doc, "hmmer2-text"):
                text_docs.append((doc, "hmmer2-text"))
            read_case(doc, "hmmer2-text")
            todict_case(doc, "hmmer2-text", {})

# Files that are barely files.
ROW = "Globin               PF00042.17 seq1                 -              6e-21   74.6   0.3   9.2e-21   74.0   0.2   1.3   1   0   0   1   1   1   1 Globin family"
DROW = "Globin               PF00042.17   108 seq1                 -            154     6e-21   74.6   0.3   1   1   6.7e-25   9.2e-21   74.0   0.2     1   107     7   112     7   113 0.97 Globin family"
for text in ([""], ["#"], ["# only", "# comments", ""], [ROW], [ROW, ""], [ROW, "", ROW, ""], [ROW, "# [ok]", ROW, ""], [" ".join(ROW.split()[:18]), ""], [" ".join(ROW.split()[:17]), ""],
             [" ".join(ROW.split()[:19]), ""], [ROW.replace("6e-21", "x"), ""], [ROW.replace("  1   0   0", "  1 1.5   0"), ""], [ROW, ROW.replace("seq1", "seq2"), ROW, ""], [ROW, ROW, ""],
             [ROW.replace("seq1 ", "seq1\t"), ""], ["\t" + ROW, ""], [ROW + "\r", ROW.replace("Globin ", "Other  ") + "\r", ""], [ROW.replace("6e-21", "inf").replace("74.6", "nan"), ""]):
    parse_case(text, "hmmer3-tab")
    read_case(text, "hmmer3-tab")
for text in ([""], ["#", ""], [DROW], [DROW, ""], [DROW, DROW.replace("  1   1 ", "  2   2 "), ""], [DROW, DROW.replace("Globin ", "Other  "), DROW, ""], [DROW, DROW.replace("seq1", "seq2"), DROW, ""],
             [" ".join(DROW.split()[:22]), ""], [" ".join(DROW.split()[:21]), ""], [" ".join(DROW.split()[:23]), ""], [DROW.replace("154", "x"), ""], [DROW.replace("0.97", "x"), ""],
             [DROW.replace("    1   107", "  107     1"), ""], [DROW.replace("    7   112", "    0     0"), ""], [DROW, "", DROW, ""], [ROW, ""]):
    for fmt, _ in DOMTABS[:2]:
        parse_case(text, fmt)
    read_case(text, "hmmscan3-domtab")
for text in ([""], ["# hmmscan :: x", ""], ["# hmmscan :: search", "# HMMER 3.0 (March 2010); http://hmmer.org/", "# - - -", "# query file:  x", "# target HMM database:  y  ", "# - - -", "", "[ok]", ""],
             ["# - - -", "# no colon here", "# - - -", ""], ["Query:  q  [L=5]", "Scores for complete sequence", "//", ""], ["no preamble", "Query:  q  [L=5]", "Scores for x", "//", "[ok]", ""],
             ["Query:  q  [L=5]", "Accession:", "Scores for x", "//", ""], ["Query:  q  [L=5]", "Description:", "Scores for x", "//", ""],
             ["Query:  q  [L=5]", "Accession:   A1 ", "Description: two  words ", "Scores for x", "//", ""], ["Query:  q  [L=5]", "Scores for //", ""]):
    parse_case(text, "hmmer3-text")
    read_case(text, "hmmer3-text")
for text in ([""], ["hmmpfam - x", ""], ["hmmpfam - x", "HMMER 2.3.2 (Oct 2003)", "HMMER is free", "- " * 36, "HMM file:  a", "no colon", "- " * 32, ""], ["HMMER", ""], ["- " * 36, "HMM file: a", "- " * 32, ""],
             ["hmmsearch - x", "HMMER 2.3", "- " * 36, "Sequence database: db", "HMM file: h", "- " * 32, "", "Query HMM: g", "Accession: [none]", "Scores for x", "\t[no hits above thresholds]", "//", ""],
             ["hmmpfam - x", "- " * 36, "- " * 32, "Query sequence: q", "Scores", "m desc 1.0 2.0 1", "Parsed for domains:", "m 1/1 1 5 .. 1 5 [] 1.0 2.0", "//", ""],
             ["hmmpfam - x", "- " * 36, "- " * 32, "Query sequence: q", "Scores", "m 1.0 2.0", "Parsed", "//", ""], ["hmmpfam - x", "- " * 36, "- " * 32, "Query sequence: q", "Scores", "m desc 1.0 2.0 1", "Parsed", "//", ""],
             ["hmmpfam - x", "- " * 36, "- " * 32, "Query sequence: q", "Scores", "m desc 1.0 2.0 1", "Parsed", "other 1/1 1 5 .. 1 5 [] 1.0 2.0", "//", ""],
             ["hmmpfam - x", "- " * 36, "- " * 32, "Query sequence: q", "Scores", "m desc 1.0 2.0 1", "Parsed", "m 1/1 1 5 .. 1 5 [] 1.0", "//", ""],
             ["hmmpfam - x", "- " * 36, "- " * 32, "Not a query", ""], ["hmmpfam - x", "- " * 36, "- " * 32, "Query no colon", ""]):
    parse_case(text, "hmmer2-text")
    read_case(text, "hmmer2-text")

small = search(queries=2, hits=2)
spoil(tblout(small), "hmmer3-tab")
spoil(domtblout(small, True), "hmmscan3-domtab")
spoil(domtblout(small, False), "hmmsearch3-domtab", subs=30, cuts=5)
tiny = search(queries=2, hits=2, empty=2)
spoil(text3(tiny, "hmmscan", width=40), "hmmer3-text", subs=150, cuts=20)
spoil(text3(search(queries=1, hits=2, no_domains=True), "hmmsearch", ali=False), "hmmer3-text", subs=60, cuts=10)
spoil(text2(tiny, "hmmpfam", width=40), "hmmer2-text", subs=150, cuts=20)
spoil(text2(search(queries=2, hits=2), "hmmsearch"), "hmmer2-text", subs=80, cuts=10)

# ---------------------------------------------------------------------------------------------- write
WRITERS = ["hmmer3-tab", "hmmscan3-domtab", "hmmsearch3-domtab", "phmmer3-domtab"]
OTHERS = [("blast-tab", {}), ("blast-tab", {"comments": True, "fields": ["qseqid", "sseqid", "evalue", "bitscore", "qstart", "qend", "sstart", "send"]}), ("blast-xml", {}), ("blat-psl", {})]
for n, doc in enumerate(tab_docs):
    for fmt in WRITERS:
        written = write_case(doc, "hmmer3-tab", {}, fmt)
        if written is not None and fmt == "hmmer3-tab":
            parse_case(written.split("\n"), fmt, light=True)                    # and what was written, read back
    for fmt, opts in OTHERS:
        write_case(doc, "hmmer3-tab", {}, fmt, opts)
    write_case(doc, "hmmer3-tab", {}, "hmmer3-tab", single=True)
    write_case(doc, "hmmer3-tab", {}, WRITERS[n % 4], take=0)
    convert_case(doc, "hmmer3-tab", {}, "hmmer3-tab")
for n, (doc, fmt) in enumerate(dom_docs):
    for out in WRITERS:
        written = write_case(doc, fmt, {}, out)
        if written is not None and out == fmt:
            parse_case(written.split("\n"), fmt, light=True)
    write_case(doc, fmt, {}, OTHERS[n % 4][0], OTHERS[n % 4][1])
    write_case(doc, fmt, {}, fmt, single=True)
    convert_case(doc, fmt, {}, WRITERS[n % 4])
for n, (doc, fmt) in enumerate(text_docs):
    for out in WRITERS:
        write_case(doc, fmt, {}, out)
    write_case(doc, fmt, {}, OTHERS[n % 4][0], OTHERS[n % 4][1])
    convert_case(doc, fmt, {}, WRITERS[n % 4])
BLAST = ["q1\th1\t95.00\t20\t1\t0\t1\t20\t101\t120\t1e-05\t38.2", "q1\th2\t100.00\t12\t0\t0\t5\t16\t30\t19\t0.002\t24.3", ""]
for out in WRITERS:
    write_case(BLAST, "blast-tab", {}, out)
    convert_case(BLAST, "blast-tab", {}, out)
    convert_case([""], "hmmer3-tab", {}, out)

# QueryResults that were read and then changed, written: what the writers do for want of each thing they write.
def edits_for(doc, fmt):
    qresults = list(SearchIO.parse(on_disk("\n".join(doc)), fmt))
    qr = next(i for i, q in enumerate(qresults) if len(q))
    hit, hsp = qresults[qr][0], qresults[qr][0][0]
    out = [["set", [qr], a, v] for a, v in (("accession", None), ("accession", "A_long_accession.12"), ("acc", "Q1"), ("seq_len", None), ("seq_len", 123456), ("id", None), ("id", "a_query_with_a_name_longer_than_twenty"), ("description", "d"))]
    out += [["del", [qr], a] for a in ("accession", "seq_len") if a in vars(qresults[qr])]
    out += [["set", [qr, 0], a, v] for a, v in (("accession", None), ("accession", "PF_long_accession.1"), ("acc", "P1"), ("seq_len", {"f": "12.5"}), ("id", "a_hit_with_a_name_longer_than_twenty"), ("description", None),
                                                 ("description", "new  words"), ("evalue", None), ("evalue", {"f": "0.0"}), ("evalue", {"f": "1e-300"}), ("evalue", {"f": "123456.0"}), ("evalue", 3),
                                                 ("bitscore", {"f": "12345.67"}), ("bitscore", None), ("bias", {"f": "0.05"}), ("domain_exp_num", None), ("region_num", {"f": "2.7"}), ("cluster_num", None))]
    out += [["del", [qr, 0], a] for a in ("accession", "seq_len", "evalue", "bitscore", "bias", "domain_exp_num", "region_num", "cluster_num", "overlap_num", "env_num", "domain_obs_num",
                                         "domain_reported_num", "domain_included_num") if a in vars(hit)]
    out += [["set", [qr, 0, 0], a, v] for a, v in (("evalue", None), ("evalue", {"f": "5e-05"}), ("bitscore", {"f": "-3.25"}), ("bias", None), ("domain_index", 12), ("domain_index", None), ("evalue_cond", {"f": "1.0"}),
                                                    ("env_start", None), ("env_start", 0), ("env_end", 99999), ("acc_avg", {"f": "1.0"}), ("acc_avg", None))]
    out += [["del", [qr, 0, 0], a] for a in ("evalue", "bitscore", "bias", "domain_index", "evalue_cond", "env_start", "env_end", "acc_avg") if a in vars(hsp)]
    out += [["set", [qr, 0, 0, 0], a, v] for a, v in (("hit_start", None), ("hit_end", None), ("query_start", None), ("query_end", None), ("hit_start", 0), ("query_end", 10**6))]
    return out
for doc, fmt in [(tab_docs[0], "hmmer3-tab"), (tab_docs[2], "hmmer3-tab"), dom_docs[0], dom_docs[1], dom_docs[6], text_docs[0]]:
    possible = edits_for(doc, fmt)
    for edit in possible:
        for out in ("hmmer3-tab", "hmmscan3-domtab", "hmmsearch3-domtab"):
            write_case(doc, fmt, {}, out, edits=[edit])
    for _ in range(40):
        chosen = rng.sample(possible, 3)
        try:
            write_case(doc, fmt, {}, rng.choice(WRITERS), edits=chosen)
        except (AttributeError, KeyError):
            pass                                     # edits that cannot follow each other: the same thing deleted twice

# SearchIO.index: where each query's results are in a file, and what is read from there when a query is asked for.
for n, doc in enumerate(tab_docs):
    index_suite(doc, "hmmer3-tab", spoiled=n == 1)
for n, (doc, fmt) in enumerate(dom_docs):
    index_suite(doc, fmt, spoiled=n in (0, 4))
for n, (doc, fmt) in enumerate(text_docs):
    index_suite(doc, fmt, spoiled=n in (0, 3, 10, 11, 14))
for text in ([""], ["#"], [ROW], [ROW, ROW.replace("seq1", "seq2"), ROW, ""]):
    for fmt in ("hmmer3-tab", "hmmscan3-domtab", "hmmer3-text", "hmmer2-text"):
        index_case(text, fmt)

finish(OUT)
