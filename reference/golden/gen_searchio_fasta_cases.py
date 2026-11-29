"""Golden cases for Bio.SearchIO's FASTA format -> packages/searchio/test/golden/fasta.json

"fasta-m10": what Bill Pearson's FASTA programs (fasta, ssearch, ggsearch, tfastx and the rest) write with -m 10.
The files are made here: for each query the block of "; name: value" lines the programs write, then each hit
with its scores and the two sequences as -m 10 shows them — with some of what lies either side of the alignment,
and the positions that say how much. Proteins and DNA, both strands, hits with several alignments.

A file that stops before its first query, or in the middle of a hit, is one Biopython never finishes reading.

How a case is run and what is recorded of it is in searchio_cases.py, which every format's generator uses.
"""
import os, random
import searchio_cases
from searchio_cases import convert_case, finish, index_case, index_suite, parse_case, read_case, spoil, todict_case, write_case

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "packages", "searchio", "test", "golden", "fasta.json")
rng = random.Random(20261202)
searchio_cases.PATIENCE[0] = 1

AA, NT = "ACDEFGHIKLMNPQRSTVWY", "ACGT"

def wrap(seq, width=60):
    return [seq[i:i + width] for i in range(0, len(seq), width)] or [""]

def alignment(protein, pad=False):
    """One alignment as -m 10 shows it: each sequence with context either side, and where the alignment lies in it."""
    alphabet = AA if protein else NT
    n = rng.randrange(8, 90)
    q, h, cons = "", "", ""
    for i in range(n):
        r = rng.random()
        a = rng.choice(alphabet)
        if 0 < i < n - 1 and r < 0.05:
            q += "-"; h += a; cons += " "
        elif 0 < i < n - 1 and r < 0.10:
            q += a; h += "-"; cons += " "
        else:
            b = a if rng.random() < 0.7 else rng.choice(alphabet)
            q += a; h += b; cons += ":" if a == b else rng.choice(". ")
    lead, trail = rng.randrange(0, 6), rng.randrange(0, 6)
    shift = rng.randrange(1, 4) if pad else 0
    ctx = lambda k: "".join(rng.choice(alphabet) for _ in range(k))
    qshow = ctx(lead + shift) + q + ctx(trail)
    hshow = "-" * shift + ctx(lead) + h + ctx(trail)
    out = {"cons": " " * (lead + shift) + cons}
    for name, show, aligned, before in (("q", qshow, q, lead + shift), ("h", hshow, h, lead)):
        residues = sum(c != "-" for c in aligned)
        reverse = not protein and rng.random() < 0.3
        display = rng.randrange(1, 500) if not reverse else rng.randrange(600, 1200)
        start = display + before if not reverse else display - before
        stop = start + residues - 1 if not reverse else start - residues + 1
        out[name] = {"show": show, "display": display, "start": start, "stop": stop}
    return out

def m10(program="fasta36", queries=2, hits=2, protein=True, hsps=1, pad=False, table=True, width=60):
    """A FASTA -m 10 file, as a list of lines."""
    unit = "aa" if protein else "nt"
    title = {"fasta36": "FASTA searches a protein or DNA sequence data bank", "ssearch36": "SSEARCH performs a Smith-Waterman search", "ggsearch36": "GGSEARCH performs a global/global database searches",
             "tfastx36": "TFASTX compares a protein to a translated DNA data bank", "lalign36": "LALIGN finds non-overlapping local alignments", "glsearch36": "GLSEARCH performs a global-query/local-library search"}[program]
    lines = [f"# {program} -m 10 query.fa db.fa", title, " version 36.3.5c Dec, 2011(preload8)", "Please cite:", " W.R. Pearson & D.J. Lipman PNAS (1988) 85:2444-2448", "", "Query: query.fa"]
    for q in range(1, queries + 1):
        qid = f"gi|{10955260 + q}|ref|NP_{q:06d}.1|" if q % 2 else f"random_s{q:02d}"
        qdesc = ["", "a query that is described", "plasmid mobilization [Escherichia coli]"][q % 3]
        qlen = rng.randrange(200, 900)
        lines += [f"  {q}>>>{qid} {qdesc} - {qlen} {unit}" if qdesc else f"  {q}>>>{qid} - {qlen} {unit}", "Library: db.fa", "     2096230 residues in     5 sequences", "",
                  "Statistics: (shuffled [500]) MLE statistics: Lambda= 0.1819;  K=0.01289", " statistics sampled from 5 (5) to 500 sequences", "Algorithm: FASTA (3.7 Nov 2010) [optimized]",
                  "Parameters: BL50 matrix (15:-5), open/ext: -10/-2", " Scan time:  0.000", ""]
        names = [(f"gi|{16130000 + 7 * q + h}|ref|NP_{416660 + h}.{q}|", ["hypothetical protein [Escherichia coli str. K-12 substr. MG1655]", "", "transposase"][h % 3], rng.randrange(100, 3000)) for h in range(hits)]
        if table:
            lines.append("The best scores are:                                      opt bits E(5)")
            for hid, hdesc, hlen in names:
                lines.append(f"{(hid + ' ' + hdesc)[:50]:<50} ({hlen:4d})   {rng.randrange(20, 900):3d} {rng.uniform(10, 200):4.1f} {rng.uniform(0, 1):7.2g}")
            lines.append("")
        lines += [f">>>{qid}, {qlen} {unit} vs db.fa library", f"; pg_name: {program}", "; pg_ver: 36.3.5c", f"; pg_argv: {program} -m 10 query.fa db.fa", "; pg_name_alg: FASTA", "; pg_ver_rel: 3.7 Nov 2010",
                  "; pg_matrix: BL50 (15:-5)", "; pg_open-ext: -10 -2", "; pg_ktup: 2", "; mp_extrap: 60000 500", "; mp_stats: (shuffled [500]) MLE statistics: Lambda= 0.1819;  K=0.01289", "; mp_KS: -0.0000 (N=0) at  20",
                  "; mp_Algorithm: FASTA (3.7 Nov 2010) [optimized]", "; mp_Parameters: BL50 matrix (15:-5) ktup: 2  join: 36, opt: 24, open/ext: -10/-2, width:  16"]
        for hid, hdesc, hlen in names:
            for n in range(hsps):
                lines.append(f">>{hid} {hdesc}".rstrip() if n == 0 else ">--")
                aln = alignment(protein, pad)
                score = "sw" if program != "fasta36" or rng.random() < 0.5 else "bs"
                lines += [f"; fa_frame: {'f' if aln['q']['start'] <= aln['q']['stop'] else 'r'}", f"; fa_initn: {rng.randrange(20, 900):3d}", f"; fa_init1: {rng.randrange(20, 900):3d}", f"; fa_opt: {rng.randrange(20, 900):3d}",
                          f"; fa_z-score: {rng.uniform(50, 900):.1f}", f"; fa_bits: {rng.uniform(15, 300):.1f}", f"; fa_expect: {rng.choice((0.36, 1.2e-10, 2.5e-56, 0, 7.4)):7.2g}", f"; {score}_score: {rng.randrange(20, 900)}",
                          f"; {score}_ident: {rng.uniform(0.2, 1):.3f}", f"; {score}_sim: {rng.uniform(0.2, 1):.3f}", f"; {score}_overlap: {len(aln['cons'].strip())}"]
                for who, name, length in (("q", qid, qlen), ("h", hid, hlen)):
                    lines += [f">{name[:12]} ..", f"; sq_len: {length}", "; sq_offset: 1", f"; sq_type: {'p' if protein else 'D'}", f"; al_start: {aln[who]['start']}", f"; al_stop: {aln[who]['stop']}",
                              f"; al_display_start: {aln[who]['display']}"] + wrap(aln[who]["show"], width)
                lines += ["; al_cons:"] + wrap(aln["cons"], width)
        lines.append(">>><<<")
    lines += [">>>///", "", f"{rng.randrange(100, 9000)} residues in {queries} query   sequences", "2096230 residues in 5 library sequences", " Tcomplib [36.3.5c] (2 proc)", " start: Mon Nov 30 2026 done: Mon Nov 30 2026", ""]
    return lines

docs = []
for v, program in enumerate(("fasta36", "ssearch36", "ggsearch36", "glsearch36", "lalign36", "tfastx36")):
    for protein in (True, False):
        doc = m10(program, queries=1 + v % 3, hits=1 + (v + protein) % 3, protein=protein, hsps=1 + v % 2, pad=v % 3 == 1, table=v != 2, width=(60, 30, 200)[v % 3])
        if parse_case(doc, "fasta-m10"):
            docs.append(doc)
        read_case(doc, "fasta-m10")
        for key in (None, "len", "desc"):
            todict_case(doc, "fasta-m10", {}, key)

# The same hit met twice, a table with a gap under its heading, and files that are barely files.
twice = m10(queries=1, hits=1, protein=False)
again = [i for i, line in enumerate(twice) if line.startswith(">>gi")][0]
end = twice.index(">>><<<")
parse_case(twice[:end] + twice[again:end] + twice[end:], "fasta-m10")
gap = m10(queries=1, hits=2)
at = [i for i, line in enumerate(gap) if line.startswith("The best scores")][0]
parse_case(gap[:at + 1] + [""] + gap[at + 1:], "fasta-m10")
parse_case(gap[:at + 1] + ["", ""] + gap[at + 3:], "fasta-m10")
HEAD = ["FASTA searches a protein or DNA sequence data bank", " version 36.3.5c Dec, 2011", "Query: q.fa"]
Q = ["  1>>>q1 a query - 20 aa", "Library: db.fa", ""]
HIT = [">>>q1, 20 aa vs db.fa library", "; pg_name: fasta36", ">>h1 a hit", "; fa_initn: 23", "; fa_expect: 0.36", "; sw_ident: 0.250", "; sw_sim: 0.583", ">q1 ..", "; sq_len: 20", "; sq_type: p", "; al_start: 2",
       "; al_stop: 9", "; al_display_start: 1", "MKKDKKYQIM", ">h1 ..", "; sq_len: 107", "; sq_type: p", "; al_start: 17", "; al_stop: 24", "; al_display_start: 16", "ARSIVVMTSN", "; al_cons:", " .. :  : ", ">>><<<", ">>>///", ""]
def changed(lines, **edits):
    out = list(lines)
    for at, new in sorted(((int(k[1:]), v) for k, v in edits.items()), reverse=True):
        if new is None: del out[at]
        else: out[at] = new
    return out
for text in ([""], HEAD, HEAD + [""], HEAD + Q, HEAD + [">>>///", ""], HEAD + [">>><<<", ">>>///", ""], HEAD + Q + [">>>///", ""], HEAD + Q + HIT, HEAD[2:] + Q + HIT, [" version", "Query"] , ["Query"], ["Query", ""],
             HEAD + ["  1>>>q1 - 20", "Library: db.fa", ">>>///", ""], HEAD + ["  1>>>q1 - 20 nt", "Library:", ">>>///", ""], HEAD + ["  1>>>q1 a - b - 20 aa  ", "Library: db.fa extra", ">>>///", ""],
             HEAD + HIT, HEAD + Q + changed(HIT, a0=">>>other, 20 aa"), HEAD + Q + changed(HIT, a2=">>h1"), HEAD + Q + changed(HIT, a7=">other .."), HEAD + Q + changed(HIT, a14=">other .."),
             HEAD + Q + changed(HIT, a9="; sq_type: D", a16="; sq_type: D"), HEAD + Q + changed(HIT, a9="; sq_type: D"), HEAD + Q + changed(HIT, a10="; al_start: 9", a11="; al_stop: 2", a12="; al_display_start: 10", a9="; sq_type: D", a16="; sq_type: D"),
             HEAD + Q + changed(HIT, a10="; al_start: 5"), HEAD + Q + changed(HIT, a11="; al_stop: 99"), HEAD + Q + changed(HIT, a12=None), HEAD + Q + changed(HIT, a13="-KKDKKYQIM"), HEAD + Q + changed(HIT, a13="MKKDKKYQIM--", a20="ARSIVVMTSN--"),
             HEAD + Q + changed(HIT, a21=None, a22=None), HEAD + Q + changed(HIT, a22=" .. :"), HEAD + Q + changed(HIT, a3="; fa_initn: x"), HEAD + Q + changed(HIT, a3="; no underscore: 1"), HEAD + Q + changed(HIT, a3="; fa_s-w opt: 77"),
             HEAD + Q + changed(HIT, a3="not an attribute"), HEAD + Q + changed(HIT, a13="MKKD>KKYQIM"), HEAD + Q + changed(HIT, a22="; al_extra: 1"), HEAD + Q + HIT[:23] + [">--"] + HIT[3:], HEAD + Q + HIT[:2] + [">--"] + HIT[3:],
             ["tfastx", "Query"] + Q + HIT, ["TFASTX compares", "Query"] + Q + changed(HIT, a13="MKKDKKYQ"), ["nothing known", "Query"] + Q + HIT, ["prss", "Query"] + Q + HIT):
    parse_case(text, "fasta-m10")
    read_case(text, "fasta-m10")

WORDS = ("x", "-5", "0", "7", "1.5", ">>", ">>>", ">", ";", ">--", "p", "D", ">>><<<", ">>>///", "al_start:", "sq_type:", "-", "aa", "nt", "Query", "The best scores are:")
spoil(rng, m10("fasta36", queries=2, hits=2, hsps=2), ("fasta-m10",), WORDS, subs=200, cuts=25)
spoil(rng, m10("ssearch36", queries=1, hits=2, protein=False, pad=True), ("fasta-m10",), WORDS, subs=120, cuts=15)
spoil(rng, m10("tfastx36", queries=1, hits=1), ("fasta-m10",), WORDS, subs=60, cuts=10)

OUTS = [("blast-tab", {}), ("blast-tab", {"comments": True, "fields": ["qseqid", "sseqid", "pident", "ppos", "evalue", "bitscore", "qstart", "qend", "sstart", "send", "qseq", "sseq", "qlen", "slen"]}), ("blast-xml", {}),
        ("blat-psl", {}), ("hmmer3-tab", {}), ("hmmsearch3-domtab", {})]
for doc in docs:
    for out, opts in OUTS:
        write_case(doc, "fasta-m10", {}, out, opts)
    convert_case(doc, "fasta-m10", {}, "blast-tab", OUTS[1][1])

# SearchIO.index: where each query's results are in a file, and what is read from there when a query is asked for.
for n, doc in enumerate(docs):
    index_suite(doc, "fasta-m10", spoiled=n in (0, 3))
for text in ([""], HEAD, HEAD + Q + HIT, HEAD + Q + HIT + Q[:1] + HIT):
    index_case(text, "fasta-m10")

finish(OUT)
