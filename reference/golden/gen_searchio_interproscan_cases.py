"""Golden cases for Bio.SearchIO's InterProScan format -> packages/searchio/test/golden/interproscan.json

"interproscan-xml": InterProScan 5's XML. The files are made here: a protein-matches document with, for each
protein, its sequence, its name, and matches of the kinds the member databases give — each with its signature,
the InterPro entry and that entry's GO terms and pathways where there is one, and its locations on the protein.
A protein may match one signature more than once; Biopython joins those.

How a case is run and what is recorded of it is in searchio_cases.py, which every format's generator uses.
"""
import os, random
import searchio_cases
from searchio_cases import convert_case, finish, index_case, parse_case, read_case, spoil, todict_case, write_case

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "packages", "searchio", "test", "golden", "interproscan.json")
rng = random.Random(20261204)
searchio_cases.PATIENCE[0] = 2

AA = "ACDEFGHIKLMNPQRSTVWY"
NS = "http://www.ebi.ac.uk/interpro/resources/schemas/interproscan5"
KINDS = [("hmmer3", "PFAM", "31.0", "PF"), ("coils", "COILS", "2.2.1", "Coil"), ("profilescan", "PROSITE_PROFILES", "2017_09", "PS"), ("superfamilyhmmer3", "SUPERFAMILY", "1.75", "SSF"), ("panther", "PANTHER", "12.0", "PTHR"),
         ("fingerprints", "PRINTS", "42.0", "PR"), ("phobius", "PHOBIUS", "1.01", "SIGNAL_PEPTIDE")]

def document(proteins=2, matches=3, namespace=NS, version="5.26-65.0", repeat=False, entries=True, sequence=True):
    """An InterProScan XML file, as a list of lines."""
    xmlns = f' xmlns="{namespace}"' if namespace else ""
    lines = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', f'<protein-matches{xmlns} interproscan-version="{version}">' if version is not None else f"<protein-matches{xmlns}>"]
    for p in range(1, proteins + 1):
        length = rng.randrange(60, 400)
        seq = "".join(rng.choice(AA) for _ in range(length))
        lines += ["  <protein>", f'    <sequence md5="{rng.getrandbits(128):032x}">{seq}</sequence>' if sequence else '    <sequence md5="0"/>',
                  f'    <xref id="AT5G23090.{p}" name="pacid=1966559{p} transcript=AT5G23090.{p} locus=AT5G23090 &amp; more"/>']
        if matches == 0 and p == 1:
            lines.append("    <matches/>")
        else:
            lines.append("    <matches>")
            for m in range(matches):
                kind, library, release, prefix = KINDS[(m + p) % len(KINDS)]
                ac = f"{prefix}{800 + (0 if repeat else m):05d}" if prefix not in ("Coil", "SIGNAL_PEPTIDE") else prefix
                scored = kind in ("hmmer3", "superfamilyhmmer3", "panther")
                attrs = f' evalue="{rng.choice(("1.4E-21", "0.0012", "3.5", "0.0"))}" score="{rng.uniform(5, 300):.1f}"' if scored else ""
                lines.append(f"      <{kind}-match{attrs}>")
                desc = f' desc="Histone-like transcription factor (CBF/NF-Y) &lt;{m}&gt;"' if m % 3 else ""
                lines.append(f'        <signature ac="{ac}"{desc} name="CBFD_NFYB_HMF{m}">' if m % 4 != 3 else f'        <signature ac="{ac}"{desc}>')
                if entries and m % 2 == 0:
                    lines.append(f'          <entry ac="IPR{3958 + m:06d}" desc="Transcription factor CBF/NF-Y/archaeal histone domain" name="CBFA_NFYB_domain" type="DOMAIN">')
                    for g in range(m % 3):
                        lines.append(f'            <go-xref category="MOLECULAR_FUNCTION" db="GO" id="GO:00469{82 + g}" name="protein heterodimerization activity"/>')
                    if m % 4 == 0:
                        lines += ['            <pathway-xref db="Reactome" id="R-ATH-73772" name="RNA Polymerase I Promoter Escape"/>', '            <pathway-xref db="KEGG" id="KEGG:00230+2.7.7.6" name="Purine metabolism"/>']
                    lines.append("          </entry>")
                lines += [f'          <models><model ac="{ac}" name="x"/></models>', f'          <signature-library-release library="{library}" version="{release}"/>', "        </signature>", "        <locations>"]
                for _ in range(rng.randrange(1, 3)):
                    start = rng.randrange(1, length - 20)
                    end = rng.randrange(start + 5, length + 1)
                    hmm = f' hmm-start="{rng.randrange(1, 30)}" hmm-end="{rng.randrange(40, 200)}" hmm-length="210"' if scored else ""
                    score = f' score="{rng.uniform(5, 300):.1f}" evalue="{rng.choice(("1.4E-21", "0.05", "7.7E-5"))}"' if scored else (' score="12.5"' if kind == "profilescan" else "")
                    lines.append(f'          <{kind}-location{score}{hmm} start="{start}" end="{end}"/>')
                lines += ["        </locations>", f"      </{kind}-match>"]
            lines.append("    </matches>")
        lines.append("  </protein>")
    lines += ["</protein-matches>", ""]
    return lines

docs = []
for v in range(8):
    doc = document(proteins=1 + v % 3, matches=(3, 7, 0, 2, 5, 1, 4, 6)[v], namespace=(NS, NS, "", "urn:other")[v % 4], version=("5.26-65.0", "5.60-92.0")[v % 2], repeat=v in (4, 7), entries=v != 3, sequence=v != 5)
    if parse_case(doc, "interproscan-xml"):
        docs.append(doc)
    read_case(doc, "interproscan-xml")
    for key in (None, "len", "desc"):
        todict_case(doc, "interproscan-xml", {}, key)

P = ['<protein-matches interproscan-version="5">', "<protein>", "<sequence>ACDEFGHIKL</sequence>", '<xref id="p1" name="a protein"/>', "<matches>", '<hmmer3-match evalue="1e-5" score="20.5">', '<signature ac="PF1" desc="d" name="n">',
     '<entry ac="IPR1"><go-xref db="GO" id="GO:1"/><pathway-xref db="KEGG" id="2"/></entry>', '<signature-library-release library="PFAM" version="31"/>', "</signature>", "<locations>",
     '<hmmer3-location start="2" end="8" hmm-start="1" hmm-end="7" score="20.5" evalue="1e-5"/>', "</locations>", "</hmmer3-match>", "</matches>", "</protein>", "</protein-matches>", ""]
def changed(lines, **edits):
    out = list(lines)
    for at, new in sorted(((int(k[1:]), v) for k, v in edits.items()), reverse=True):
        if new is None: del out[at]
        else: out[at] = new
    return out
for text in ([""], ["not xml"], ["<protein-matches/>"], ['<protein-matches interproscan-version="5"/>'], P, changed(P, a0="<protein-matches>"), changed(P, a0='<other interproscan-version="5">', a16="</other>"),
             changed(P, a0='<protein-matches-protein-matches interproscan-version="5">', a16="</protein-matches-protein-matches>"), changed(P, a2=None), changed(P, a2="<sequence/>"), changed(P, a3=None), changed(P, a3='<xref id="p1"/>'),
             changed(P, a3='<xref name="n"/>'), changed(P, a4=None, a14=None), changed(P, a6="<signature>"), changed(P, a6='<signature ac="PF1">'), changed(P, a6='<other ac="PF1">', a9="</other>"), changed(P, a7=None),
             changed(P, a7="<entry/>"), changed(P, a7='<entry ac="IPR1"><go-xref db="GO"/></entry>'), changed(P, a7='<entry ac="IPR1"><pathway-xref id="2"/></entry>'), changed(P, a7='<entry ac="IPR1"><other-xref id="2"/><go-xref id="x:y"/></entry>'),
             changed(P, a8=None), changed(P, a8="<signature-library-release/>"), changed(P, a10=None, a12=None), changed(P, a11='<hmmer3-location start="2"/>'), changed(P, a11='<hmmer3-location end="8"/>'), changed(P, a11="<hmmer3-location/>"),
             changed(P, a11='<hmmer3-location start="8" end="2"/>'), changed(P, a11='<hmmer3-location start="x" end="8"/>'), changed(P, a11='<hmmer3-location start="2" end="8" score="x"/>'),
             changed(P, a11='<hmmer3-location start="2" end="8"/><hmmer3-location hmm-start="3" hmm-end="1"/><hmmer3-location start="1" end="1"/>'), changed(P, a5="<x>", a13="</x>"), changed(P, a5="<a-match-b-match>", a13="</a-match-b-match>"),
             P[:14] + P[5:], P[:14] + changed(P[5:], a1='<signature ac="PF2">'), P[:16] + P[1:], changed(P, a15="</protein>garbage"), P[:10], changed(P, a16="</wrong>"), ['<?xml version="1.0"?>'] + P):
    parse_case(text, "interproscan-xml")
    read_case(text, "interproscan-xml")

WORDS = ("x", "<x>", "</x>", "<x/>", 'id="y"', 'ac="z"', 'start="0"', 'end="1"', 'start="x"', 'score="x"', "&amp;", "&", "<protein>", "</protein>", "<matches>", "/>", ">", 'name="n"')
spoil(rng, document(proteins=2, matches=4), ("interproscan-xml",), WORDS, subs=200, cuts=30)
spoil(rng, document(proteins=1, matches=3, namespace="", repeat=True), ("interproscan-xml",), WORDS, subs=100, cuts=15)

OUTS = [("blast-tab", {}), ("blast-tab", {"comments": True, "fields": ["qseqid", "sseqid", "evalue", "bitscore", "qstart", "qend", "sstart", "send", "sacc"]}), ("blast-xml", {}), ("blat-psl", {}), ("hmmer3-tab", {}),
        ("hmmscan3-domtab", {})]
for doc in docs:
    for out, opts in OUTS:
        write_case(doc, "interproscan-xml", {}, out, opts)
    convert_case(doc, "interproscan-xml", {}, "blast-tab", OUTS[1][1])

# Neither has an indexer, and SearchIO.index says so.
index_case(docs[0], "interproscan-xml")

finish(OUT)
