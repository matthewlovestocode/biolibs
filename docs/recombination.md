# @biolibs/recombination

A TypeScript port of pydna's site-specific recombination: `pydna.recombinase`, `pydna.cre_lox`,
`pydna.gateway`, `pydna.crispr` and `pydna.sequence_regex`. **37 of 37 applicable items** are at parity,
verified against pydna 5.5.16 with **193 recorded cases** — 100 of `Recombinase`, 43 of Cas9, 21 of the
patterns a site becomes, 10 of Gateway, 8 each of Cre-lox and of a collection, and 3 of the site tables
themselves. See [the checklist](parity-pydna/README.md), and
[the package README](../packages/recombination/README.md) for the API with worked examples.

```ts
import { Dseqrecord } from "@biolibs/dseqrecord";
import { LOXP_SEQUENCE, Recombinase, cas9, casCutsites, creLoxPOverlap } from "@biolibs/recombination";

creLoxPOverlap(genome, plasmid);                 // Python: cre_loxP_overlap(genome, plasmid)
new Recombinase("ATGCCCTAAaaTT", "AAaaTTTTTTTCCCT").overlap(x, y);
casCutsites(genome.dseq, new cas9("ttcaatgcaaacagtaatga"));
```

## What a recombinase is

Two recognition sites that share a core. The site is written as a string whose **lower-case** middle is
that core and whose upper-case ends are the arms the enzyme grips:

```text
ATGCCCTAA aa TT          AA aa TTTTTTTCCCT
└── arm ──┘ │  └ arm ┘   └┘  │  └── arm ──┘
          core                core
```

Two sites recombine only where their cores agree, and the core is all that both molecules end up
sharing. So what the assembly engine needs from any of these enzymes is one function of the shape every
overlap finder has — `(x, y) => [[onX, onY, length]]` — and it needs to know nothing else about
recombination. That is why Cre, the Gateway clonase and a phage integrase are one class here, differing
only in the sites handed to it.

A reaction leaves two new sites behind: the first site's left arm with the second's right arm, and the
other way about. `getReverseRecombinase` builds the recombinase made of those two, which undoes the
reaction — and for att sites it names them as Gateway does, so the reverse of B×P is L×R.

## Finding a site

A site is written with IUPAC ambiguity codes, because the real sites of a kit vary and because a core
left ambiguous is how one consensus covers several sites. `computeRegexSite` turns a site into a regular
expression: every code becomes the character class of the bases it stands for, and the whole is matched
without regard to case. `dseqrecordFinditer` runs it over a molecule, searching a circular one over its
sequence written twice so that a site spanning the origin is found; a match that begins past the end of
the molecule is that site found a second time and is dropped.

**The pattern itself is compared, not only what it matches.** pydna returns the pattern as a Python
regular expression, inline `(?i)` flag and all, and this port returns the same string, taking the flag
off again when it asks JavaScript for the same thing.

## Cre and lox

loxP is 34 bases: two 13-base arms around an 8-base core. lox66 and lox71 each have one arm spoiled and
still recombine with a wild-type partner, which is how an integration is made irreversible — the pair
left behind is one wild-type site and one doubly-mutant one, which Cre can hardly act on again.

The search is for a consensus of all three with the core left ambiguous, worked out position by position
from the bases the three allow. Two matches then count as a pair only where the eight bases of their
cores really do read the same, which the consensus alone cannot say.

`findLoxPSites` reports which of the four named sites — loxP, lox66, lox71 and the doubly-mutant
loxP\_mutant — a molecule carries, and `annotateLoxPSites` writes them on as `protein_bind` features.

## Gateway

Five numbered att pairs per reaction, with attB×attP (B×P) and attL×attR (L×R) the two reactions, so a
fragment flanked by att1 and att2 swaps exactly the stretch between them. The whole module is four
numbered pairs of recombinases per reaction and a collection that answers for all of them at once.

The attP site comes in two readings, and which one is used changes the answer:

| Reading | attP | What it costs |
|---|---|---|
| conservative (the default) | the whole 230-base site | a real attP site that differs from the consensus is missed |
| greedy | only what attL and attR share | a fragment that is not an attP site at all can match |

## Cas9

pydna models the nuclease as a restriction enzyme — the same `search` method, the same `fst5`, `fst3`
and `size` — so that everything which can already cut with an enzyme can cut with a guide. This port
keeps that: `casCutsites` is `Dseq.getCutsites` for a nuclease, with the same validity check (the cut
and the whole recognised stretch have to be double stranded) and the same ordering.

A guide is matched on both strands, by searching the molecule's reverse complement and reading the
position back onto the upper strand. `protospacer` reads the guides out of a construct that expresses
them, anchoring on the scaffold that follows each one.

## From Python

- **Nothing is left out** of these five modules.
- **`find` returns a `Map`**, where pydna returns a dictionary, so the order the site names were added in
  is kept — it is the order the recorded cases compare.
- **`annotate` copies the molecule**, as pydna's `copy.deepcopy` does, and the copy carries the
  provenance too: a product annotated with its new sites is still that product, and the reaction that
  made it recasts the provenance afterwards. `annotateLoxPSites` changes the molecule it is given, which
  is also what upstream does — the difference between the two is pydna's and is kept.
- **`cas9` keeps its lower-case name**, because the name is in the `repr` the cases compare.
- **Errors.** `ValueError` is core's; `TypeError` is JavaScript's own, including the bare one pydna
  raises when `search` is handed something that is not a sequence.
- **Where a cut's position and overhang are the same twice over**, Python would compare two nucleases to
  break the tie and raise `TypeError`; this port raises the same error. No input has been found that
  reaches it.

## Source layout

```
packages/recombination/src/
  regex.ts         a site as a pattern, and what it matches
  recombinase.ts   Recombinase, RecombinaseCollection
  crelox.ts        Cre and lox: the consensus, the overlaps, the sites
  gateway.ts       the att site tables, in both readings of attP
  crispr.ts        cas9, its cut sites, and reading guides out of a construct
```

## See also

- [assembly2.md](assembly2.md) — the reactions these sites drive
- [dseqrecord.md](dseqrecord.md) — the molecules they act on
