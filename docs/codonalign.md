# @biolibs/codonalign

A TypeScript port of Biopython's `Bio.codonalign`: codon alignments and what they say about selection.
**21 of 21 applicable items** across three modules are at parity, verified against Biopython 1.88 with
**619 recorded cases** — 395 of `CodonSeq` itself, 86 of `cal_dn_ds`, 59 of `build`, 23 of the alignment
class, 17 of the gap-aware codon split, 16 of `mktest`, 15 of the matrices and trees, and 8 of the
amino-acid patterns. See [the checklist](parity/README.md), and
[the package README](../packages/codonalign/README.md) for the API with worked examples.

```ts
import { build, calDnDs, CodonAlignment, CodonSeq, mktest } from "@biolibs/codonalign";

build(proteinAlignment, nucleotideRecords);      // Python: build(pro_align, nucl_seqs)
calDnDs(alpha, beta, "YN00");                    // cal_dn_ds(a, b, method="YN00")
alignment.getDnDsMatrix("NG86");                 // alignment.get_dn_ds_matrix(method="NG86")
mktest([species1, species2]);                    // mktest([aln1, aln2])
```

## Why codons

Proteins align well and their genes do not. Three bases of a codon are not independent — the third one
rarely changes what the protein is — so a nucleotide aligner has no reason to keep a gap on a codon
boundary and every reason to put it wherever the score is best, which can shift everything downstream out
of frame. The usual answer is to align the protein, then put the nucleotides back underneath it three at a
time. That is what `build` does, and what comes out is a `CodonAlignment`, whose columns are codons.

With the columns in frame, each difference between two rows can be classified: did it change the amino
acid or not? Count the two kinds, divide each by how many sites of that kind there were to change, and the
ratio says what selection has been doing. That is dN/dS, and it is why this module exists.

## A reading-frame table

The class the whole module rests on is `CodonSeq`, a `Seq` that also knows where its codons start:

```text
sequence   A A A T T T G G G C C A A A T T T
position   0     3     6     8       11    14
           └─────┴─────┴─────┴───────┴──────┘   rf_table = [0, 3, 6, 8, 11, 14]
translate  K     F     G     A       K     F
```

Without a table the sequence must be a whole number of codons long and the table is every third position.
With one, the codons need not be evenly spaced, which is how a sequence with a frameshift in it still
translates — the point of the class.

Two details are worth knowing. First, the table counts along the sequence with its gaps **removed**, so
that it does not change when the sequence is moved around inside an alignment; `getFullRfTable` is the
gap-aware version, counted along the sequence as it stands. Second, that fuller table holds two kinds of
entry: an integer is a real codon and a float of the same value is a codon-sized gap, which
`fullTranslate` renders as `-`. JavaScript has one number type, so the float is carried as the `PyFloat`
marker `@biolibs/core` keeps for exactly this, and `rfNumber`, `rfInt` and `isRfFloat` read one.

```ts
const shifted = new CodonSeq("AAATTTCCCGGGAA-TTTTAA", "-", [0, 3, 6, 9, 14, 17]);

shifted.getFullRfTable().map(String);   // ["0", "3", "6", "9", "12.0", "15", "18"]
shifted.fullTranslate();                // "KFPG-F*"
```

`CodonSeq.translate` is one of the few places in this repo where a subclass replaces a method with
something of a different shape: `Seq.translate` answers with a sequence and `CodonSeq.translate` with
text, read along a table rather than three letters at a time. TypeScript will not let an override change a
return type like that, so the method is declared as returning `never` and `translateCodons` carries the
types that say what it does. Both run the same code.

## Finding the frame

`build` pairs each protein record with a nucleotide record — by position for a list, by id for a map, or
by a `corrDict` — and then has to find, in the nucleotides, the stretch that codes for that protein. It
writes the protein out as one pattern per amino acid (alanine becomes `GC[ACGTU]`, and so on for the whole
genetic code) and searches for it. Three things can happen:

1. **A direct match.** The span is the answer and the codons are cut straight out of it.
2. **No match, but the anchors are there.** The protein is cut into runs of ten amino acids and each is
   searched for on its own. The ones that are found keep their patterns; the ones that are not are relaxed
   to match anything, and the patchwork is tried again. This is what lets a handful of sequencing
   mismatches through.
3. **No match even then.** The distances between the anchors that were found are measured, and where one
   is not a multiple of three a frameshift is written into the pattern at the position that makes it
   match — as a capturing group holding the inserted bases for an insertion, and as two amino acids merged
   into one overlapping pattern for a deletion, since the bases that coded for them overlap. Ten shifts
   can be named in one sequence, `a` to `j` forward and `A` to `J` back.

A codon that does not translate to the amino acid above it warns and counts against a tolerance
(`maxScore`, ten by default); running the tolerance out raises, so a pairing that is wrong throughout
fails rather than quietly producing an alignment. Where the third case applies, each row ends up with its
own reading frame, which leaves the rows out of step with one another; `alignShiftRecs` then walks them
together and pads with gaps until the columns line up again.

## dN and dS

Four estimators, by increasing ambition:

| Method | What it does |
|---|---|
| `NG86` | Nei and Gojobori (1986): counts every pathway between two codons, then a Jukes-Cantor correction |
| `LWL85` | Li, Wu and Luo (1985): sites classified by how degenerate each position is, corrected per class |
| `YN00` | Yang and Nielsen (2000): fits the transition/transversion ratio and the codon usage, then iterates |
| `ML` | Goldman and Yang (1994): maximum likelihood over divergence, kappa and dN/dS at once |

Either number comes back as `-1` where the correction's logarithm has no answer — the signal that two
sequences are too far apart for the method to say anything. The last three are harder to satisfy: YN00
needs enough sites to fit its parameters and raises rather than guess, and both it and LWL85 can run their
logarithms out of domain on short or very divergent input. That is upstream's behaviour, recorded as such.

`CodonAlignment.getDnDsMatrix` runs the chosen method over every pair of rows and gives two
`DistanceMatrix` objects, and `getDnDsTree` hands those to `DistanceTreeConstructor` for a UPGMA or
neighbour-joining tree. Both come from [`@biolibs/phylo`](phylo.md), which is the one place this package
reaches outside the alignment classes.

## The McDonald-Kreitman test

`mktest` takes one alignment per species. At every codon position it asks whether the codons seen there
vary *within* a species — polymorphism — or only *between* species — a fixed difference — and counts how
many substitutions of each kind changed the protein. Under neutrality the ratio of non-synonymous to
synonymous should be the same in both columns of that 2x2 table, and a G test of it is the p-value. Unlike
the methods above, it counts changes rather than sites, walking a graph whose nodes are codons and whose
edges are how many changes separate them (Dijkstra for a pair, Prim's spanning tree for more).

## One copy of the arithmetic

Modern Biopython has the same four estimators and the same test twice: in `Bio.codonalign`, where they
began, and in `Bio.Align.analysis`, where they were moved when the new `Alignment` class arrived. The two
copies were compared function by function here, and for valid input they agree to the last bit — which is
checked, not assumed: a hundred random pairs through both. So this package has one copy, in
[`@biolibs/align`](align.md) (`dnDsFromCodons`, `getCodon2CodonMatrix`, `countReplacement`, `gTest`), and
`@biolibs/codonalign` calls it.

Where the copies differ is in what they *check*. `Bio.Align.analysis` validates the whole alignment up
front and dropped the per-codon checks; `Bio.codonalign` kept them, and raises a different error for a
codon spelled with a U or one that is not three letters. That difference is a flag on the shared function
(`strictCodons`), so both packages raise what their own upstream raises.

## What is not ported

Nothing of the three modules. Two upstream quirks are kept deliberately, because a port that silently did
better would give different answers from the library it claims parity with:

- `mktest` means to skip columns with a gap in them, but asks whether `"-"` is one of the column's codons
  rather than whether a codon contains one. No codon is ever a single character, so the test never fires
  and a `---` column reaches the substitution graph, which has no node for it. It raises there.
- `build` with `completeProtein` appends the first codon *inside* the branch that warns about it, so a
  first codon that really is a start codon is left out of the row.

Both are exercised by golden cases, which is the only reason to be confident they are upstream's
behaviour and not this port's.

`Bio.codonalign` warns on import that it is an experimental module; so does this package, once per
process, for the same reason.

## Files

| File | What is in it |
|---|---|
| `codon-seq.ts` | `CodonSeq` and `getCodonList` |
| `rf-table.ts` | `RfPos`, `rfNumber`, `rfInt`, `isRfFloat`: a codon's position and its Python kind |
| `codon-alignment.ts` | `CodonAlignment`, its matrices and its trees |
| `dn-ds.ts` | `calDnDs` |
| `mktest.ts` | `mktest` |
| `build.ts` | `build` |
| `check-corr.ts` | `checkCorr`: does this gene code for this protein, and how far out of frame |
| `shift-anchor.ts` | `getShiftAnchorRe`, `mergeAa2re`: patterns with room for a frameshift |
| `codon-rec.ts` | `getCodonRec`: cutting one row's codons out of the nucleotides |
| `align-shift.ts` | `alignShiftRecs`: padding shifted rows until the columns line up |
| `aa-regex.ts` | `codons2re`, `getAaRegex`, `aaPattern` |

## Tests

| File | What it covers |
|---|---|
| `test/codonalign.test.ts` | The 619 golden cases from `reference/golden/gen_codonalign_cases.py` |
| `test/readme.test.ts` | Every example in the package README |
