"""Golden cases for Bio.SearchIO's BLAT format -> packages/searchio/test/golden/blat.json

"blat-psl": BLAT's PSL, a table of alignments each given as a row of ungapped blocks, and PSLX, which adds the
blocks' sequences. The files are made here: an alignment is a random run of blocks with random gaps between them,
laid on a random strand of a query and a target, and the counts PSL gives of it are worked out from that — for
DNA against DNA, for translated searches (two strands, blocks the same size on both sides) and for protein
against translated DNA (blocks three times the size on the target), which the reader has to tell apart.

  parse     every QueryResult of a file, or the ones before the fault, and the fault
  read      the one QueryResult of a file
  write     QueryResults read from a file, perhaps altered, written as PSL, PSLX and BLAST's formats
  convert   one file to another
  todict    QueryResults by key

How a case is run and what is recorded of it is in searchio_cases.py, which every format's generator uses.
"""
import os, random
from Bio import SearchIO
from searchio_cases import convert_case, finish, index_case, index_suite, on_disk, parse_case, read_case, todict_case, write_case

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "packages", "searchio", "test", "golden", "blat.json")
rng = random.Random(20261129)

HEADER = ["psLayout version 3", "",
          "match\tmis- \trep. \tN's\tQ gap\tQ gap\tT gap\tT gap\tstrand\tQ        \tQ   \tQ    \tQ  \tT        \tT   \tT    \tT  \tblock\tblockSizes \tqStarts\t tStarts",
          "     \tmatch\tmatch\t   \tcount\tbases\tcount\tbases\t      \tname     \tsize\tstart\tend\tname     \tsize\tstart\tend\tcount", "-" * 159]

def row(qname, qsize, tname, tsize, kind, pslx=False):
    """One line of PSL: `kind` is "dna" (one strand), "dnax" (two, translated both ways) or "prot" (protein query)."""
    mul = 3 if kind == "prot" else 1
    n = rng.randrange(1, 5)
    sizes = [rng.randrange(3, 40) for _ in range(n)]
    qgaps = [rng.choice((0, 0, rng.randrange(1, 30))) for _ in range(n - 1)]
    tgaps = [rng.choice((0, rng.randrange(1, 200), rng.randrange(1, 5000))) if g else rng.randrange(1, 300) for g in qgaps]
    q0 = rng.randrange(0, qsize - sum(sizes) - sum(qgaps))
    t0 = rng.randrange(0, tsize - mul * sum(sizes) - sum(tgaps))
    qstarts, tstarts = [q0], [t0]
    for i in range(n - 1):
        qstarts.append(qstarts[-1] + sizes[i] + qgaps[i])
        tstarts.append(tstarts[-1] + mul * sizes[i] + tgaps[i])
    strand = {"dna": rng.choice("+-"), "dnax": rng.choice(("++", "+-", "-+", "--")), "prot": rng.choice(("++", "+-"))}[kind]
    qspan = (qstarts[0], qstarts[-1] + sizes[-1])
    tspan = (tstarts[0], tstarts[-1] + mul * sizes[-1])
    qstart, qend = qspan if strand[0] == "+" else (qsize - qspan[1], qsize - qspan[0])
    tstart, tend = tspan if len(strand) == 1 or strand[1] == "+" else (tsize - tspan[1], tsize - tspan[0])
    total = sum(sizes)
    mismatches = rng.randrange(0, total // 4 + 1)
    rep = rng.choice((0, 0, rng.randrange(0, total - mismatches + 1)))
    ncount = rng.choice((0, 0, rng.randrange(0, 3)))
    cols = [total - mismatches - rep, mismatches, rep, ncount, sum(1 for g in qgaps if g), sum(qgaps), sum(1 for g in tgaps if g), sum(tgaps), strand, qname, qsize, qstart, qend,
            tname, tsize, tstart, tend, n, ",".join(map(str, sizes)) + ",", ",".join(map(str, qstarts)) + ",", ",".join(map(str, tstarts)) + ","]
    if pslx:
        alphabet = "acgt" if kind != "prot" else "ACDEFGHIKLMNPQRSTVWY"
        cols.append(",".join("".join(rng.choice(alphabet) for _ in range(s)) for s in sizes) + ",")
        cols.append(",".join("".join(rng.choice(alphabet) for _ in range(s)) for s in sizes) + ",")
    return "\t".join(map(str, cols))

def psl_file(kind, queries=2, hits=2, header=True, pslx=False, revisit=False):
    """A PSL file, as a list of lines."""
    lines = list(HEADER) if header else []
    for q in range(1, queries + 1):
        qsize = rng.randrange(300, 2000)
        targets = [(f"chr{h}" if kind != "prot" else f"scaffold_{h}", rng.randrange(20000, 9 * 10**7)) for h in range(1, hits + 1)]
        order = targets + targets[:1] if revisit else targets          # a target met again after another: one hit, not two
        for tname, tsize in order:
            for _ in range(rng.randrange(1, 4)):
                lines.append(row(f"query{q}|len{qsize}", qsize, tname, tsize, kind, pslx))
    if revisit:
        lines.append(row("query1|len900", 900, "chr1", 50000, kind, pslx))    # and a query met again: a result of its own
    lines.append("")
    return lines

docs = []
for i, kind in enumerate(("dna", "dnax", "prot")):
    for pslx in (False, True):
        for variant in range(3):
            doc = psl_file(kind, queries=1 + variant, hits=3 - variant, header=variant != 1, pslx=pslx, revisit=variant == 2)
            opts = {"pslx": True} if pslx else {}
            if parse_case(doc, "blat-psl", opts):
                docs.append((doc, opts, kind))
            parse_case(doc, "blat-psl", {} if pslx else {"pslx": True})          # the other format's reader
            read_case(doc, "blat-psl", opts)
            for key in (None, "len", "same"):
                todict_case(doc, "blat-psl", opts, key)

# Files that are barely files, and lines that are not quite rows.
GOOD = "10\t1\t0\t0\t0\t0\t1\t5\t+\tq\t50\t2\t13\tt\t900\t100\t116\t2\t5,6,\t2,7,\t100,110,"
def cols(**changes):
    names = ["matches", "mismatches", "repmatches", "ncount", "qnuminsert", "qbaseinsert", "tnuminsert", "tbaseinsert", "strand", "qname", "qsize", "qstart", "qend", "tname", "tsize",
             "tstart", "tend", "blockcount", "blocksizes", "qstarts", "tstarts"]
    values = GOOD.split("\t")
    for name, value in changes.items():
        values[names.index(name)] = value
    return "\t".join(values)
for text in ([""], ["", ""], ["psLayout version 3", ""], HEADER + [""], [GOOD], [GOOD, ""], ["  " + GOOD + "  ", ""], [GOOD, "", GOOD, ""], [GOOD, "\t", ""], [GOOD + "\r", GOOD + "\r", ""],
             [GOOD.replace("\t", "\t\t"), ""], [GOOD.replace("\t", " "), ""], ["junk", "1 2 3 4 junk", ""], ["junk", GOOD, "junk", ""], [GOOD + "\tacgta,acgtac,\tacgta,acgtac,", ""],
             [GOOD + "\textra", ""], ["1\t2\t3\t4", ""], [GOOD, cols(qname="q2"), cols(qname="q"), ""], [GOOD, cols(tname="t2"), cols(tname="t"), ""],
             [cols(strand="-"), ""], [cols(strand="++"), ""], [cols(strand="+-"), ""], [cols(strand="-+"), ""], [cols(strand="--"), ""], [cols(strand="x"), ""], [cols(strand="+x"), ""],
             [cols(strand="+++"), ""], [cols(blocksizes="5,6", qstarts="2,7", tstarts="100,110"), ""], [cols(blocksizes=",", qstarts=",", tstarts=","), ""], [cols(blocksizes="5,", qstarts="2,"), ""],
             [cols(strand="++", blocksizes=",", qstarts=",", tstarts=","), ""], [cols(blocksizes="5,6,", qstarts="2,", tstarts="100,110,"), ""], [cols(tstarts="100,"), ""],
             [cols(strand="++", tstarts="100,"), ""], [cols(qstart="3"), ""], [cols(qend="14"), ""], [cols(tstart="99"), ""], [cols(tend="117"), ""], [cols(blockcount="9"), ""],
             [cols(strand="++", tend="128", tstarts="100,110,"), ""], [cols(strand="++", tend="128", tstarts="97,110,", tstart="97"), ""], [cols(qsize="x"), ""], [cols(matches="1.5"), ""],
             [cols(blocksizes="5,x,"), ""], [cols(matches="0", mismatches="0"), ""], [cols(repmatches="7", qnuminsert="2", tnuminsert="1"), ""], [cols(qend="2", qstarts="2,2,", blocksizes="0,0,", tend="100", tstarts="100,100,"), ""],
             [cols(strand="-", qstart="37", qend="48"), ""], [cols(strand="+-", tstart="784", tend="800"), ""], [cols(strand="+-", tstart="772", tend="800"), ""], [cols(qname=" q "), ""]):
    for opts in ({}, {"pslx": True}):
        parse_case(text, "blat-psl", opts)
    read_case(text, "blat-psl")

# A file with one line gone, one column changed or dropped, or cut short.
for doc, opts, kind in docs[::3]:
    parse_case(doc, "blat-psl", opts, light=True)
    for i in range(len(doc) - 1):
        parse_case(doc, "blat-psl", opts, edit=("del", i, None), light=True)
    for _ in range(80):
        i = rng.randrange(len(doc) - 1)
        values = doc[i].split("\t")
        j = rng.randrange(len(values))
        values[j] = rng.choice(("", "x", "-5", "0", "7", "+", "-", "++", "+-", "--", "1,2,", ",", "5", "q", values[j] + "1", values[j][:-1], values[j] + ",", "3,"))
        if rng.random() < 0.1:
            del values[rng.randrange(len(values))]
        parse_case(doc, "blat-psl", opts, edit=("sub", i, "\t".join(values)), light=True)
    for _ in range(15):
        i = rng.randrange(len(doc) - 1)
        parse_case(doc, "blat-psl", opts, edit=("cut", i, rng.randrange(len(doc[i]) + 1)), light=True)

# ---------------------------------------------------------------------------------------------- write
PSL_OUT = [{}, {"header": True}, {"pslx": True}, {"header": True, "pslx": True}]
OTHER_OUT = [("blast-tab", {}), ("blast-tab", {"comments": True}), ("blast-tab", {"fields": ["qseqid", "sseqid", "pident", "nident", "mismatch", "gaps", "gapopen", "qstart", "qend", "sstart", "send", "qlen", "slen"]}),
             ("blast-tab", {"fields": ["qseqid", "sseqid", "qseq", "sseq", "length"]}), ("blast-xml", {}), ("blast-xml", {"use_raw_query_ids": False, "use_raw_hit_ids": False})]
for n, (doc, opts, kind) in enumerate(docs):
    for out_opts in PSL_OUT:
        written = write_case(doc, "blat-psl", opts, "blat-psl", out_opts)
        if written is not None:
            parse_case(written.split("\n"), "blat-psl", {"pslx": True} if out_opts.get("pslx") else {}, light=True)      # and what was written, read back
    for fmt, out_opts in OTHER_OUT:
        write_case(doc, "blat-psl", opts, fmt, out_opts)
    write_case(doc, "blat-psl", opts, "blat-psl", PSL_OUT[n % 4], single=True)
    write_case(doc, "blat-psl", opts, "blat-psl", PSL_OUT[n % 4], take=0)
    convert_case(doc, "blat-psl", opts, "blat-psl", PSL_OUT[(n + 1) % 4])
    convert_case(doc, "blat-psl", opts, "blast-tab", {"comments": n % 2 == 0})
convert_case([""], "blat-psl", {}, "blat-psl", {"header": True})
convert_case([GOOD, cols(qsize="x"), ""], "blat-psl", {}, "blat-psl")

# Other tools' results as PSL: they have the blocks and not the counts.
TAB = ["q1\th1\t95.00\t20\t1\t0\t1\t20\t101\t120\t1e-05\t38.2", "q1\th2\t100.00\t12\t0\t0\t5\t16\t30\t19\t0.002\t24.3", ""]
for out_opts in PSL_OUT:
    write_case(TAB, "blast-tab", {}, "blat-psl", out_opts)
    convert_case(TAB, "blast-tab", {}, "blat-psl", out_opts)
COUNTS = ["match_num", "mismatch_num", "match_rep_num", "n_num", "query_gapopen_num", "query_gap_num", "hit_gapopen_num", "hit_gap_num"]
given = [["set", [0, h, 0], a, 3] for h in (0, 1) for a in COUNTS]
write_case(TAB, "blast-tab", {}, "blat-psl", edits=given)
write_case(TAB, "blast-tab", {}, "blat-psl", edits=given + [["set", [0], "seq_len", 400]])
write_case(TAB, "blast-tab", {}, "blat-psl", edits=given + [["set", [0], "seq_len", 400], ["set", [0, 0], "seq_len", 5000], ["set", [0, 1], "seq_len", 6000]])
whole = given + [["set", [0], "seq_len", 400], ["set", [0, 0], "seq_len", 5000], ["set", [0, 1], "seq_len", 6000], ["set", [0, 0, 0], "_has_hit_strand", True]]
for out_opts in PSL_OUT:
    write_case(TAB, "blast-tab", {}, "blat-psl", out_opts, edits=whole)
    write_case(TAB, "blast-tab", {}, "blat-psl", out_opts, edits=whole + [["set", [0, 0, 0], "_has_hit_strand", False], ["set", [0, 1, 0], "query_is_protein", True]])

# QueryResults that were read and then changed, written: what the writer does for want of each thing it writes.
HSP_SET = [(a, v) for a in COUNTS for v in (None, 0, {"f": "2.5"})] + [("query_is_protein", v) for v in (True, False, None, 1, 0)] + [("_has_hit_strand", v) for v in (True, False, None)]
HSP_DEL = COUNTS + ["query_is_protein", "_has_hit_strand", "ident_pct", "score"]
FRAG_SET = [(a, v) for a in ("query_strand", "hit_strand") for v in (None, -1, 0, 1)] + [(a, None) for a in ("query_start", "query_end", "hit_start", "hit_end", "query", "hit")]
def edits_for(doc, opts):
    qresults = list(SearchIO.parse(on_disk("\n".join(doc)), "blat-psl", **opts))
    qr = next(i for i, q in enumerate(qresults) if len(q))
    hsp = qresults[qr][0][0]
    last = len(hsp) - 1
    out = [["set", [qr], a, v] for a, v in (("seq_len", None), ("seq_len", 10**7), ("seq_len", 1), ("id", None), ("id", "renamed"), ("program", "other"))] + [["del", [qr], "seq_len"]]
    out += [["set", [qr, 0], a, v] for a, v in (("seq_len", None), ("seq_len", 10**10), ("id", "other"))] + [["del", [qr, 0], "seq_len"]]
    out += [["set", [qr, 0, 0], a, v] for a, v in HSP_SET] + [["del", [qr, 0, 0], a] for a in HSP_DEL]
    for f in {0, last}:
        frag = hsp[f]
        out += [["set", [qr, 0, 0, f], a, v] for a, v in FRAG_SET]
        out += [["set", [qr, 0, 0, f], "query_end", frag.query_end + 1], ["set", [qr, 0, 0, f], "hit_start", frag.hit_start - 1], ["set", [qr, 0, 0, f], "hit_end", frag.hit_end + 2 * (frag.query_span or 0)]]
    return out
for doc, opts, kind in docs[::2]:
    possible = edits_for(doc, opts)
    for edit in possible:
        for out_opts in (PSL_OUT[0], PSL_OUT[2]) if opts else PSL_OUT[:1]:
            write_case(doc, "blat-psl", opts, "blat-psl", out_opts, edits=[edit])
    for _ in range(40):
        chosen = rng.sample(possible, 3)
        try:
            write_case(doc, "blat-psl", opts, "blat-psl", rng.choice(PSL_OUT), edits=chosen)
        except (AttributeError, KeyError):
            pass                                     # edits that cannot follow each other: the same thing deleted twice

# SearchIO.index: where each query's results are in a file, and what is read from there when a query is asked for.
for n, (doc, opts, kind) in enumerate(docs):
    index_suite(doc, "blat-psl", opts, spoiled=n in (0, 4))
    index_case(doc, "blat-psl", {} if opts else {"pslx": True})
for text in ([""], HEADER + [""], [GOOD], [GOOD, cols(qname="q2"), cols(qname="q"), ""], [GOOD, "short\trow", ""]):
    index_case(text, "blat-psl")

finish(OUT)
