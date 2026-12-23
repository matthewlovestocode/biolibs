# @biolibs/recombination

Site-specific recombination, the way pydna does it: Cre on lox sites, the Gateway clonase on att sites,
any recombinase given its two sites, and Cas9 aimed by a guide RNA.

A recombinase recognises two sites and swaps the DNA between them. Each site is two arms around a short
core, and two sites recombine only where their cores agree — so the core is the overlap an assembly is
built on, and every one of these enzymes reduces to the same question: *given two molecules, where could
they join?*

- **`Recombinase`** — any recombinase, from its two sites; `overlap`, `find`, `annotate`, and the reverse
  recombinase that undoes it
- **`RecombinaseCollection`** — several of them answering as one, which is what a Gateway reaction is
- **Cre-lox** — `creLoxPOverlap`, `findLoxPSites`, `annotateLoxPSites`, loxP with lox66 and lox71
- **Gateway** — the att site tables in both readings of attP, `gatewayOverlap`, `findGatewaySites`
- **Cas9** — `cas9`, `casCutsites`, `protospacer`: a nuclease modelled as a restriction enzyme
- **No I/O, no network**; four `@biolibs` packages and nothing from Node or the browser

The reactions themselves — integrating a plasmid into a genome, excising one back out, swapping fragments
between plasmids — are in [`@biolibs/assembly2`](../assembly2), which takes its overlap finders from here.

## What is verified

A generator drives the real pydna and records what it does: the pattern each site is turned into, what
that pattern matches on linear and circular molecules, the site tables base for base, every overlap
found, every site located, every feature written, the reverse recombinase, what each refuses, and where
Cas9 cuts. The tests replay all of it, the order of the answers included.

| Upstream module | Items at parity | Checklist |
|---|---|---|
| `pydna.recombinase` | **12 / 12** | [pydna.recombinase.md](../../docs/parity-pydna/pydna.recombinase.md) |
| `pydna.cre_lox` | **10 / 10** | [pydna.cre_lox.md](../../docs/parity-pydna/pydna.cre_lox.md) |
| `pydna.gateway` | **5 / 5** | [pydna.gateway.md](../../docs/parity-pydna/pydna.gateway.md) |
| `pydna.crispr` | **8 / 8** | [pydna.crispr.md](../../docs/parity-pydna/pydna.crispr.md) |
| `pydna.sequence_regex` | **2 / 2** | [pydna.sequence_regex.md](../../docs/parity-pydna/pydna.sequence_regex.md) |

Against pydna 5.5.16, with 193 recorded cases.

## Install

```sh
npm install @biolibs/recombination
```

## Any recombinase, from its two sites

The lower-case middle of each site is the core the two share. Everything else is the arms the enzyme
grips, which are not themselves exchanged.

```ts
import { Dseqrecord } from "@biolibs/dseqrecord";
import { Recombinase } from "@biolibs/recombination";

const integrase = new Recombinase("ATGCCCTAAaaTT", "AAaaTTTTTTTCCCT", "attB", "attP");

const left = new Dseqrecord("aaaATGCCCTAAaaTTtt");
const right = new Dseqrecord("tataAAaaTTTTTTTCCCTaaa");

integrase.overlap(left, right);      // [[12, 6, 2]] — the core, on each molecule
```

Recombination leaves two new sites behind, and a recombinase built from those two undoes the reaction.
For att sites the names follow: the reverse of B×P is L×R.

```ts
const reverse = integrase.getReverseRecombinase();

reverse.site1;        // "ATGCCCTAAaaTTTTTTTCCCT"
reverse.site1Name;    // "attR"
reverse.site2Name;    // "attL"
```

`find` says where a molecule's sites are, and `annotate` writes them onto a copy of it as
`protein_bind` features.

```ts
const annotated = integrase.annotate(left);

annotated.features.map((f) => [f.type, String(f.location), f.qualifiers.get("label")]);
// [["protein_bind", "[3:16](+)", ["attB"]]]
```

## Cre and lox

loxP is 34 bases: two 13-base arms around an 8-base core. lox66 and lox71 each have one arm spoiled, and
still recombine with a wild-type partner — which is how an integration is made to stick, since the pair
left behind is one wild-type site and one doubly-mutant one.

```ts
import { LOXP_SEQUENCE, creLoxPOverlap, findLoxPSites } from "@biolibs/recombination";

const genome = new Dseqrecord(`cccccc${LOXP_SEQUENCE}aaaaa`);
const plasmid = new Dseqrecord(`${LOXP_SEQUENCE}bbbbb`, true);

creLoxPOverlap(genome, plasmid);     // [[19, 13, 8], [19, 52, 8]] — the core, found twice over
                                     // on the circle, which is searched round its origin

[...findLoxPSites(genome).keys()];   // ["loxP"]
```

A site is matched through a consensus of all three lox sites with the core left ambiguous, so two sites
pair up only where the eight bases of their cores really do read the same.

## Gateway

Five numbered att pairs per reaction, and a site only recombines with the partner carrying its own
number. The attP site comes in two readings: the conservative one spells out the whole 230-base site,
while the greedy one keeps only the part attL and attR share and so matches more loosely.

```ts
import { findGatewaySites, gatewayOverlap } from "@biolibs/recombination";

const entry = new Dseqrecord(`aaa${attB1}ccc`);
const donor = new Dseqrecord(`aaa${attP1}ccc`);

gatewayOverlap(entry, donor, "BP", false);           // [[11, 85, 7]] — the seven-base core
[...findGatewaySites(entry, false).keys()];          // ["attB1"]
```

## Cas9

The nuclease is modelled as a restriction enzyme — the same `search`, `fst5`, `fst3` and `size` — so
anything that can cut with an enzyme can cut with a guide.

```ts
import { cas9, casCutsites, protospacer } from "@biolibs/recombination";

const genome = new Dseqrecord("aaccggttcaatgcaaacagtaatgatggatgacattcaaagcac");
const enzyme = new cas9("ttcaatgcaaacagtaatga");

enzyme.search(genome.dseq);                        // [24] — 1-based, as Bio.Restriction reports cuts
casCutsites(genome.dseq, enzyme).map((c) => c.watson);   // [23]

protospacer(new Dseqrecord("acgt".repeat(5) + cas9.scaffold));   // ["ACGTACGTACGTACGTACGT"]
```

A guide is found on either strand, and a circular molecule is searched round its origin.

## What is not ported

Nothing of these five modules, beyond what pydna itself leaves to other libraries. The site tables are
pydna's own, compared entry by entry against it rather than transcribed and hoped for.

## See also

- [`@biolibs/assembly2`](../assembly2) — the reactions these sites drive
- [`@biolibs/dseqrecord`](../dseqrecord) — the molecules they act on
- [docs/recombination.md](../../docs/recombination.md) — the longer write-up
