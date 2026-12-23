/**
 * Half-sphere exposure and coordination number: Biopython's `Bio.PDB.HSExposure`.
 *
 * How buried a residue is, measured by counting its neighbours — but counted on one side of the residue at a
 * time. A sphere is drawn round the C-alpha atom, cut in two by the plane across the CA-CB direction, and the
 * C-alpha atoms of other residues are counted in the half the side chain points into (HSE-up) and in the half
 * behind it (HSE-down). The pair says more than a single count does: a residue at the surface with its side
 * chain pointing out looks quite different from one pointing into the protein.
 *
 * The direction can be the real CA-CB vector ({@link HSExposureCB}) or an approximation from three
 * consecutive C-alpha positions ({@link HSExposureCA}), which needs no side chain at all;
 * {@link ExposureCN} drops the split and counts the whole sphere.
 */

import { isAa } from "./aa-codes.js";
import type { Atom } from "./atom.js";
import { CaPPBuilder, type Polypeptide } from "./polypeptide.js";
import { AbstractPropertyMap, type PropertyDict, PropertyDict as Dict, type PropertyId } from "./property-map.js";
import type { Residue } from "./residue.js";
import { rotaxis } from "./rotations.js";
import { Vector } from "./vectors.js";
import { fixed } from "./pyformat.js";
import { warn } from "@biolibs/core";

/** What a model looks like to these calculations: something `CaPPBuilder` can walk. */
type Walkable = Parameters<CaPPBuilder["buildPeptides"]>[0];

/** The half-sphere counts and the angle between the real and the approximate CA-CB direction. */
export type HSExposureValue = [number, number, number | null];

/** The three structures the calculation fills, plus the directions a viewer would draw. */
interface Computed<V> {
  map: PropertyDict<V>;
  keys: PropertyId[];
  list: [Residue, V][];
}

/**
 * A pseudo CB direction for a glycine, which has no side chain.
 *
 * The N atom is rotated by -120 degrees about the CA-C axis, which puts it where a C-beta would sit.
 *
 * @param residue - The glycine.
 * @param caCbList - The CA-CB pairs a viewer would draw, appended to.
 * @returns The direction, centred on the origin, or null when an atom it needs is missing.
 */
function glyCbVector(residue: Residue, caCbList: [Vector, Vector][]): Vector | null {
  let nV: Vector, cV: Vector, caV: Vector;
  try {
    nV = (residue.get("N") as Atom).getVector();
    cV = (residue.get("C") as Atom).getVector();
    caV = (residue.get("CA") as Atom).getVector();
  } catch {
    return null;
  }
  // Centre on the C-alpha, rotate the N about the CA-C axis, then put it back.
  const n = nV.sub(caV);
  const c = cV.sub(caV);
  const rot = rotaxis((-Math.PI * 120.0) / 180.0, c);
  const cbAtOrigin = n.leftMultiply(rot);
  caCbList.push([caV, cbAtOrigin.add(caV)]);
  return cbAtOrigin;
}

/** How a subclass works out the direction to split the sphere along. */
type CbFinder = (r1: Residue | null, r2: Residue, r3: Residue | null, caCbList: [Vector, Vector][]) =>
  [Vector | null, number | null] | null;

/**
 * The angle between two directions.
 *
 * A glycine whose backbone atoms are missing has no direction at all, and upstream only notices when it
 * reaches this line — so the error comes from here and not from the calculation that produced the null,
 * and a residue with no neighbour inside the radius never reaches it.
 *
 * @param d - The direction to the neighbour.
 * @param pcb - The split direction, or null when there is none.
 * @returns The angle in radians.
 * @throws TypeError (Python's AttributeError) when there is no direction to compare to.
 */
function angleBetween(d: Vector, pcb: Vector | null): number {
  if (pcb === null) throw new TypeError("'NoneType' object has no attribute '_ar'");
  return d.angle(pcb);
}

/**
 * Walk a model's polypeptides and count each residue's neighbours in each half-sphere.
 *
 * @param model - The model to measure.
 * @param radius - The radius of the sphere, centred on the C-alpha.
 * @param offset - How many residues on either side along the chain to ignore.
 * @param hseUpKey - Where to record the up count on each residue.
 * @param hseDownKey - Where to record the down count.
 * @param angleKey - Where to record the angle, when the subclass has one.
 * @param caCbList - The CA-CB pairs a viewer would draw, appended to.
 * @param getCb - How to find the direction for one residue.
 * @returns The lookup, the keys and the pairs.
 * @throws Error (AssertionError) for a negative offset.
 */
function computeHse(model: Walkable, radius: number, offset: number, hseUpKey: string, hseDownKey: string,
                    angleKey: string | null, caCbList: [Vector, Vector][], getCb: CbFinder): Computed<HSExposureValue> {
  if (!(offset >= 0)) throw Object.assign(new Error(""), { name: "AssertionError" });
  const ppl = new CaPPBuilder().buildPeptides(model);
  const map = new Dict<HSExposureValue>();
  const keys: PropertyId[] = [];
  const list: [Residue, HSExposureValue][] = [];
  for (const pp1 of ppl) {
    for (let i = 0; i < pp1.length; i++) {
      const r1 = i === 0 ? null : (pp1[i - 1] as Residue);
      const r2 = pp1[i] as Residue;
      const r3 = i === pp1.length - 1 ? null : (pp1[i + 1] as Residue);
      const result = getCb(r1, r2, r3, caCbList);
      // Missing atoms, or the first or last residue of a peptide for the CA flavour.
      if (result === null) continue;
      const [pcb, angle] = result;
      let hseU = 0;
      let hseD = 0;
      const ca2 = (r2.get("CA") as Atom).getVector();
      for (const pp2 of ppl) {
        for (let j = 0; j < pp2.length; j++) {
          // Neighbours along the chain say nothing about burial, so they are skipped.
          if (pp1 === pp2 && Math.abs(i - j) <= offset) continue;
          const ro = pp2[j] as Residue;
          if (!isAa(ro) || !ro.has("CA")) continue;
          const cao = (ro.get("CA") as Atom).getVector();
          const d = cao.sub(ca2);
          if (d.norm() < radius) {
            if (angleBetween(d, pcb) < Math.PI / 2) hseU += 1;
            else hseD += 1;
          }
        }
      }
      const resId = r2.getId();
      const chainId = (r2.getParent() as { getId(): unknown }).getId();
      const value: HSExposureValue = [hseU, hseD, angle];
      map.set([chainId, resId], value);
      list.push([r2, value]);
      keys.push([chainId, resId]);
      r2.xtra[hseUpKey] = hseU;
      r2.xtra[hseDownKey] = hseD;
      if (angleKey !== null && angleKey !== "") r2.xtra[angleKey] = angle;
    }
  }
  return { map, keys, list };
}

/** Half-sphere exposure, as a map from `[chainId, residueId]` to `[up, down, angle]`. */
export abstract class AbstractHSExposure extends AbstractPropertyMap<HSExposureValue, Residue> {
  /**
   * @param computed - The three structures the calculation filled.
   * @param caCbList - The CA-CB directions, for a viewer to draw.
   */
  protected constructor(computed: Computed<HSExposureValue>, public caCbList: [Vector, Vector][]) {
    super(computed.map, computed.keys, computed.list);
  }
}

/**
 * The direction for {@link HSExposureCA}: the bisector of the two flanking C-alpha atoms.
 *
 * Also measures the angle between that approximation and the real CA-CB vector, which is the one number
 * saying how good the approximation was for this residue.
 *
 * @param r1 - The residue before.
 * @param r2 - The residue itself.
 * @param r3 - The residue after.
 * @param caCbList - The CA-CB pairs a viewer would draw, appended to.
 * @returns The direction (centred on the origin) and the angle, or null at a chain end or with atoms missing.
 */
function caCbDirection(r1: Residue | null, r2: Residue, r3: Residue | null,
                       caCbList: [Vector, Vector][]): [Vector, number | null] | null {
  if (r1 === null || r3 === null) return null;
  let ca1: Vector, ca2: Vector, ca3: Vector;
  try {
    ca1 = (r1.get("CA") as Atom).getVector();
    ca2 = (r2.get("CA") as Atom).getVector();
    ca3 = (r3.get("CA") as Atom).getVector();
  } catch {
    return null;
  }
  const d1 = ca2.sub(ca1);
  const d3 = ca2.sub(ca3);
  d1.normalize();
  d3.normalize();
  // The bisector of the two chain directions points away from the backbone, where a side chain would go.
  const b = d1.add(d3);
  b.normalize();
  caCbList.push([ca2, b.add(ca2)]);
  let angle: number | null = null;
  if (r2.has("CB")) {
    const cb = (r2.get("CB") as Atom).getVector();
    const cbCa = cb.sub(ca2);
    cbCa.normalize();
    angle = cbCa.angle(b);
  } else if (r2.getResname() === "GLY") {
    const cbCa = glyCbVector(r2, caCbList);
    angle = cbCa === null ? null : cbCa.angle(b);
  }
  return [b, angle];
}

/** The direction for {@link HSExposureCB}: the real CA-CB vector, or a glycine's pseudo one. */
function cbDirection(_r1: Residue | null, r2: Residue, _r3: Residue | null,
                     caCbList: [Vector, Vector][]): [Vector | null, number | null] | null {
  if (r2.getResname() === "GLY") return [glyCbVector(r2, caCbList), 0.0];
  if (r2.has("CB") && r2.has("CA")) {
    const vcb = (r2.get("CB") as Atom).getVector();
    const vca = (r2.get("CA") as Atom).getVector();
    return [vcb.sub(vca), 0.0];
  }
  return null;
}

/**
 * Half-sphere exposure from three consecutive C-alpha positions, which needs no side chain.
 *
 * Each residue is recorded in `xtra` as `EXP_HSE_A_U`, `EXP_HSE_A_D` and `EXP_CB_PCB_ANGLE`.
 *
 * @example
 * ```ts
 * const hse = new HSExposureCA(structure.get(0) as Model);
 * hse.get(["A", 10]);        // [up, down, angle]
 * hse.length;                // how many residues were measured
 * ```
 */
export class HSExposureCA extends AbstractHSExposure {
  /**
   * @param model - The model holding the residues.
   * @param radius - The radius of the sphere, centred on the C-alpha.
   * @param offset - How many residues on either side along the chain to ignore.
   */
  constructor(model: Walkable, radius = 12, offset = 0) {
    const caCbList: [Vector, Vector][] = [];
    super(computeHse(model, radius, offset, "EXP_HSE_A_U", "EXP_HSE_A_D", "EXP_CB_PCB_ANGLE",
                     caCbList, caCbDirection), caCbList);
  }

  /**
   * A PyMOL script drawing the pseudo CB-CA directions at the C-alpha positions.
   *
   * Upstream writes the script to a file; nothing here touches a file system, so the text is returned
   * instead and it is the caller that saves it.
   *
   * @returns The script, or the empty string when there is nothing to draw (with a RuntimeWarning, as
   *   upstream warns).
   */
  pcbVectorsPymol(): string {
    if (this.caCbList.length === 0) {
      warn("Nothing to draw.", "RuntimeWarning");
      return "";
    }
    const out = ["from pymol.cgo import *\n", "from pymol import cmd\n", "obj=[\n", "BEGIN, LINES,\n",
                 `COLOR, ${fixed(1.0, 2)}, ${fixed(1.0, 2)}, ${fixed(1.0, 2)},\n`];
    for (const [ca, cb] of this.caCbList) {
      for (const v of [ca, cb]) {
        const [x, y, z] = v.getArray() as [number, number, number];
        out.push(`VERTEX, ${fixed(x, 2)}, ${fixed(y, 2)}, ${fixed(z, 2)},\n`);
      }
    }
    out.push("END]\n", "cmd.load_cgo(obj, 'HS')\n");
    return out.join("");
  }
}

/**
 * Half-sphere exposure from the real CA-CB vectors.
 *
 * Each residue is recorded in `xtra` as `EXP_HSE_B_U` and `EXP_HSE_B_D`; the angle is always 0.
 */
export class HSExposureCB extends AbstractHSExposure {
  /**
   * @param model - The model holding the residues.
   * @param radius - The radius of the sphere, centred on the C-alpha.
   * @param offset - How many residues on either side along the chain to ignore.
   */
  constructor(model: Walkable, radius = 12, offset = 0) {
    const caCbList: [Vector, Vector][] = [];
    super(computeHse(model, radius, offset, "EXP_HSE_B_U", "EXP_HSE_B_D", null, caCbList, cbDirection),
          caCbList);
  }
}

/**
 * How many C-alpha atoms surround each residue's own C-alpha — the whole sphere, not half of it.
 *
 * Recorded on each residue as `EXP_CN`.
 */
export class ExposureCN extends AbstractPropertyMap<number, Residue> {
  /**
   * @param model - The model holding the residues.
   * @param radius - The radius of the sphere, centred on the C-alpha.
   * @param offset - How many residues on either side along the chain to ignore.
   * @throws Error (AssertionError) for a negative offset.
   */
  constructor(model: Walkable, radius = 12.0, offset = 0) {
    if (!(offset >= 0)) throw Object.assign(new Error(""), { name: "AssertionError" });
    const ppl: Polypeptide[] = new CaPPBuilder().buildPeptides(model);
    const map = new Dict<number>();
    const keys: PropertyId[] = [];
    const list: [Residue, number][] = [];
    for (const pp1 of ppl) {
      for (let i = 0; i < pp1.length; i++) {
        let fs = 0;
        const r1 = pp1[i] as Residue;
        if (!isAa(r1) || !r1.has("CA")) continue;
        const ca1 = r1.get("CA") as Atom;
        for (const pp2 of ppl) {
          for (let j = 0; j < pp2.length; j++) {
            if (pp1 === pp2 && Math.abs(i - j) <= offset) continue;
            const r2 = pp2[j] as Residue;
            if (!isAa(r2) || !r2.has("CA")) continue;
            const ca2 = r2.get("CA") as Atom;
            if (ca2.minus(ca1) < radius) fs += 1;
          }
        }
        const resId = r1.getId();
        const chainId = (r1.getParent() as { getId(): unknown }).getId();
        map.set([chainId, resId], fs);
        list.push([r1, fs]);
        keys.push([chainId, resId]);
        r1.xtra["EXP_CN"] = fs;
      }
    }
    super(map, keys, list);
  }
}
