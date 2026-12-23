# @biolibs/pdb

A TypeScript port of Biopython's `Bio.PDB`: the structure hierarchy, the PDB and mmCIF parsers, the PDB,
PQR and mmCIF writers, the vector and rotation geometry of `Bio.PDB.vectors`, polypeptides, neighbour
search, surface area, superimposition, internal coordinates, how buried each residue is, and the residue
mapping between two structures.

**All 533 applicable items** across twenty-six modules are verified against Biopython 1.88, on
**19,099 recorded cases** in eleven golden files (61 MB):

| Golden file | Cases | Generator |
|---|---|---|
| `vectors.json` | 5,298 | `gen_vector_cases.py` |
| `pdbio.json` | 3,101 | `gen_pdbio_cases.py` |
| `pdb.json` | 1,804 | `gen_pdb_cases.py` |
| `polypeptide.json` | 1,718 | `gen_poly_cases.py` |
| `nsearch.json` | 1,713 | `gen_nsearch_cases.py` |
| `mmcif.json` | 1,430 | `gen_mmcif_cases.py` |
| `pdbops.json` | 1,401 | `gen_pdbops_cases.py` |
| `ickey.json` | 1,316 | `gen_ickey_cases.py` |
| `sasa.json` | 505 | `gen_sasa_cases.py` |
| `structprops.json` | 425 | `gen_structprops_cases.py` |
| `superimposer.json` | 388 | `gen_svd_cases.py` |

`Bio.PDB.internal_coords` was the last module added to the inventory the checklists are generated from,
and is verified on 1,316 of those cases. `ic_rebuild`, `PICIO` and `SCADIO` are separate modules and are
not ported; see below.

See [the package README](../packages/pdb/README.md) for the API with worked examples.

## Parsing

```ts
import { PDBParser } from "@biolibs/pdb";

const parser = new PDBParser({ permissive: true, quiet: false, isPqr: false });
const structure = parser.getStructure("1abc", pdbText);   // text, or any object with readLines()
for (const atom of structure.getAtoms()) console.log(atom.fullname, atom.coord);
parser.getHeader();    // dict from parsePdbHeader (name, head, idcode, deposition_date, resolution, ...)
parser.getTrailer();   // lines after the last model
```

`getStructure` takes text rather than a file name (no file system access). Warnings (`PDBConstructionWarning`) go through `@biolibs/core`'s `warn`; use `captureWarnings` or `setWarningHandler`. `quiet: true` suppresses them as in Biopython. In non-permissive mode a construction problem throws `PDBConstructionException`.

## mmCIF

```ts
import { FastMMCIFParser, MMCIF2Dict, MMCIFParser } from "@biolibs/pdb";

const d = new MMCIF2Dict(cifText);        // Map: "_atom_site.id" -> ["1", "2", ...]; "data_" -> the block name
const parser = new MMCIFParser({ authChains: true, authResidues: true, permissive: false, quiet: false });
const structure = parser.getStructure("1abc", cifText);
parser.header;                            // { name, head, idcode, deposition_date, structure_method, resolution }
new FastMMCIFParser().getStructure("1abc", cifText);   // reads only _atom_site / _atom_site_anisotrop
```

`MMCIF2Dict` follows Biopython's tokenizer, including its quirks: `#` starts a comment only outside a token, a quote closes only before whitespace, `;` text blocks, and a `loop_` whose first token is not a key raises `ZeroDivisionError`. `MMCIFParser` is not permissive by default (unlike `PDBParser`); a model-number column is needed to get more than one model. Missing columns raise `KeyError`, bad numbers `ValueError`, and atom serial numbers that are not integers are kept as strings with a warning. Like `PDBParser`, these take text, not a file name.

## Writing

```ts
import { MMCIFIO, PDBIO, Select } from "@biolibs/pdb";

const io = new PDBIO({ isPqr: false, useModelFlag: false });
io.setStructure(structure);                 // or a Model, Chain, Residue or Atom
const text = io.save(new Select(), true, false);   // select, writeEnd, preserveAtomNumbering

const cif = new MMCIFIO();
cif.setStructure(structure);
const cifText = cif.save();                 // or cif.setDict(map) to write an MMCIF2Dict-style Map
```

`save` returns the text instead of writing to a file or handle (no file system access); where Python deletes the file or truncates the handle on failure, a failed `save` here just throws and returns nothing. Subclass `Select` and override `acceptModel`, `acceptChain`, `acceptResidue` and `acceptAtom` to write a subset; return values are tested for truthiness, like Python's `1`/`0`.

Kept faithful to Biopython:

- `setStructure` with anything below a structure copies it into a new structure, rebuilding the missing levels (chain `A`, model 0, a dummy residue `DUM` for a bare atom) and keeping the original chain id.
- `PDBIO` raises `PDBIOException` for chain ids longer than one character, residue numbers above 9999, and any atom that cannot be formatted; the message names the atom by its `full_id` as captured when it was attached to its residue. B-factors are fitted to six columns (dropping decimals, then truncating to 999999 with a `PDBIOWarning`); missing occupancy, charge or radius are written blank with a warning.
- Python's `%c` rules apply: an altloc or insertion code that is not exactly one character fails with Python's `TypeError` text, and a string serial number with `preserveAtomNumbering` fails unwrapped after the atom is written.
- `MMCIFIO` orders `_atom_site` columns as Biopython does, sorts unknown columns alphabetically, quotes values the way CIF needs (`'...'`, `"..."` or a semicolon text field), and raises `ValueError` for keys that are not `category.item` or lists of unequal length, `IndexError` for an empty value, and `UnboundLocalError` when the `data_` key is missing.
- JavaScript numbers do not distinguish `1` from `1.0`, so occupancy and B-factor are written as Python floats (`1.0`).

## Vectors and rotations

```ts
import { Vector, calcDihedral, rotaxis2m, rotmat } from "@biolibs/pdb";

const v = new Vector(1, 2, 3);
v.add(new Vector(1, 1, 1)).repr();        // "<Vector 2.00, 3.00, 4.00>"
v.dot(v);  v.cross(w);  v.angle(w);        // Python's v * w, v ** w
v.leftMultiply(rotaxis2m(Math.PI, new Vector(1, 0, 0)));
```

Python operators become methods: `+` `add`, `-` `sub`, `*` `dot`, `**` `cross` (or component-wise product with a scalar or list), `/` `div`, `v[i]` `get`/`set`, `in` `has`. Matrices are `number[][]` (a NumPy array's rows); homogeneous 4x4 helpers (`homogRotMtx`, `coordSpace`, `multiCoordSpace`, ...) live in `homog.ts`.

## Internal coordinates (`internal-coords/`)

A protein described by bond lengths, bond angles and dihedral angles rather than by Cartesian coordinates
(Biopython's `Bio.PDB.internal_coords`), **all 103 items** verified on 1,316 cases — **both**
directions:
`chain.atomToInternalCoordinates()` measures the angles from the atoms and
`chain.internalToAtomCoordinates()` puts the atoms back, exactly where they were. What is **not** ported
is `ic_rebuild` (the PIC file format and its round-trip checker, a separate module), `IC_Residue`'s
per-angle and per-length accessors and its transform and bond methods, `IC_Chain`'s distance-plot
functions, `Dihedron`'s ensemble statistics and `set_accuracy_95`. Ported: `ic-data.ts` holds the tables (generated by `reference/gen_data.py` from `Bio.PDB.ic_data`),
`atom-key.ts` holds `AtomKey` — the type that names an atom across a chain (residue position, insertion code,
residue name, atom name, altloc, occupancy) and whose ordering puts a residue's atoms into a canonical sequence —
`edron.ts` holds `Edron`, `Hedron` and `Dihedron`, the angles themselves — three bonded atoms with two lengths
and an angle, or four with the angle between two planes — `ic-residue.ts` holds `IC_Residue` — which atoms a residue keeps, the keys it
keeps them under, and the hedra and dihedra it builds from the tables and from its neighbours — and `ic-chain.ts` holds `IC_Chain`, which
decides which of a chain's residues can be built, owns the coordinate array, measures the angles and rebuilds the atoms from them. Verified against Biopython on 1146 cases
(`packages/pdb/test/golden/ickey.json`, built by `reference/golden/gen_ickey_cases.py`). The geometry the rest of
the port will rest on is already here, in `homog.ts`, ported with `Bio.PDB.vectors`.

A di/hedron's *values* are not kept on it: Biopython stores every hedron's two lengths and angle in arrays on the
chain and reaches them by index, so that a whole chain can be recomputed with array arithmetic. Until a chain holds
them a hedron reads 0 for all three, while a dihedron reads **360** — Biopython's "no value" for that angle — and a
dihedron cannot be printed at all, because its repr reads the residue that only `IC_Residue` sets. The
`EdronArrays` interface is the contract `IC_Chain` will satisfy.

Building a di/hedron classifies it: `eClass` is the atom names alone (`NCAC`), `reClass` adds the residue at each
position, and `creClass` the covalent-radius classes — which is how Biopython gathers statistics over many
structures. An atom whose covalent class is unknown (`CD1` in a glycine, say) makes construction *fail*, because
Biopython builds that string with `+=` and concatenating `None` raises.

`new AtomKey(args)` takes the argument *list*, because TypeScript cannot tell `AtomKey(*fields)` from
`AtomKey(fields)`: a string or a whole key is `new AtomKey("52_G_CA")`, ordered fields are
`new AtomKey(["52", null, "G", "CA"])`, and a single list or object of fields is nested,
`new AtomKey([[52, null, "G", "CA"]])`. Ordering lives in `compare`, which returns Biopython's **pair of ranks**
rather than a sign, because the two are not interchangeable: ranking two atom names that appear in none of its
tables falls through to `int()` of the names and raises `ValueError`, and comparing a one-letter residue name with a
three-letter one raises from `ord()`. Both are reproduced.

Reading a residue's internal coordinates **changes the structure**: `O'` and `O''` are renamed to `O` and `OXT` on
the atoms themselves, as Biopython does it. Only atoms named in `acceptAtoms` are kept at all, which is how the
waters, ligands and oddities of a PDB file are ignored, and a residue that is neither one of the twenty amino acids
nor named in `acceptResnames` keeps nothing. `icSettings` holds the switches Biopython keeps as class attributes on
`IC_Residue` (`noAltloc`, `glyCbeta`), in a module of their own so that `AtomKey` and `IC_Residue` can both consult
them without importing one another.

`splitAkl` makes a generic list of atoms specific to a residue and expands it over alternative locations, which is
what gives a disordered residue one set of angles per altloc. Biopython iterates a `set` of altlocs there, so the
**order** of the lists it returns depends on the interpreter's hash seed and changes between runs; this port sorts
them, and the golden cases compare them sorted — with the generated file proven byte-identical across runs under
`PYTHONHASHSEED=random`.

An attribute Biopython only ever assigns in one place is unset until that place runs, and reading it raises. The
port models two of those rather than returning a default: `NCaCKey`, which `linkDihedra` sets and a residue whose
atoms were all rejected therefore never gets, and `Dihedron.ric`. `icSettings.glyCbeta` is refused for now, since
adding a C-beta to a glycine needs `Dihedron._set_hedra`, which comes with the rest of the chain.

`new IC_Chain(chain)` picks the residues: a residue counts when it is not a hetero residue or is named in
`acceptResnames`, and two consecutive ones are linked when the distance from the previous C to this N is under 1.4 Å
— the chain breaks otherwise, and a residue with N, CA and C becomes somewhere to restart from, which is what
`initNCaCs` holds. A disordered atom at either end makes any close pair of locations enough.

`buildAtomArray` then lays the atoms out, four numbers to a row (`x, y, z, 1`) in atom-key order, and **the
structure's own coordinates become views into it**: `atom.coord` is a window onto its row, so writing the row moves
the atom, and an atom whose coordinates were 32-bit widens to the array's 64. That is Biopython's behaviour and the
point of the array — a whole chain is recomputed by writing rows.

`atomToInternalCoordinates` measures a chain. `initEdra` allocates the value arrays and numbers the di/hedra —
in the order of Biopython's `sorted(self.hedra.keys())`, whose keys are tuples of `AtomKey`, so they sort by the
atoms' own order (N, CA, C) and not by the text of the key. `buildEdraArrays` then lays down the index maps between
the atom array and the value arrays, and links each dihedron to its two hedra: a dihedron's first three atoms
usually name a hedron of the chain, and when they do not, the same three *reversed* do, which is what `dRev`
records and what the assembly will depend on. The measurement itself is the law of cosines for each hedron, and
for each dihedron the azimuth of its fourth atom in the coordinate space of its first three (`multiCoordSpace`
from `homog.ts`, whose NumPy warning about uninitialised memory is reproduced once per call). `Chain`, `Model` and
`Structure` each have the entry point, and a chain reaches its result through `chain.internalCoord`.

Biopython allocates those arrays with `np.empty` and escapes before filling them when a chain has no dihedron, so
their contents are then *uninitialised memory*; the golden cases record them only once a measurement has run. The
cases also avoid exactly collinear atoms: a dihedral angle across them is pure rounding noise — NumPy reads
1.8e-15 where the exact answer is zero, and the azimuth comes out as a right angle rather than nothing.

`internalToAtomCoordinates` goes the other way, in `ic-assemble.ts`. `propagateChanges` marks what depends on an
atom already out of date: the array is in atom-key order, so an invalid N, CA or C moves everything to the end of
the chain segment while an invalid side-chain atom moves only the rest of its residue, and a hydrogen moves
nothing. `initAtomCoords` places each hedron's atoms in its own frame — second atom at the origin, third up +Z,
first placed by the *supplement* of the bond angle, since Biopython assumes the angle obtuse and so puts it in -Z
— and gives each dihedron its first three atoms from its first hedron (reversed when the dihedron is) and its
fourth from its second hedron, shifted so the shared atom is at the origin and rotated about Z by the dihedral
angle. `assembleResidues` then transforms each dihedron out of its own space into the chain's: a dihedron with
its first three atoms placed can place its fourth, which may complete another dihedron, so it repeats until
nothing is ready. A full rebuild returns every dihedral angle unchanged when measured again, which is what the
golden cases check alongside the coordinates.

Biopython does all of that with masked NumPy arithmetic. The loops here say which expression each stands for,
because the masks are what make that code hard to read: a *full-size* mask indexes every dihedron while an
*update-size* one indexes only those being recomputed, and the two are used together. One branch of
`assemble_residues` — reusing the stored reverse transforms instead of recomputing them — is unreachable in
Biopython too, since a dihedron selected for work has just had its transforms marked stale; it is kept for
fidelity, and no case can cover it.

A `start` or `fin` sequence position — or `icSettings.parallelAssembleResidues = false` — selects Biopython's
*serial* assembly instead, in `ic-serial.ts`. `assembleResidue` walks one residue at a time: it queues the hedra
around N-CA-C (and the ones reaching C-beta and the carbonyl), then takes a hedron key off the queue, places the
fourth atom of every dihedron that starts with it, and pushes those dihedra's second hedra on to be followed in
turn — only while they stay in this residue, which is what keeps one residue's walk from running away down the
chain. A hedron key that starts no dihedron simply drains away, which is what ends it. A residue with no valid
N-CA-C of its own starts from its dihedra's own coordinates instead, which puts its alpha carbon at the origin.
Residues outside a `start`/`fin` range lose their atom keys **and their atoms**: Biopython clears the residue's
children, so the structure comes out holding only the subregion asked for.

The two paths differ in one visible way. The serial one *rebinds* each dihedron's `cst`/`rcst` rather than
writing through Biopython's views into `IC_Chain.dCoordSpace`, so the chain's own array is left as the
measurement set it while the dihedra hold the new transforms; `updateDCoordSpace` is what brings the array back
into step. The port assigns in both places to the same effect.

With that, every `Bio.PDB` section is complete.

Numerical notes: the cross product reproduces NumPy's `det` (LU factorisation then `exp(sum(log))`), and NumPy's `RuntimeWarning`s (division by zero, invalid value, sqrt of a negative) are emitted through `warn` with category `RuntimeWarning`. NumPy's SIMD `sin`/`cos`/`exp` can differ from JavaScript's in the last bit, so the golden test compares floats to 1e-9 (1e-6 after an `arccos`, which amplifies such differences near 0 and π; a dihedral of ±π counts as equal either way). Cases the golden set avoids because NumPy's own output is undefined: `multiCoordSpace` where the second and third points coincide (uninitialised memory), and `coordSpace` with the first point equal to the second (the result is rounding noise).

## Polypeptides

```ts
import { CaPPBuilder, PPBuilder, isAa } from "@biolibs/pdb";

for (const pp of new PPBuilder().buildPeptides(structure)) {      // first model; a Model or Chain also works
  console.log(String(pp.getSequence()), pp.getPhiPsiList());
}
new PPBuilder().buildPeptides(chain, 0);                          // aaOnly = 0 also takes modified residues (and warns for unknown ones with a CA)
```

`PPBuilder` joins residues whose C and N atoms are within 1.8 Å (checking every alternative location and selecting the bonded ones), `CaPPBuilder` uses CA-CA within 4.3 Å. A `Polypeptide` is an array of residues with `getCaList`, `getPhiPsiList`, `getTauList`, `getThetaList` (the angles also land in each residue's `xtra`), `getSequence` and `repr`. `isAa`/`isNucleic` take a residue or a name (residue names are padded to three characters first, which is why `"A  "` is a nucleotide); `indexToOne`, `oneToIndex`, `indexToThree` and `threeToIndex` use the 20 standard amino acids sorted by one-letter code. The residue-name tables (`pdb-data.ts`, generated from `Bio.Data.PDBData`) live in this package; `@biolibs/seqio` imports them from here.

## Neighbor search

```ts
import { NeighborSearch } from "@biolibs/pdb";

const ns = new NeighborSearch([...structure.getAtoms()], 10);   // atoms, bucket size (> 1)
ns.search(atom.getCoord(), 5.0, "R");   // residues with an atom within 5 Å; levels A, R, C, M, S
ns.searchAll(4.0, "A");                  // pairs of atoms within 4 Å of each other
```

`KDTree` is a port of Biopython's C extension: the same tree (median split by cycling axes, leaf buckets), the same traversal, so `search` and `neighborSearch` return points in the order the C code does. Two things differ in principle from running the C code on your platform. First, the C code sorts with `qsort`, whose treatment of equal coordinates is platform-dependent; here the sort is stable, so results are identical whenever no two points share a coordinate value (the golden cases are chosen that way). Second, above atom level Biopython's `search_all` deduplicates pairs through a Python `set`, so its order changes from run to run; here the pairs come in first-appearance order, and the tests compare them sorted. `unfoldEntities` (going up a level keeps first-appearance order) is deterministic in both. `Point` and `Neighbor` **cannot be printed**, and that is the faithful behaviour: `kdtrees.c` builds their text with `PyUnicode_FromFormat("...%g", ...)`, `%g` is not a conversion that function has ever supported, and every CPython from 3.12 onwards answers with `SystemError: invalid format string: %g`. So no Biopython prints the radius, and `repr()` and `toString()` here raise the same error, which the golden cases record. What the C code meant to print is kept as `format()` — `"3: 1.5"`, `"(1, 2): 3.5"` — which is the one thing in this package that no Python version produces.

## Solvent accessible surface area

```ts
import { ShrakeRupley } from "@biolibs/pdb";

const sr = new ShrakeRupley(1.4, 100);          // probe radius (Å), points per atom, optional radii by element
sr.compute(structure, "R");                      // levels A, R, C, M, S (not above the entity's own level)
structure.childList[0]!.childList[0]!.childList[0]!.sasa;
```

Every atom gets a `sasa` property, and so does every entity of the chosen level (the sum over its atoms). Elements missing from `ATOMIC_RADII` get 2.0 Å and are added to `radiiDict`, as Python's `defaultdict` does. The sphere points are the golden spiral in single precision and the KD tree is the one above, so the counts match Biopython's exactly; the sums are compared to 1e-9 because the order of additions differs from NumPy's.

## Superimposing

```ts
import { Superimposer } from "@biolibs/pdb";

const sup = new Superimposer();
sup.setAtoms(fixedAtoms, movingAtoms);   // same length; coordinates are read in double precision
sup.rms;  sup.rotran;
sup.apply(movingAtoms);                   // or any atoms, e.g. a whole chain's: rotation and translation in single precision
```

`setAtoms` throws `PDBException` for lists of different length and `apply` throws one before a transformation exists. The SVD itself is in `@biolibs/svdsuperimposer`.

## Moving and measuring structures

`entity.transform(rot, tran)` applies `coord @ rot + tran` to every atom below, `atom.getVector()` returns the coordinates as a `Vector`, and `entity.centerOfMass(geometric?)` gives the center of mass (or of geometry) as a float32 array. NumPy's dtype rules carry over: coordinates stay `Float32Array` only when `rot` (as `Float32Array` rows) and `tran` (a `Float32Array`) are single precision too; any `number[]`/`Float64Array` operand makes the result `Float64Array`, as a float64 NumPy array does. A transform with a 3xN matrix gives N-component coordinates, as in NumPy. On a `DisorderedAtom`, `transform` moves every alternative, whereas on a `DisorderedResidue` it reaches only the selected residue (Python forwards the call), and `centerOfMass` follows Biopython's own queue so a stray child in a disordered wrapper fails the same way.

## Hierarchy

`Structure` > `Model` > `Chain` > `Residue` > `Atom`, all built on `Entity` (`get`, `has`, `delete`, `add`, `insert`, `detachChild`, `fullId`, `equals`/`compare`, `copy`, `strictlyEquals`). Alternative locations are `DisorderedAtom` (altlocs) and `DisorderedResidue` (point mutations); both forward unknown properties to the selected child, as Python's `__getattr__` does.

Details kept faithful to Biopython:

- Coordinates are `Float32Array`; `atom.minus(other)` computes the distance in single precision.
- A chain's comparisons are not an ordering, so they live in `Chain.compareOp(other, op)` rather than `compare`: Biopython special-cases the blank id and returns the **integers** 0 and 1 there, the same value whichever operator was asked for, so `blank < other` and `blank > other` are both `0`.
- Changing an id to one already used by a sibling warns, and `detachChild(3)` on a `Chain` raises `KeyError` after the child has been detached, because Python deletes the untranslated id.
- `Atom.strictlyEquals` raises `TypeError` when a B-factor or occupancy is missing (`np.isclose(None, None)`).
- Ordering of entities of different kinds raises `TypeError`, as Python's `NotImplemented` does.
- A disordered wrapper compares, and is indexed, through its selected child: `length`, `get` and `has` delegate, so every one of them throws on a `DisorderedAtom` (an `Atom` is not a container) while a `DisorderedResidue` reports its residue. With a wrapper on the *right*, Biopython reaches the answer by reflection — the mirrored operator is retried on the wrapper, which delegates it — so the comparison that happens is the mirror of the one asked for, and its `TypeError` names the operands in that mirrored order. `compareThroughWrapper` models exactly that.

## How buried a residue is

Three measures, all of them counting neighbours inside a sphere drawn round the C-alpha atom, and all of
them answering as a property map — a lookup by `[chainId, residueId]`, the keys in the order they were
calculated, and the `(residue, value)` pairs.

```ts
import { ExposureCN, HSExposureCA, HSExposureCB } from "@biolibs/pdb";

const hse = new HSExposureCB(structure.get(0), 12, 0);   // Python: HSExposureCB(model, 12, 0)
hse.get(["A", [" ", 10, " "]]);                           // [up, down, angle]
hse.length;                                               // residues measured
[...hse];                                                 // the (residue, value) pairs
```

`HSExposureCB` splits the sphere along the real CA-CB vector; `HSExposureCA` approximates that direction
from three consecutive C-alpha positions, so it works without a side chain, and records the angle between
the two as a measure of how good the approximation was; `ExposureCN` does not split the sphere at all and
just counts. Each writes its answer onto the residue's `xtra` as well, under `EXP_HSE_B_U`, `EXP_HSE_A_U`,
`EXP_CB_PCB_ANGLE`, `EXP_CN` and the rest, which is how the rest of `Bio.PDB` passes these around.

## Comparing two structures

`StructureAlignment` says which residue of one structure answers which of the other, by walking an
alignment of their sequences. Give it one, or let it work one out with blastp's defaults:

```ts
const sa = new StructureAlignment(null, model1, model2);
const [map12, map21] = sa.getMaps();      // each residue to its equivalent, or null for a gap
[...sa.getIterator()];                     // the columns, in order
```

`QCPSuperimposer` is the superposition that rests on: the rotation and translation of least RMSD, found
through the quaternion characteristic polynomial rather than a singular value decomposition, so the RMSD
alone costs no matrix at all. It takes atoms (`setAtoms`) or bare coordinates (`set` then `run`).

`extract` writes one stretch of one chain on its own, without its water, ligands, hydrogens or other
chains — it returns the text rather than writing a file, as everything else here does.

## Not yet ported

`ic_rebuild` — the PIC file format (`read_PIC`, `write_PIC`) and `structure_rebuild_test` — along with
`PICIO` and `SCADIO`, which write the same format and OpenSCAD. The per-angle accessors of `IC_Residue`
(`get_angle`, `set_angle`, `pick_angle`) are not ported either; read the values off the hedra and dihedra.

DSSP, NACCESS, PSEA and `ResidueDepth` run external programs (`mkdssp`, `naccess`, `msms`) and
`alphafold_db` downloads from the internet, so none of them is in scope. `PDBList`, which also downloads,
is ported as its own package, [pdblist](pdblist.md). `cealign` is not ported either: the combinatorial
extension itself is a C++ extension module, `ccealign`, and only the wrapper round it is Python — the
superposition that wrapper uses, `qcprot`, *is* ported. Also not ported: `FragmentMapper`, `PDBMLParser`,
`binary_cif`/MMTF.

The SeqIO formats `pdb-atom`, `cif-atom` and `cif-seqres` are in `@biolibs/seqio`.
