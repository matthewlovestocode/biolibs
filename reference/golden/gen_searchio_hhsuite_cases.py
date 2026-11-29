"""Golden cases for Bio.SearchIO's HHsuite format -> packages/searchio/test/golden/hhsuite.json

"hhsuite2-text" and "hhsuite3-text": what hhsearch and hhblits print, which Biopython reads with one reader under
both names. The files are made here: the summary, the table of matches, and for each match its numbered block —
a description, a line of scores, and the alignment a screenful at a time, each sequence shown as its own row among
rows of consensus, secondary structure and confidence. There is one query to a file.

How a case is run and what is recorded of it is in searchio_cases.py, which every format's generator uses.
"""
import os, random
import searchio_cases
from searchio_cases import convert_case, finish, index_case, parse_case, read_case, spoil, todict_case, write_case

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "packages", "searchio", "test", "golden", "hhsuite.json")
rng = random.Random(20261203)
searchio_cases.PATIENCE[0] = 2

AA = "ACDEFGHIKLMNPQRSTVWY"
DESCS = ["Agglutinin isolectin 1; carbohydrate-binding protein, hevein domain; HET: NAG; 1.4A {Triticum aestivum} PDB: 1wgc_A*", "Hevein; chitin-binding, allergen {Hevea brasiliensis}",
         "; starts with a mark", "", "PF00187.19 ; Chitin_bind_1 ; Chitin recognition protein"]

def match(number, hit_id, query_id, width=80, dssp=False, short_name=False):
    """One numbered block: its description, its scores, and its alignment."""
    n = rng.randrange(10, 190)
    q, t = "", ""
    for i in range(n):
        r = rng.random()
        a = rng.choice(AA)
        if 0 < i < n - 1 and r < 0.05:
            q += "-"; t += a
        elif 0 < i < n - 1 and r < 0.10:
            q += a; t += "-"
        else:
            q += a; t += a if rng.random() < 0.6 else rng.choice(AA)
    qpos, tpos = rng.randrange(1, 60), rng.randrange(1, 300)
    qtotal, ttotal = rng.randrange(200, 400), rng.randrange(400, 900)
    lines = [f"No {number}", f">{hit_id} {DESCS[number % len(DESCS)]}".rstrip() + (" " if number % 4 == 3 else ""),
             f"Probab={rng.uniform(1, 100):.2f}  E-value={rng.choice(('3.7e-34', '0.0012', '1', '1.2E-05', '95')):}  Score={rng.uniform(5, 250):.2f}  Aligned_cols={n}  Identities={rng.randrange(10, 100)}%  "
             f"Similarity={rng.uniform(-0.5, 2):.3f}  Sum_probs={rng.uniform(1, 170):.1f}", ""]
    name = lambda who, text: f"{who} {text[:14]:<14}"
    for start in range(0, n, width):
        qc, tc = q[start:start + width], t[start:start + width]
        qn, tn = sum(c != "-" for c in qc), sum(c != "-" for c in tc)
        qe, te = qpos + max(qn, 1) - 1, tpos + max(tn, 1) - 1
        row = lambda who, text, seq, a, b, total: f"{name(who, text)} {a:4d} {seq} {b:4d} ({total})"
        lines += [row("Q", "ss_pred", "".join(rng.choice("hec") for _ in qc), qpos, qe, qtotal)] if number % 2 else []
        lines += [row("Q", query_id, qc, qpos, qe, qtotal), row("Q", "Consensus", "".join(c.lower() if rng.random() < 0.6 else "~" for c in qc), qpos, qe, qtotal),
                  " " * 22 + "".join("|" if a == b else rng.choice("+.- ") for a, b in zip(qc, tc)),
                  row("T", "Consensus", "".join(c.lower() if rng.random() < 0.6 else "~" for c in tc), tpos, te, ttotal), row("T", hit_id, tc, tpos, te, ttotal)]
        if dssp:
            lines.append(row("T", "ss_dssp", "".join(rng.choice("HEGTSBC") for _ in tc), tpos, te, ttotal))
        lines += [row("T", "ss_pred", "".join(rng.choice("hec") for _ in tc), tpos, te, ttotal), "Confidence" + " " * 12 + "".join(rng.choice("0123456789") for _ in qc), "", ""]
        qpos += qn; tpos += tn
    return lines

def report(matches=3, query="2UVO:A|PDBID|CHAIN|SEQUENCE", done=True, width=80, dssp=False, repeat=False, version=2):
    """What hhsearch prints, as a list of lines."""
    lines = [f"Query         {query}", f"Match_columns {rng.randrange(100, 400)}", "No_of_seqs    1 out of 1", "Neff          1", "Searched_HMMs 34", "Date          Fri Feb 15 16:34:13 2019",
             "Command       hhsearch -i 2uvoA.fasta -d /pdb70" if version == 2 else "Command       hhblits -i q.a3m -d uniclust30 -o out.hhr", "",
             " No Hit                             Prob E-value P-value  Score    SS Cols Query HMM  Template HMM"]
    ids = [("2uvo_A" if not repeat or m % 2 else "1ulk_A") if m < 3 else f"{m}abc_{'AB'[m % 2]}" for m in range(1, matches + 1)]
    for m, hit_id in enumerate(ids, 1):
        lines.append(f"{m:3d} {(hit_id + ' ' + DESCS[m % len(DESCS)])[:30]:<30} {rng.uniform(1, 100):5.1f} {rng.uniform(0, 1):7.2g} {rng.uniform(0, 1):7.2g} {rng.uniform(5, 250):6.1f} {0.0:5.1f} {rng.randrange(20, 170):4d}"
                     f" {1:4d}-{171:<4d} {1:4d}-{171:<4d} (171)")
    lines.append("")
    for m, hit_id in enumerate(ids, 1):
        lines += match(m, hit_id, query, width, dssp)
    if done:
        lines.append("Done!")
    lines.append("")
    return lines

docs = []
for v in range(8):
    doc = report(matches=(3, 1, 5, 2, 12, 0, 4, 3)[v], query=("2UVO:A|PDBID|CHAIN|SEQUENCE", "q", "sp|P02876|AGI2_WHEAT Agglutinin isolectin 2 OS=Triticum aestivum", "query ")[v % 4], done=v % 3 != 1,
                 width=(80, 80, 40, 200)[v % 4], dssp=v == 6, repeat=v in (2, 7), version=2 + v % 2)
    for fmt in ("hhsuite2-text", "hhsuite3-text"):
        if parse_case(doc, fmt) and fmt == "hhsuite2-text":
            docs.append(doc)
        read_case(doc, fmt)
    for key in (None, "len"):
        todict_case(doc, "hhsuite2-text", {}, key)

B = ["Query         q", "Match_columns 20", "", " No Hit  Prob", "  1 h1 a hit 99.0", "", "No 1", ">h1 a hit; described", "Probab=99.95  E-value=3.7e-34  Score=210.31  Aligned_cols=8", "",
     "Q q                 1 ACDEFGHI    8 (20)", "Q Consensus         1 ~cdefgh~    8 (20)", "                      |||||||.", "T Consensus        11 ~cdefgh~   18 (99)", "T h1                11 ACDEFGHK   18 (99)", "", "Done!", ""]
def changed(lines, **edits):
    out = list(lines)
    for at, new in sorted(((int(k[1:]), v) for k, v in edits.items()), reverse=True):
        if new is None: del out[at]
        else: out[at] = new
    return out
for text in ([""], ["Query q", ""], B, B[:-2] + [""], B[:6], changed(B, a0="Query"), changed(B, a0="Query         q with words  "), changed(B, a0="No query here"), changed(B, a1="Match_columns"), changed(B, a1="Match_columns x"),
             changed(B, a2=None), changed(B, a6="No 1 "), changed(B, a6="No x"), changed(B, a6="No  12"), changed(B, a7="not a description"), changed(B, a7=">h1"), changed(B, a7=">h1 ;; ; marks"), changed(B, a8="Probab=x"),
             changed(B, a8="Probab=99.95 nothing"), changed(B, a8="a=b=c"), changed(B, a8=""), changed(B, a8="E-value=1e-5 Score=2 Other=x"), changed(B, a10=None), changed(B, a14=None), changed(B, a10="Q q                 1 ACDEFGH    7 (20)"),
             changed(B, a10="Q q                 9 ACDEFGHI    2 (20)"), changed(B, a10="Q q                 0 ACDEFGHI    8 (20)"), changed(B, a10="Q q                 1 acdefghi    8 (20)"), changed(B, a14="T ss_dssp          11 HHHHEEEC   18 (99)"),
             changed(B, a13="T h1                11 ACDEFGHK   18 (99)", a14="T h1                19 LMNPQRST   26 (99)", a10="Q q                 1 ACDEFGHIKLMNPQRS   16 (20)"), B[:16] + B[6:], B[:16] + changed(B[6:], a1=">h2 another"),
             B[:9] + ["", "", ""] + B[9:], changed(B, a9="not blank"), changed(B, a15="Done!", a16=""), changed(B, a16="No 2"), ["x"] * 30):
    parse_case(text, "hhsuite2-text")
    read_case(text, "hhsuite3-text")

WORDS = ("x", "-5", "0", "7", "1.5", "No", "Q", "T", ">", ">x", "=", "a=b", "Done!", "Consensus", "Query", "Match_columns", "(9)", "ACDE", "--")
spoil(rng, report(matches=3, width=60, repeat=True), ("hhsuite2-text",), WORDS, subs=200, cuts=25)
spoil(rng, report(matches=2, dssp=True, done=False), ("hhsuite3-text",), WORDS, subs=100, cuts=15)

OUTS = [("blast-tab", {}), ("blast-tab", {"comments": True, "fields": ["qseqid", "sseqid", "evalue", "qstart", "qend", "sstart", "send", "qseq", "sseq", "qlen"]}), ("blast-xml", {}), ("blat-psl", {}), ("hmmer3-tab", {}),
        ("hmmscan3-domtab", {})]
for doc in docs:
    for out, opts in OUTS:
        write_case(doc, "hhsuite2-text", {}, out, opts)
    convert_case(doc, "hhsuite3-text", {}, "blast-tab", OUTS[1][1])

# Neither has an indexer, and SearchIO.index says so.
index_case(docs[0], "hhsuite2-text")

finish(OUT)
