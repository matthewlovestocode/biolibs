"""Golden cases for Bio.SearchIO's Exonerate formats -> packages/searchio/test/golden/exonerate.json

  exonerate-text     the alignments as Exonerate prints them, under their headers
  exonerate-vulgar   its "vulgar:" line for each alignment: the alignment as labelled steps
  exonerate-cigar    its "cigar:" line: matches, insertions and deletions

One alignment is made here and printed all three ways, as Exonerate does when asked for all three, so that the
readers can be given the file whole or any part of it. The models differ in what an alignment looks like:

  ungapped, affine:local   DNA against DNA: three rows
  est2genome               the same across introns, which are printed shortened, with their length
  ner                      with stretches left unaligned, printed as their lengths
  protein2dna,             a protein in three-letter codes over the DNA and its translation: four rows, with
  protein2genome           frameshifts, and across introns that may split a codon
  coding2coding            two DNA sequences each with its translation: five rows

Then the files are spoiled a line at a time.

How a case is run and what is recorded of it is in searchio_cases.py, which every format's generator uses.
"""
import os, random
import searchio_cases
from searchio_cases import convert_case, finish, index_case, index_suite, parse_case, read_case, todict_case, write_case

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "packages", "searchio", "test", "golden", "exonerate.json")
rng = random.Random(20261201)
searchio_cases.PATIENCE[0] = 1

NT = "ACGT"
THREE = ["Ala", "Cys", "Asp", "Glu", "Phe", "Gly", "His", "Ile", "Lys", "Leu", "Met", "Asn", "Pro", "Gln", "Arg", "Ser", "Thr", "Val", "Trp", "Tyr", "***", "Xaa", "Unk"]

def dna(n):
    return "".join(rng.choice(NT) for _ in range(n))

# ---------------------------------------------------------------------------------------------- one alignment
def exon_dna(n):
    """Columns of DNA against DNA: the rows, and the vulgar and cigar steps."""
    q, m, t, steps = "", "", "", []
    def step(label, a, b):
        if steps and steps[-1][0] == label and label == "M":
            steps[-1] = (label, steps[-1][1] + a, steps[-1][2] + b)
        else:
            steps.append((label, a, b))
    i = 0
    while i < n:
        r = rng.random()
        if 2 < i < n - 3 and r < 0.04:
            k = rng.randrange(1, 4); q += dna(k); m += " " * k; t += "-" * k; step("G", k, 0); i += k
        elif 2 < i < n - 3 and r < 0.08:
            k = rng.randrange(1, 4); q += "-" * k; m += " " * k; t += dna(k); step("G", 0, k); i += k
        else:
            a = rng.choice(NT); b = a if rng.random() < 0.85 else rng.choice(NT)
            q += a; t += b; m += "|" if a == b else " "; step("M", 1, 1); i += 1
    return {"rows": [q, m, t], "steps": steps}

def exon_protein(codons, shift=False):
    """Columns of a protein over DNA: the protein, the marks, the translation, the DNA."""
    q, m, a, t, steps = "", "", "", "", []
    for i in range(codons):
        r = rng.random()
        if 1 < i < codons - 2 and r < 0.05:
            q += rng.choice(THREE[:20]); m += "   "; a += "<->"; t += "---"; steps.append(("G", 1, 0))
        elif 1 < i < codons - 2 and r < 0.10:
            q += "<->"; m += "   "; a += rng.choice(THREE[:20]); t += dna(3); steps.append(("G", 0, 3))
        elif shift and i == codons // 2:
            k = rng.choice((1, 2)); q += "-" * k; m += "#" * k; a += "#" * k; t += dna(k); steps.append(("F", 0, k))
        else:
            x = rng.choice(THREE); y = x if rng.random() < 0.7 else rng.choice(THREE)
            q += x; a += y; m += "|||" if x == y else rng.choice(("!!!", ":!!", "..!", "   ")); t += dna(3)
            if steps and steps[-1][0] == "M":
                steps[-1] = ("M", steps[-1][1] + 1, steps[-1][2] + 3)
            else:
                steps.append(("M", 1, 3))
    return {"rows": [q, m, a, t], "steps": steps}

def exon_coding(codons):
    """Columns of two coding sequences, each with its translation."""
    qd, qa, m, ta, td = "", "", "", "", ""
    for _ in range(codons):
        x = rng.choice(THREE[:20]); y = x if rng.random() < 0.7 else rng.choice(THREE[:20])
        c = dna(3); d = c if x == y else dna(3)
        qd += c; qa += x; ta += y; td += d; m += "|||" if x == y else "!.!"
    return {"rows": [qd, qa, m, ta, td], "steps": [("C", 3 * codons, 3 * codons)]}

def intron(number, length, forward, rows, split=None):
    """An intron in the target, as the rows show it: 29 columns, with its length in the middle."""
    arrows = ">>>>" if forward else "<<<<"
    label = f"  {arrows} Target Intron {number} {arrows}  "
    ends = ("gt", "ag") if forward else ("ct", "ac")
    target = ends[0] + "." * (len(label) - 4) + ends[1]
    middle = f"{length} bp".center(len(label))
    if rows == 3:
        return [label, middle, target]
    return [label, middle, "++" + " " * (len(label) - 4) + "++", target]

def alignment(model, number=0, forward=None, introns=None, split=False, shift=False):
    """One alignment: its header's values, its picture as whole rows, its vulgar steps."""
    kind = "protein" if model.startswith("protein2") else "coding" if model.startswith("coding2") else "dna"
    if forward is None:
        forward = rng.random() < 0.6
    if introns is None:
        introns = rng.randrange(1, 3) if "genome" in model else 0
    rows = None
    steps = []
    for e in range(introns + 1):
        exon = exon_protein(rng.randrange(6, 22), shift and e == 0) if kind == "protein" else exon_coding(rng.randrange(6, 20)) if kind == "coding" else exon_dna(rng.randrange(15, 90))
        pre, post = None, None
        if kind == "protein" and split and e > 0:
            # the rest of a codon the intron before this exon split: two of its three letters
            exon["rows"] = ["{ly}" + exon["rows"][0], "{||}" + exon["rows"][1], "{ly}" + exon["rows"][2], "{" + dna(2) + "}" + exon["rows"][3]]
            steps.append(("S", 1, 2))
        steps += exon["steps"]
        if e < introns:
            length = rng.randrange(20, 4000)
            if kind == "protein" and split:
                exon["rows"] = [exon["rows"][0] + "{G}", exon["rows"][1] + "{|}", exon["rows"][2] + "{G}", exon["rows"][3] + "{" + dna(1) + "}"]
                steps.append(("S", 0, 1))
            gap = intron(e + 1, length, forward, len(exon["rows"]))
            exon["rows"] = [a + b for a, b in zip(exon["rows"], gap)]
            steps += [("5", 0, 2), ("I", 0, length - 4), ("3", 0, 2)]
        rows = exon["rows"] if rows is None else [a + b for a, b in zip(rows, exon["rows"])]
    if model == "ner" :
        # a stretch of each sequence left unaligned, printed as its length
        a, b = rng.randrange(1, 99), rng.randrange(1, 999)
        more = exon_dna(rng.randrange(15, 40))
        rows = [rows[0] + f"--<{a:4d} >--" + more["rows"][0], rows[1] + " " * 11 + more["rows"][1], rows[2] + f"--<{b:4d} >--" + more["rows"][2]]
        steps += [("N", a, b)] + more["steps"]
    qlen = sum(s[1] for s in steps)
    tlen = sum(s[2] for s in steps)
    qstart = rng.randrange(0, 300)
    tstart = rng.randrange(tlen + 10, 10**6) if not forward else rng.randrange(0, 10**6)
    tend = tstart + tlen if forward else tstart - tlen
    q_reverse = kind == "dna" and model != "est2genome" and rng.random() < 0.15
    return {"model": model, "kind": kind, "rows": rows, "steps": steps, "score": rng.randrange(50, 9000), "q": (qstart + qlen, qstart) if q_reverse else (qstart, qstart + qlen), "t": (tstart, tend),
            "qstrand": "." if kind == "protein" else "-" if q_reverse else "+", "tstrand": "+" if forward else "-", "number": number}

def picture(aln, width=70):
    """The rows cut to the width of a screen, each sequence row with where it starts and ends."""
    rows = aln["rows"]
    numbered = {0, len(rows) - 1}
    lines = []
    qpos, tpos = aln["q"][0] + 1, aln["t"][0]
    numw = len(str(max(aln["t"] + aln["q"]))) + 1
    for start in range(0, len(rows[0]), width):
        chunk = [r[start:start + width] for r in rows]
        qn = sum(c.isalpha() for c in chunk[0]) // (3 if aln["kind"] == "protein" else 1)
        tn = sum(c.isalpha() and c.isupper() for c in chunk[-1])
        tstep = 1 if aln["tstrand"] == "+" else -1
        for i, text in enumerate(chunk):
            if i == 0:
                lines.append(f"{qpos:>{numw}} : {text} : {qpos + qn - 1:>{numw}}")
            elif i == len(rows) - 1:
                lines.append(f"{tpos:>{numw}} : {text} : {tpos + (tn - 1) * tstep:>{numw}}")
            else:
                lines.append(" " * (numw + 3) + text)
        lines.append("")
        qpos += qn; tpos += tn * tstep
    return lines

def one_line(mark, aln, query, target):
    if mark == "vulgar":
        comps = " ".join(f"{label} {a} {b}" for label, a, b in aln["steps"])
    else:
        comps = " ".join(f"{'M' if label in 'MCS' else 'D' if a == 0 else 'I'} {max(a, b)}" for label, a, b in aln["steps"])
    return f"{mark}: {query[0]} {aln['q'][0]} {aln['q'][1]} {aln['qstrand']} {target[0]} {aln['t'][0]} {aln['t'][1]} {aln['tstrand']} {aln['score']} {comps}"

QUERIES = [("gi|296143771|ref|NM_001180731.1|", "Saccharomyces cerevisiae S288c Sip4p (SIP4) mRNA, complete cds"), ("sp|P24813|YAP2_YEAST", "AP-1-like transcription activator YAP2 OS=Saccharomyces cerevisiae"),
           ("est3", ""), ("scer_cad1", "a query")]
TARGETS = [("gi|330443520|ref|NC_001136.10|", "Saccharomyces cerevisiae S288c chromosome IV, complete sequence"), ("gi|330443688|ref|NC_001145.3|", "Saccharomyces cerevisiae S288c chromosome XIII, complete sequence"),
           ("chrI", ""), ("contig_17", "an unplaced contig")]

def output(model, queries=1, hits=2, show=("text", "vulgar", "cigar"), width=70, completed=True, **kw):
    """What Exonerate prints for a search: a list of lines."""
    lines = [f"Command line: [exonerate -m {model} --showalignment yes --showvulgar yes --showcigar yes q.fa t.fa]", "Hostname: [blackbriar]", ""]
    for q in range(queries):
        query = QUERIES[(q + len(model)) % len(QUERIES)]
        for h in range(hits):
            target = TARGETS[(h + q) % len(TARGETS)]
            for n in range(rng.randrange(1, 3)):
                aln = alignment(model, **kw)
                if "text" in show:
                    qdesc = query[1] + (":[revcomp]" if aln["qstrand"] == "-" else "")
                    tdesc = target[1] + (":[revcomp]" if aln["tstrand"] == "-" else "")
                    lines += ["C4 Alignment:", "------------", f"         Query: {query[0]} {qdesc}".rstrip() if qdesc else f"         Query: {query[0]}",
                              f"        Target: {target[0]} {tdesc}" if tdesc else f"        Target: {target[0]}", f"         Model: {model}", f"     Raw score: {aln['score']}",
                              f"   Query range: {aln['q'][0]} -> {aln['q'][1]}", f"  Target range: {aln['t'][0]} -> {aln['t'][1]}", ""]
                    lines += picture(aln, width)
                for mark in ("vulgar", "cigar"):
                    if mark in show:
                        lines.append(one_line(mark, aln, query, target))
                if "text" in show:
                    lines.append("")
    if completed:
        lines.append("-- completed exonerate analysis")
    lines.append("")
    return lines

# ---------------------------------------------------------------------------------------------- the cases
FORMATS = ("exonerate-text", "exonerate-vulgar", "exonerate-cigar")
MODELS = ["ungapped", "affine:local", "affine:global", "est2genome", "ner", "protein2dna", "protein2genome", "protein2genome:bestfit", "coding2coding", "cdna2genome", "genome2genome", "ungapped:trans"]
good = []
for m, model in enumerate(MODELS):
    for variant in range(3):
        show = [("text", "vulgar", "cigar"), ("text",), ("vulgar", "cigar")][variant]
        doc = output(model, queries=1 + (m + variant) % 2, hits=1 + variant % 2, show=show, width=(70, 40, 70)[variant], completed=variant != 1, split=variant == 0, shift=variant == 1)
        for fmt in FORMATS:
            if parse_case(doc, fmt) and variant == 0:
                good.append((doc, fmt))
        read_case(doc, FORMATS[variant])
        todict_case(doc, FORMATS[(m + variant) % 3], {})
for doc in (output("est2genome", show=("vulgar",)), output("protein2genome", show=("cigar",)), output("est2genome", show=("text", "cigar"), forward=False, introns=3),
            output("protein2genome", show=("text", "vulgar"), forward=False, introns=2, split=True), output("protein2dna", show=("text", "vulgar"), shift=True, forward=False),
            output("protein2genome", show=("text",), introns=0, shift=True), output("coding2coding", show=("text",), width=30), output("ner", show=("text", "vulgar"), width=200)):
    for fmt in FORMATS:
        parse_case(doc, fmt)

# Lines that are barely lines.
V = "vulgar: q 0 9 + t 100 109 + 45 M 9 9"
C = "cigar: q 0 9 + t 100 109 + 45 M 9"
for text in ([""], ["-- completed exonerate analysis", ""], ["Command line: [x]", ""], [V], [V, ""], [V, V, ""], [V, V.replace(" t ", " t2 "), V, ""], [V, V.replace("q 0", "q2 0"), V, ""], [V.replace("+ 45", "- 45"), ""],
             [V.replace("9 +", "9 -", 1), ""], [V.replace("9 +", "9 .", 1), ""], [V.replace("9 +", "9 ,", 1), ""], [V.replace("M 9 9", "M 3 3 G 0 2 M 6 4"), ""], [V.replace("M 9 9", "M 3 3 5 0 2 I 0 50 3 0 2 M 6 6"), ""],
             [V.replace("M 9 9", "S 0 1 5 0 2 I 0 50 3 0 2 S 1 2 M 2 6"), ""], [V.replace("M 9 9", "X 9 9"), ""], [V.replace("M 9 9", "MC 9 9"), ""], [V.replace("M 9 9", "M 9"), ""], [V.replace(" M 9 9", ""), ""],
             [V.replace(" M 9 9", " "), ""], [V.replace("M 9 9", "5 0 2 M 3 3 N 4 4 F 0 1 C 3 3"), ""], [V.replace("0 9", "x 9"), ""], ["vulgar", ""], ["vulgar: nothing", ""], ["vulgar:" + V[7:].replace(" ", "\t"), ""],
             [C], [C, ""], [C, C, ""], [C.replace("0 9 +", "9 0 -"), ""], [C.replace("100 109 +", "109 100 -"), ""], [C.replace(" M 9", ""), ""], ["cigar: nothing", ""], [V, C, ""], [C, V, ""],
             ["C4 Alignment:", ""], ["C4 Alignment:", "------------", "         Query: q", "        Target: t", "         Model: ungapped", "     Raw score: 45", "   Query range: 0 -> 9", "  Target range: 100 -> 109", "",
              "   1 : ACGTACGTA :   9", "       |||||||||", " 101 : ACGTACGTA : 109", "", V, C, ""]):
    for fmt in FORMATS:
        parse_case(text, fmt)
    read_case(text, "exonerate-vulgar")
HEAD = ["C4 Alignment:", "------------", "         Query: q a description", "        Target: t another:[revcomp]", "         Model: ungapped", "     Raw score: 45", "   Query range: 0 -> 9",
        "  Target range: 109 -> 100", ""]
ROWS = ["   1 : ACGTACGTA :   9", "       |||||||||", " 109 : ACGTACGTA : 101", ""]
for edit in ({}, {2: "         Query: q"}, {2: "Query:"}, {2: None}, {3: None}, {4: None}, {5: None}, {6: None}, {7: None}, {3: "        Target: t another[revcomp]"}, {3: "        Target: t [revcomp] not"},
             {2: "         Query: q a description:[revcomp]"}, {4: "         Model: protein2dna"}, {4: "         Model: dna2protein"}, {4: "Model:"}, {5: "     Raw score: x"}, {5: "Raw score:"},
             {6: "   Query range: 0 ->"}, {6: "   Query range: 0"}, {6: "   Query range: x -> 9"}, {7: "  Target range: 109 -> 100 -> 5"}, {8: "not blank"}, {4: "         Model: NER"}, {4: "         Model: coding2coding"}):
    head = [edit.get(i, line) for i, line in enumerate(HEAD) if edit.get(i, line) is not None]
    for rows in (ROWS, ROWS[:3], [], ROWS[:1], ROWS[:2] + ["x"], ROWS + ROWS, ROWS + ["   1 : ACG :   3", "       |||", "       |||", " 101 : ACG : 103", ""],
                 ["   1 : ACGTACGTA :   9", "       AlaCysAsp", "       |||||||||", " 109 : ACGTACGTA : 101", ""], ["   1 : ACGT  >>>> Target Intron 1 >>>>  A :   9", "       ||||            7 bp             |", " 109 : ACGTgt.........................agA : 101", ""]):
        parse_case(head + rows + [""], "exonerate-text")
    parse_case(head + ROWS + ["vulgar: q 0 9 + t 109 100 - 45 M 9 9", ""], "exonerate-vulgar")
    parse_case(head + ROWS + ["cigar: q 0 9 + t 109 100 - 45 M 9", ""], "exonerate-cigar")

# A file with one line gone, one word changed, or cut short.
def spoil(doc, fmts, subs=120, cuts=20):
    for fmt in fmts:
        parse_case(doc, fmt, light=True)
        for i in range(len(doc) - 1):
            parse_case(doc, fmt, edit=("del", i, None), light=True)
    for _ in range(subs):
        i = rng.randrange(len(doc) - 1)
        words = doc[i].split(" ")
        full = [j for j, w in enumerate(words) if w]
        if not full:
            continue
        j = rng.choice(full)
        words[j] = rng.choice(("x", "-5", "0", "7", "+", "-", ".", ",", "M", "S", "I", "F", "#", "###", "{G}", "{ly}", ":", "->", "Intron", "bp", ">>>>", "NER", words[j] + "1", words[j][:-1], words[j] + " " + words[j], "",
                               words[j].replace("|", "#", 1), words[j].replace("A", "-", 1), words[j].lower()))
        for fmt in fmts:
            parse_case(doc, fmt, edit=("sub", i, " ".join(words)), light=True)
    for _ in range(cuts):
        i = rng.randrange(len(doc) - 1)
        for fmt in fmts:
            parse_case(doc, fmt, edit=("cut", i, rng.randrange(len(doc[i]) + 1)), light=True)

spoil(output("est2genome", hits=1, width=60), FORMATS)
spoil(output("protein2genome", hits=1, width=60, split=True, introns=1), FORMATS)
spoil(output("protein2dna", hits=1, shift=True), ("exonerate-text",))
spoil(output("coding2coding", hits=1), ("exonerate-text",), subs=60)
spoil(output("ner", hits=1), ("exonerate-text", "exonerate-vulgar"), subs=60)
spoil(output("affine:local", queries=2, show=("vulgar", "cigar")), ("exonerate-vulgar", "exonerate-cigar"), subs=60)

# Exonerate's results written as the formats that have writers: there is none for its own.
OUTS = [("blast-tab", {}), ("blast-tab", {"comments": True, "fields": ["qseqid", "sseqid", "qstart", "qend", "sstart", "send", "qseq", "sseq"]}), ("blast-xml", {}), ("blat-psl", {}), ("blat-psl", {"pslx": True}),
        ("hmmer3-tab", {}), ("hmmscan3-domtab", {})]
for n, (doc, fmt) in enumerate(good):
    for out, opts in OUTS:
        write_case(doc, fmt, {}, out, opts)
    for a, v in (("seq_len", 10**6),):
        write_case(doc, fmt, {}, "blat-psl", edits=[["set", [0], a, v], ["set", [0, 0], a, 10**7]] + [["set", [0, 0, 0], c, 1] for c in
                   ("match_num", "mismatch_num", "match_rep_num", "n_num", "query_gapopen_num", "query_gap_num", "hit_gapopen_num", "hit_gap_num")] + [["set", [0, 0, 0], "_has_hit_strand", True]])
    convert_case(doc, fmt, {}, "blast-tab", {"fields": ["qseqid", "sseqid", "qstart", "qend", "sstart", "send"]})

# SearchIO.index: where each query's results are in a file, and what is read from there when a query is asked for.
for n, (doc, fmt) in enumerate(good):
    index_suite(doc, fmt, spoiled=n in (0, 1, 2, 9, 10, 11, 18, 19, 20))
for text in ([""], [V], [V, ""], [C, ""], [V, V.replace("q 0", "q2 0"), V, ""], ["vulgar: nothing", ""], ["C4 Alignment:", ""], ["C4 Alignment:", "", "Query: q", ""]):
    for fmt in FORMATS:
        index_case(text, fmt)

finish(OUT)
