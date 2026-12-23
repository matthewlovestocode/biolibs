# @biolibs/codonalign

Alignments read three letters at a time, and what they say about selection — a port of Biopython's
`Bio.codonalign`.

A gene's nucleotides align badly and its protein aligns well, so the way to align coding DNA is to align
the protein and then put the nucleotides back underneath it. That is what `build` does, and what comes out
is a `CodonAlignment`: an alignment whose unit is the codon. With the columns in frame, the question worth
asking is which of the differences between two rows changed the protein, and which did not.

- **`CodonSeq`** — a coding sequence plus a reading-frame table, so codons that are *not* evenly spaced
  still translate; `getCodon`, `translateCodons`, `getFullRfTable`, `fullTranslate`, `ungap`
- **`CodonAlignment`** — the alignment; `getAlnLength`, `getDnDsMatrix`, `getDnDsTree`, `fromMsa`,
  `toMultipleSeqAlignment`, and addition
- **`build`** — protein alignment plus nucleotides to codon alignment, finding frameshifts if it must
- **`calDnDs`** — dN and dS by NG86, LWL85, YN00 or maximum likelihood
- **`mktest`** — the McDonald-Kreitman test across species
- **No I/O, no network**; five `@biolibs` packages and nothing from Node or the browser

The arithmetic behind the four estimators is shared with [`@biolibs/align`](../align), which ports
`Bio.Align.analysis`. Biopython keeps two copies of it, one in each module; here there is one, and the
golden cases show that the two agree — where upstream's copies differ, which is in what they check rather
than what they compute, this package keeps `Bio.codonalign`'s own answers.

## What is verified

A generator drives the real Biopython and records what it does: every `CodonSeq` method over sequences
with frameshifts, gaps and odd lengths; `cal_dn_ds` by all four methods, with other genetic codes and
every argument error; the alignment class with its matrices and trees; `build()` through each way of
pairing a protein to its nucleotides, the mismatches that warn and the frameshifts that have to be found;
and `mktest`. The tests replay all of it — the warnings, the exception types and messages, and the line
`build` prints before it tries to exit the interpreter.

| Upstream module | Items at parity | Checklist |
|---|---|---|
| `Bio.codonalign` | **1 / 1** | [Bio.codonalign.md](../../docs/parity/Bio.codonalign.md) |
| `Bio.codonalign.codonseq` | **10 / 10** | [Bio.codonalign.codonseq.md](../../docs/parity/Bio.codonalign.codonseq.md) |
| `Bio.codonalign.codonalignment` | **10 / 10** | [Bio.codonalign.codonalignment.md](../../docs/parity/Bio.codonalign.codonalignment.md) |

Against Biopython 1.88, with 619 recorded cases.

## Install

```sh
npm install @biolibs/codonalign
```

## A sequence that remembers where its codons start

The table is given in positions along the *ungapped* sequence, which is what keeps it the same wherever
the sequence sits in an alignment. Here the fourth codon starts at the eighth base, not the ninth.

```ts
import { CodonSeq } from "@biolibs/codonalign";

const codonSeq = new CodonSeq("AAATTTGGGCCAAATTT", "-", [0, 3, 6, 8, 11, 14]);

codonSeq.translateCodons();       // "KFGAKF"
codonSeq.getCodonNum();           // 6
new CodonSeq("AAATTT").rfTable;   // [0, 3] — with no table given, every third position
```

`getFullRfTable` is the same table counted along the sequence as it stands, with an entry for every
codon-sized gap. Those entries are floats where the real codons are integers, which is how a gap is told
from a codon, and they are what `fullTranslate` renders as `-`.

```ts
const shifted = new CodonSeq("AAATTTCCCGGGAA-TTTTAA", "-", [0, 3, 6, 9, 14, 17]);

shifted.getFullRfTable().map(String);   // ["0", "3", "6", "9", "12.0", "15", "18"]
shifted.fullTranslate();                // "KFPG-F*"
shifted.translateCodons();              // "KFPGF*" — the same sequence with the gaps taken out first
```

## Threading a protein alignment onto its gene

```ts
import { MultipleSeqAlignment } from "@biolibs/align";
import { Seq } from "@biolibs/seq";
import { SeqRecord } from "@biolibs/seqrecord";
import { build } from "@biolibs/codonalign";

const genes = {
  gene1: "ATGTCTCGTTTAGATAAAGGCCCTTGGCAT",
  gene2: "ATGAGCCGCCTGGATAAGGGTCCATGGCAT",
  gene3: "ATGTCTCGTTTAGATAAAGGCCCTTGGAAT",
};
const proteins = new MultipleSeqAlignment(
  Object.entries(genes).map(([id, dna]) => new SeqRecord(new Seq(dna).translate(), id)),
);

const alignment = build(proteins, Object.entries(genes).map(([id, dna]) => new SeqRecord(new Seq(dna), id)));

alignment.getAlnLength();   // 10 codons
alignment.toString();
// CodonAlignment with 3 rows and 30 columns (10 codons)
// ATGTCTCGTTTAGATAAAGGCCCTTGGCAT gene1
// ATGAGCCGCCTGGATAAGGGTCCATGGCAT gene2
// ATGTCTCGTTTAGATAAAGGCCCTTGGAAT gene3
```

A gap in the protein alignment becomes `---`, and a protein the nucleotides only match once a frameshift
is allowed for is found anyway: the gene is cut into anchors of ten amino acids, the ones that are found
fix the frame, and where two of them sit a base or two out of step a shift is written into the search at
the place that makes it fit. Codons that do not translate to the amino acid above them warn and count
against a tolerance, so a pairing that is wrong throughout fails rather than quietly aligning.

## dN and dS, four ways

```ts
import { calDnDs, CodonSeq } from "@biolibs/codonalign";

const alpha = new CodonSeq("GCTCAGGCGTTTGGCGGCAGGTCTGGTTCAGTCCCATACAGTGATATGATATACTCTTCC"
  + "ACGCTAGTACCGCACCCGTGTTCTCGCCGGTCAAGGAGCCATCCGCTGTTGCTAGTCATC");
const beta = new CodonSeq("GCTCAGGCGTTTGGCGGCACGTCTGGTTCAGTGCCATACAGTGGTATGATATACTCTTCC"
  + "ACGCTAGTACCGCACCCGCGTTCTCGCCGGTCAAGGAGCCATCCGCTGTTGGTAGTCATC");

calDnDs(alpha, beta, "NG86");    // [0.0473, 0.0313]
calDnDs(alpha, beta, "LWL85");   // [0.0508, 0.0316]
calDnDs(alpha, beta, "YN00");    // [0.0486, 0.0294]
calDnDs(alpha, beta, "ML");      // [0.0497, 0.0229]
```

dN counts the changes that altered an amino acid and dS the ones that did not, each over how many sites of
that kind there were to change. The methods differ in how a site is shared between the two classes and how
changes that happened twice in the same place are corrected for: NG86 counts pathways between codons,
LWL85 goes by how degenerate each position is, YN00 fits the transition/transversion ratio and the codon
usage first, and ML fits divergence, kappa and dN/dS together by maximum likelihood. Codons where either
sequence has a gap are left out. Either number comes back as `-1` where the correction's logarithm has no
answer, which is the signal that the two sequences are too far apart for the method.

Short or very divergent sequences defeat the last three: YN00 needs enough sites to fit its parameters,
and both it and LWL85 raise rather than guess when their logarithms run out of domain. That is upstream's
behaviour and the tests record it.

## Every pair at once, and a tree

```ts
const [dn, ds] = alignment.getDnDsMatrix("NG86");

dn.toString();
// gene1   0.000000
// gene2   0.087054    0.000000
// gene3   0.042265    0.134689    0.000000
//     gene1   gene2   gene3

const [dnTree] = alignment.getDnDsTree("NG86", "UPGMA");
dnTree.format("newick").trim();
// "(gene2:0.055435828,(gene3:0.021132351,gene1:0.021132351)Inner1:0.034303477)Inner2:0;"
```

The matrices are `DistanceMatrix` objects and the trees come from `DistanceTreeConstructor`, both from
[`@biolibs/phylo`](../phylo); `"NJ"` is the other tree method.

## The McDonald-Kreitman test

One alignment per species, each a sample of the same gene. At every codon the test asks whether what is
seen there varies within a species or only between them, counts how many of those substitutions changed
the protein, and runs a G test on the resulting table. Under neutrality the ratio of non-synonymous to
synonymous should be the same fixed as polymorphic.

```ts
import { CodonAlignment, CodonSeq, mktest } from "@biolibs/codonalign";

const row = (id: string, dna: string) => new SeqRecord(new CodonSeq(dna), id);

const species1 = new CodonAlignment([
  row("a1", "CCCATCATATGTCATAGCTGCCCCCTGACCATTTATTTGATTGTACCCTATCACCTTGAA"),
  row("a2", "CCCATCACATGTCATACCTGCCCCCTGACCATTGAGTTGATTGTACCCTATCACCTTGTA"),
]);
const species2 = new CodonAlignment([
  row("b1", "CCCATCCTACTCCATCCCTCCCCCTTGATCATTTATTTGATTGCACAGTATTGCATTGAA"),
  row("b2", "CCCATCCTACCCCATCCCTCCCCCTTGATCATTGATTTGATTGTACAGTATCACATTGAA"),
]);

mktest([species1, species2]);   // 0.19448545186704264
```

## What is not ported

Nothing of the three modules. Two of upstream's own quirks are kept rather than tidied up, because a port
that silently did better would give different answers: `mktest` looks for a bare `-` among a column's
codons where it means to skip gapped columns, so a `---` column reaches the substitution graph and raises;
and `build` with `completeProtein` leaves the first codon out of the row when it *is* a start codon. Both
are recorded in the golden cases.

`Bio.codonalign` warns on import that it is experimental, and so does this package, for the same reason
and once per process.

## See also

- [`@biolibs/align`](../align) — the alignment classes and the shared dN/dS arithmetic
- [`@biolibs/phylo`](../phylo) — the distance matrices and trees `getDnDsTree` builds on
- [docs/codonalign.md](../../docs/codonalign.md) — the longer write-up
