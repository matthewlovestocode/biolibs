# @biolibs/scop

The SCOP hierarchy — the Structural Classification of Proteins — read, walked and written back the way
Biopython's `Bio.SCOP` does it.

SCOP sorts every known protein structure by hand into a tree: class, fold, superfamily, family, protein,
species, and at the leaves the domain, a named piece of a PDB entry. The classification ships as four
parsable files, and ASTRAL adds the domains' sequences and the non-redundant subsets drawn from them.

- **`Scop`** — the tree built from the CLA, DES and HIE files, walked by sunid, by `sid` or by level, and
  written back out as any of the three
- **`Cla`**, **`Des`**, **`Dom`**, **`Hie`**, **`Raf`** — each a module with a `parse` and a `Record`, as
  upstream has them, plus the two classes that index a file by offset
- **`Astral`** — the sequences, the clusterings by percentage identity and by E-value, and the subset tests
- **`Residues`** — a domain's definition as chain fragments, `1dan T:,U:91-106` and the rest
- **A database or a directory is an interface**, so the statements Biopython sends and the file names it
  builds from a release version are exercised without either one
- **Four dependencies**, all in this repo; nothing from Node or the browser

## What is verified

A generator drives real Biopython over a small SCOP 1.75 release — two classes, 21 nodes, four domains,
their ASTRAL sequences, every clustering level, a RAF sequence map and a PDB entry — and records what came
back: every node as its string form, its parent and its children, every record as its fields *and* the text
`str()` writes, every file written back whole, and the exception type and message wherever one was raised.
The database backend is driven through a stub that logs each statement with its parameters in order, so the
tests replay the SQL as well as the answers.

| Upstream module | Items at parity | Checklist |
|---|---|---|
| `Bio.SCOP` | **40 / 40** | [Bio.SCOP.md](../../docs/parity/Bio.SCOP.md) |
| `Bio.SCOP.Cla` | **5 / 5** | [Bio.SCOP.Cla.md](../../docs/parity/Bio.SCOP.Cla.md) |
| `Bio.SCOP.Des` | **3 / 3** | [Bio.SCOP.Des.md](../../docs/parity/Bio.SCOP.Des.md) |
| `Bio.SCOP.Dom` | **3 / 3** | [Bio.SCOP.Dom.md](../../docs/parity/Bio.SCOP.Dom.md) |
| `Bio.SCOP.Hie` | **3 / 3** | [Bio.SCOP.Hie.md](../../docs/parity/Bio.SCOP.Hie.md) |
| `Bio.SCOP.Raf` | **14 / 14** | [Bio.SCOP.Raf.md](../../docs/parity/Bio.SCOP.Raf.md) |
| `Bio.SCOP.Residues` | **2 / 2** | [Bio.SCOP.Residues.md](../../docs/parity/Bio.SCOP.Residues.md) |

Against Biopython 1.88, with 390 recorded cases, 70 of them an exception.

## Install

```sh
npm install @biolibs/scop
```

## The hierarchy

A release's three files are given as text. `Scop` reads them into one tree.

```ts
import { Scop } from "@biolibs/scop";

const cla =
  "d1dlwa_\t1dlw\tA:\ta.1.1.1\t14982\tcl=46456,cf=46457,sf=46458,fa=46459,dm=46460,sp=46461,px=14982\n";
const des = [
  "46456\tcl\ta\t-\tAll alpha proteins",
  "46457\tcf\ta.1\t-\tGlobin-like",
  "46458\tsf\ta.1.1\t-\tGlobin-like",
  "46459\tfa\ta.1.1.1\t-\tTruncated hemoglobin",
  "46460\tdm\ta.1.1.1\t-\tProtozoan/bacterial hemoglobin",
  "46461\tsp\ta.1.1.1\t-\tParamecium caudatum",
  "14982\tpx\ta.1.1.1\td1dlwa_\t1dlw A:",
].join("\n") + "\n";
const hie = [
  "0\t-\t46456", "46456\t0\t46457", "46457\t46456\t46458", "46458\t46457\t46459",
  "46459\t46458\t46460", "46460\t46459\t46461", "46461\t46460\t14982", "14982\t46461\t-",
].join("\n") + "\n";

const scop = new Scop({ cla, des, hie });
const domain = scop.getDomainBySid("d1dlwa_")!;

String(domain);
// "d1dlwa_ a.1.1.1 (1dlw A:) Protozoan/bacterial hemoglobin {Paramecium caudatum}"

domain.getAscendent("superfamily")!.description;   // "Globin-like"
domain.getAscendent("class")!.description;         // "All alpha proteins"
scop.getRoot().getChildren().map((n) => n.description);   // ["All alpha proteins"]
scop.getDomains().map((d) => d.sid);                      // ["d1dlwa_"]
```

A level is named by its two-letter code or by the word SCOP gives it — `px`, `sp`, `dm`, `fa`, `sf`, `cf`,
`cl` and `ro`, or `domain`, `species`, `protein`, `family`, `superfamily`, `fold` and `class`.

## Writing the files back

Any object with a `write(text)` method will do; `StringHandle` is one.

```ts
import { StringHandle } from "@biolibs/scop";

const handle = new StringHandle();
scop.writeCla(handle);
handle.value;
// "d1dlwa_\t1dlw\tA:\ta.1.1.1\t14982\tpx=14982,sp=46461,dm=46460,fa=46459,sf=46458,cf=46457,cl=46456\n"
```

The hierarchy comes back out from the leaf upwards, as Biopython writes it, not in the order the file had it.

## Records, residues and the files on their own

Each file is also a module of its own, with a `parse` that yields records and a `Record` that reads and
writes one line.

```ts
import { Cla, Residues } from "@biolibs/scop";

const [record] = [...Cla.parse(cla)];
record!.sunid;                       // 14982
record!.hierarchy["sf"];             // 46458
String(record!.residues);            // "1dlw A:"

const residues = new Residues("1dan T:,U:91-106");
residues.pdbid;                      // "1dan"
residues.fragments;                  // [["T", "", ""], ["U", "91", "106"]]
String(residues);                    // "1dan T:,U:91-106"
```

`Cla.Index` keeps a file's byte offsets instead of its records, so a domain can be looked up without holding
the whole classification in memory.

```ts
const index = new Cla.Index(cla);
index.get("d1dlwa_").sccs;           // "a.1.1.1"
```

## ASTRAL

`Astral` takes the FASTA of the domain sequences, and either a directory of the clustering files or a
database to read them from.

```ts
import { Astral } from "@biolibs/scop";

const astral = new Astral({ scop, astralFile: fasta });
String(astral.getSeqBySid("d1dlwa_")).slice(0, 20);   // "SLFEQLGGQAAVQAVTAQFY"
String(astral.getSeq(domain)).length;                 // 116
```

With a directory, `domainsClusteredById(40)` and `domainsClusteredByEv(1e-5)` give the domains a clustering
left behind, and `isDomainInId` / `isDomainInEv` answer for one domain.

## RAF sequence maps

ASTRAL's sequence maps line a PDB entry's SEQRES up against the residues the atoms actually show, which is
what makes it possible to cut a domain out of a structure.

```ts
import { Raf, StringHandle } from "@biolibs/scop";

const map = new Raf.SeqMap("1dlwA 0.01    010101 000000               1ss    2ll    3ff");
map.pdbid;                 // "1dlw"
map.index("2", "A");       // 1
map.res[1]!.seqres;        // "L"

const atoms = new StringHandle();
map.getAtoms(pdbText, atoms);        // the ATOM records of those residues, in map order
```

## SCOP's shorthand

```ts
import { cmpSccs, parseDomain } from "@biolibs/scop";

cmpSccs("a.1.1.1", "b.1.2.1");       // -1
cmpSccs("b.1.2.1", "a.1.1.1");       //  1

const parsed = parseDomain(
  ">d1dlwa_ a.1.1.1 (A:) Protozoan/bacterial hemoglobin {Paramecium caudatum [TaxId: 5885]}",
);
parsed.sid;                          // "d1dlwa_"
parsed.sccs;                         // "a.1.1.1"
String(parsed.residues);             // "1dlw A:"
```

## What is not ported

- **The downloads.** `Bio.SCOP` imports `urllib` and never uses it; nothing here fetches a release.
- **A MySQL client.** `Scop` and `Astral` take a `DbHandle`, an interface of two methods, and send
  Biopython's statements through it. Hand it a driver and the hierarchy comes out of a database.
- **The file system.** A directory is an object from path to text, so the names built from a release
  version are still built, checked and reported in Biopython's `FileNotFoundError`.

## See also

- [`docs/scop.md`](../../docs/scop.md) — the hierarchy, the files, the sequence maps and what the two
  stand-ins buy
- [`@biolibs/pdb`](../pdb) — the structures SCOP classifies
