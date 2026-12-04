"""Golden cases for Bio.Medline -> packages/medline/test/golden/medline.json

Medline is the tagged text PubMed exports: a mnemonic of up to four letters, a dash, a value, and
continuation lines indented by six spaces. Biopython is given hand-written records here, whole and edited a
line or a character at a time, as a file and as a list of lines, and asked for every record with `parse` and
for the first with `read`.

The records are written for this file; nothing is fetched from PubMed.
"""
import os, random

from Bio import Medline
from textcases import Handles, apply, call, collect, mutants, write

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "packages", "medline", "test", "golden", "medline.json")
rnd = random.Random(1879)
handles = Handles()

ONE = """PMID- 12230038
OWN - NLM
STAT- MEDLINE
DA  - 20020916
DCOM- 20030606
LR  - 20041117
IS  - 1467-5463 (Print)
VI  - 3
IP  - 3
DP  - 2002 Sep
TI  - The Bio* toolkits--a brief overview.
PG  - 296-302
AB  - Bioinformatics research is often difficult to do with commercial software.
      The Open Source BioPerl, BioPython and Biojava projects provide toolkits
      with multiple functionality.
AD  - European Bioinformatics Institute, Wellcome Trust Genome Campus, Hinxton,
      Cambridge CB10 1SD, UK. harry@example.org
FAU - Mangalam, Harry
AU  - Mangalam H
LA  - eng
PT  - Journal Article
PL  - England
TA  - Brief Bioinform
JT  - Briefings in bioinformatics
JID - 100912837
SB  - IM
MH  - *Computational Biology
MH  - Computer Systems
MH  - Humans
MH  - Internet
MH  - *Programming Languages
MH  - *Software
MH  - User-Computer Interface
EDAT- 2002/09/17 10:00
MHDA- 2003/06/07 05:00
PST - ppublish
SO  - Brief Bioinform. 2002 Sep;3(3):296-302.
"""

TWO = """
PMID- 16403221
OWN - NLM
STAT- MEDLINE
TI  - A high level interface to SCOP and ASTRAL implemented in python.
PG  - 10
AB  - BACKGROUND: Benchmarking algorithms in structural bioinformatics often
      involves the construction of datasets of proteins.
@SIX@
      RESULTS: We have implemented a high-level interface.
AD  - Department of Biochemistry, University of Washington, Seattle, WA 98195,
      USA.
AD  - Second Affiliation,
      Elsewhere.
FAU - Casbon, James A
AU  - Casbon JA
FAU - Crooks, Gavin E
AU  - Crooks GE
MH  - Databases, Protein/*classification/statistics & numerical
      data
MH  - Software
GR  - R01 GM 000000/GM/NIGMS
      continued grant
SO  - BMC Bioinformatics. 2006 Jan 10;7:10.

PMID- 16377612
OWN - NLM
TI  - GenomeDiagram: a python package for the visualization of large-scale
      genomic data.
AU  - Pritchard L
AU  - White JA
CI  - Copyright 2006
      The Authors
SO  - Bioinformatics. 2006 Mar 1;22(5):616-7. Epub 2005 Dec 23.


PMID- 14871861
TI  - Open source clustering software.
AU  - de Hoon MJ
"""

TWO = TWO.replace("@SIX@", " " * 6)      # a continuation line that is only its indent
FILES = {"one": ONE, "two": TWO, "crlf": TWO.replace("\n", "\r\n"), "cr": ONE.replace("\n", "\r")}

JUNK = [
    "", "      ", "      continued", "       seven spaces", "     five spaces", "MH  - Extra Term", "AD  - Extra Place",
    "AB  - Second abstract", "TI  -", "TI", "T", "LONGKEY- value", "AB", "      \t", " \t ", "\t", "PMID- 1", "XX  - unknown",
    "MH  -", "      ", "AU  - Name  ", "       ", " ", "PMID-", "ID  - 7", "      x\x85", "\x0c", "  ", "AD",
    "MH", "      MH  - not a key", "STAT- a\tb  ", "\x1c", "EA  - e", "       ",
]
CHARS = [" ", "-", "\t", "x", " ", "", "M", "\r", "  "]


def enc(record):
    """A record as its keys and values, in the order the keys were first met."""
    return [[k, v] for k, v in record.items()]


cases = []


def add(src, text, as_lines=None):
    """One case: `parse` over the whole input, and `read` of it."""
    def source():
        if as_lines is not None:
            return as_lines
        return handles.open(text)

    def parsed():
        h = source()
        try:
            yield from Medline.parse(h)
        finally:
            if as_lines is None:
                h.close()

    def first():
        h = source()
        try:
            return Medline.read(h)
        finally:
            if as_lines is None:
                h.close()

    case = {"src": src, "parse": collect(parsed, enc), "read": call(first, enc)}
    if as_lines is not None:
        case["lines"] = as_lines
    cases.append(case)


for name, text in FILES.items():
    add([name], text)
for name in ("one", "two"):
    for src, text in mutants(rnd, name, FILES[name], JUNK, CHARS, 320):
        add(src, text)
for src, text in mutants(rnd, "crlf", FILES["crlf"], JUNK, CHARS, 60):
    add(src, text)

# A list of lines in place of a file: the lines need not end in a newline, and a blank one is then "".
for name in ("one", "two"):
    whole = FILES[name].split("\n")
    add([name, "lines"], None, as_lines=whole)
    add([name, "keepends"], None, as_lines=FILES[name].splitlines(keepends=True))
    for src, text in mutants(rnd, name, FILES[name], JUNK, CHARS, 60):
        add(src + ["lines"], None, as_lines=text.split("\n"))
for lines in ([], [""], ["\n"], ["\r\n"], ["      "], ["      \n"], ["TI  - a", "", "TI  - b"], ["TI  - a\n", "\n", "\n", "TI  - b\n"],
              ["MH  - a\n", "      b\n"], ["AD  - a\n", "      \n", "      b\n"], ["AB  - a\n", "      \n", "      b\n"],
              ["AU  - a\n", "      \n"], ["\r"], [" \n"], ["PMID- 1\r\n", "\r\n", "PMID- 2\r\n"], ["PMID- 1\r", "\r", "PMID- 2\r"]):
    add(["literal"], None, as_lines=lines)

write(OUT, {"files": FILES, "cases": cases, "used": ["parse", "read"]})
n_exc = sum(1 for c in cases if "exc" in c["parse"])
print(f"medline: {len(cases)} cases, {n_exc} where parse raises")
