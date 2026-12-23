# SCOP: a hand-built classification, and two things a port has to stand in for

[`@biolibs/scop`](../packages/scop) ports Biopython's `Bio.SCOP`: the Structural Classification of
Proteins, the tree a group of curators built over every protein structure that had been solved, together
with ASTRAL, the sequence collection derived from it.

## What SCOP classifies

A PDB entry is an experiment, not a unit of biology. One entry can hold several chains, and one chain can
fold into two domains that evolved apart. SCOP's unit is therefore the **domain**: a named piece of an
entry, written `d1dlwa_` — entry `1dlw`, chain `A`, one domain — and defined by the residues it covers.

Each domain sits under six levels, from the general to the particular:

| Code | Level | Example |
|---|---|---|
| `cl` | class | All alpha proteins |
| `cf` | fold | Globin-like |
| `sf` | superfamily | Globin-like |
| `fa` | family | Truncated hemoglobin |
| `dm` | protein | Protozoan/bacterial hemoglobin |
| `sp` | species | Paramecium caudatum |
| `px` | domain | `d1dlwa_` |

The boundary that matters is between fold and superfamily. Two proteins share a **fold** when their
secondary structures are arranged the same way; that can happen because physics allows only so many ways
to pack helices. They share a **superfamily** when the curators judged that they also share an ancestor,
on evidence the sequences alone are too far gone to carry. That judgement is why SCOP cannot be computed,
and why a port's job is to read it faithfully rather than to improve on it.

A domain's place in the tree is also written as a **sccs**, `a.1.1.1`: class as a letter, then fold,
superfamily and family as numbers. `cmpSccs` orders two of them the way SCOP sorts a release — the letter
first, then each number compared as a number, so `a.1.1.10` comes after `a.1.1.9` rather than before it.

## The four files

A release is published as four tab-separated files, and the port reads each as text.

| File | What a line holds | Port |
|---|---|---|
| DES | one node: its sunid, level code, sccs, name and description | `Des` |
| HIE | the tree: a sunid, its parent, and its children | `Hie` |
| CLA | one domain: its `sid`, PDB entry, residues, sccs and whole ancestry | `Cla` |
| DOM | the older form of CLA, kept for releases that predate it | `Dom` |

`Scop` builds the tree from the first three. The DES file gives the nodes, the HIE file joins them up, and
the CLA file turns the leaves into `Domain`s with their residues. Any disagreement between the three is an
error, and the port raises the same one Biopython does — down to the sunid Biopython prints before it
throws, which is kept here rather than tidied away.

Written back out, the files are not the files that went in: `writeDes` emits the nodes in sunid order,
leaves first, and `writeCla` writes each domain's ancestry from the leaf upwards. Both are Biopython's
orders, and the golden cases hold the whole files, so neither can drift.

## Residues

A domain is defined by chain fragments, and the notation carries a surprising amount:

| Written | Means |
|---|---|
| `1dlw A:` | all of chain A |
| `1dan T:,U:91-106` | all of chain T, and residues 91 to 106 of chain U |
| `1bba -` | the one chain, no identifier, all of it |
| `A:1-100` | residues of one chain, with the entry left for the caller to fill in |

`Residues` parses all of it with two regular expressions, which are Biopython's own. They are written here
with `.` rather than "any character", because Python's `.` stops at a newline and a port that reached for
`[\s\S]` would quietly accept a definition that upstream rejects.

## RAF: lining a sequence up against its atoms

A structure's SEQRES records say what was in the crystal; its ATOM records say what was actually seen. The
two disagree — a disordered loop has no atoms, a residue can be modified, numbering can restart. Cutting a
domain out of a structure by residue number alone therefore cuts in the wrong place.

ASTRAL's **sequence maps** fix the correspondence once, per chain: six characters per residue, giving the
residue's identifier, the letter the atoms show and the letter SEQRES has. `Raf.SeqMap` reads one line of
that, `index` finds a residue, slicing it gives the stretch between two residues, and `getAtoms` writes out
the ATOM records of exactly those residues, in map order.

Two of its behaviours are upstream quirks, kept on purpose and proved by their own cases:

- A slice **shares** the residue list it was cut from, and `a + b` appends to `a` before returning it, so
  the sum and the left operand are the same list afterwards. Written the natural way — a fresh array —
  the port would be correct and wrong.
- `Res`'s letters are normalized case by case, since RAF writes a modified residue in lower case and a
  gap as a full stop.

## The two stand-ins

`Bio.SCOP` reaches outside itself in two places, and neither can come along: a MySQL client, and the file
system. Both are kept as interfaces, which is what lets them stay under measurement.

**The database.** `Scop` and `Astral` take a `DbHandle`, two methods wide — `cursor()`, and `execute`,
`fetchone`, `fetchall` on what it returns. Every statement is Biopython's, in Biopython's order, and the
generator drives the real library through a stub that logs each one with its parameters. The tests replay
that log: a statement whose text, parameters or position differs fails, and a run that sends fewer than
were recorded fails too. So the SQL is verified without a server anywhere.

**The directory.** A release lives in a folder whose file names Biopython builds from the version —
`dir.cla.scop.txt_1.75`, `astral-scopdom-seqres-sel-gs-bib-40-1.75.id`, one per clustering level. A
`DirectoryFiles` is an object from path to text. The names are still built, still joined with the
platform's separator, and a name that is not there still raises `FileNotFoundError` with Python's own
`[Errno 2]` wording.

A third stand-in is smaller but worth naming. `Cla.Index` and `Raf.SeqMapIndex` keep **byte offsets** into
a file rather than its records, so that a domain can be read without holding the release in memory. The
port keeps the text and the same offsets, counted in UTF-8 bytes, because that is what Python's `tell()`
counts. It also keeps the bug: Biopython reads the next offset at the end of its loop, which a comment line
skips, so the first record after a release's header is recorded at the header's offset and reading it back
raises on the comment. The golden cases hold that error, so the port raises it too.

## ASTRAL

ASTRAL takes the hierarchy and adds what a sequence-level user needs: the domains' sequences as FASTA, and
the subsets left when the collection is clustered so that no two members are too alike — by percentage
identity (10 through 100) or by BLAST E-value (1e-50 through 10). `Astral` reads the FASTA into a
dictionary, turns a clustering file into `Domain`s by looking each `sid` up in the tree, and answers
`isDomainInId` / `isDomainInEv` from a set it builds once.

Its constructor is where a port can go wrong quietly: Biopython only sets `path` when a directory was
given, so asking for a clustering without one fails on the missing attribute rather than on the check two
lines later. The port raises the same `AttributeError`, with the same message, because a case records it.

## Files

| File | What is in it |
|---|---|
| `scop.ts` | `Scop`: the tree, the lookups, the three writers |
| `build-tree.ts` | joining DES, HIE and CLA into one tree, and the errors when they disagree |
| `scop-sql.ts` | the same hierarchy read from and written to a database |
| `node.ts`, `domain.ts` | `Node` and `Domain`: the levels, their strings and their records |
| `astral.ts`, `astral-clusters.ts`, `astral-sql.ts` | ASTRAL's sequences and clusterings |
| `cla.ts`, `des.ts`, `dom.ts`, `hie.ts` | the four files, each with a `parse` and a `Record` |
| `raf/seq-map.ts`, `raf/get-atoms.ts`, `raf/seq-map-index.ts` | the sequence maps |
| `residues.ts` | a domain's chain fragments |
| `sccs.ts` | `cmpSccs` and `parseDomain` |
| `tables.ts` | the node codes and the clustering levels |
| `db.ts`, `files.ts`, `handles.ts`, `lines.ts` | the stand-ins above |

## Tests

| Test | What it covers |
|---|---|
| `test/scop.test.ts` | the 390 golden cases: records, trees, maps, clusterings, SQL and errors |
| `test/readme.test.ts` | every code block in the package README |

The generator is `reference/golden/gen_scop_cases.py`; the checklists are
[`docs/parity/Bio.SCOP.md`](parity/Bio.SCOP.md) and its six siblings.
