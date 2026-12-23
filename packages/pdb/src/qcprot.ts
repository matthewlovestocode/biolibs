/**
 * Superposition by the Quaternion Characteristic Polynomial: Biopython's `Bio.PDB.qcprot`.
 *
 * {@link QCPSuperimposer} answers the same question as {@link Superimposer} — the rotation and translation
 * that put one set of points on another with the least RMSD — but it never forms the rotation by singular
 * value decomposition. Instead the problem is written as a quartic in the largest eigenvalue of a 4x4
 * matrix built from the cross-covariance of the two point sets, that quartic is solved by Newton-Raphson
 * from a starting guess that is already close, and the rotation is read off the eigenvector. The RMSD falls
 * out of the eigenvalue alone, so a caller that only wants the number never pays for the matrix.
 *
 * Algorithm and original C code: Theobald DL, "Rapid calculation of RMSDs using a quaternion-based
 * characteristic polynomial", Acta Crystallogr A. 2005 Jul;61(Pt 4):478-80.
 */

import { ValueError } from "@biolibs/core";
import { PDBException } from "./exceptions.js";
import type { Matrix } from "./vectors.js";
import type { CoordAtom } from "./superimposer.js";

/** A set of points as rows of three coordinates. */
export type Coords = readonly (readonly number[])[];

/** How many Newton-Raphson iterations to run; the original C code writes 50, which is kept. */
const NR_IT = 50;
/** Convergence criterion for the eigenvalue, and the nudge that keeps the step from dividing by zero. */
const EVALPREC = 1e-11;
/** Below this, a column of the eigenvector matrix counts as degenerate and the next one is tried. */
const EVECPREC = 1e-6;

/** `np.dot(a.T, b)` for two Nx3 point sets: the 3x3 cross-covariance. */
function crossCovariance(a: Coords, b: Coords): number[][] {
  const out = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      let sum = 0;
      for (let i = 0; i < a.length; i++) sum += a[i]![row]! * b[i]![col]!;
      out[row]![col] = sum;
    }
  }
  return out;
}

/** `np.trace(np.dot(x, x.T))`: the sum of every coordinate squared. */
function innerProduct(x: Coords): number {
  let sum = 0;
  for (const row of x) for (const v of row) sum += v * v;
  return sum;
}

/**
 * The QCP calculation itself.
 *
 * Both coordinate sets must already be centred on the origin and have shape Nx3. The variable names follow
 * the C implementation, and so does the order the terms of the polynomial are summed in, since the answer's
 * last bits depend on it.
 *
 * @param coords1 - The reference points (the original code's mobile set, swapped here as upstream swaps it).
 * @param coords2 - The moving points.
 * @param natoms - How many points there are, which only the RMSD uses.
 * @returns `[rmsd, rotation, quaternion]`. The rotation right-multiplies a row vector.
 */
export function qcp(coords1: Coords, coords2: Coords, natoms: number): [number, Matrix, number[]] {
  const G1 = innerProduct(coords2);
  const G2 = innerProduct(coords1);
  const A = crossCovariance(coords2, coords1); // referred to as M in the original paper
  const E0 = (G1 + G2) * 0.5;

  const [Sxx, Sxy, Sxz] = A[0] as [number, number, number];
  const [Syx, Syy, Syz] = A[1] as [number, number, number];
  const [Szx, Szy, Szz] = A[2] as [number, number, number];

  const Sxx2 = Sxx * Sxx, Syy2 = Syy * Syy, Szz2 = Szz * Szz;
  const Sxy2 = Sxy * Sxy, Syz2 = Syz * Syz, Sxz2 = Sxz * Sxz;
  const Syx2 = Syx * Syx, Szy2 = Szy * Szy, Szx2 = Szx * Szx;

  const SyzSzymSyySzz2 = 2.0 * (Syz * Szy - Syy * Szz);
  const Sxx2Syy2Szz2Syz2Szy2 = Syy2 + Szz2 - Sxx2 + Syz2 + Szy2;

  const C2 = -2.0 * (Sxx2 + Syy2 + Szz2 + Sxy2 + Syx2 + Sxz2 + Szx2 + Syz2 + Szy2);
  const C1 = 8.0 * (Sxx * Syz * Szy + Syy * Szx * Sxz + Szz * Sxy * Syx
                    - Sxx * Syy * Szz - Syz * Szx * Sxy - Szy * Syx * Sxz);

  const SxzpSzx = Sxz + Szx, SyzpSzy = Syz + Szy, SxypSyx = Sxy + Syx;
  const SyzmSzy = Syz - Szy, SxzmSzx = Sxz - Szx, SxymSyx = Sxy - Syx;
  const SxxpSyy = Sxx + Syy, SxxmSyy = Sxx - Syy;
  const Sxy2Sxz2Syx2Szx2 = Sxy2 + Sxz2 - Syx2 - Szx2;

  const negSxzpSzx = -SxzpSzx, negSxzmSzx = -SxzmSzx, negSxymSyx = -SxymSyx;
  const SxxpSyy_p_Szz = SxxpSyy + Szz;

  const C0 = Sxy2Sxz2Syx2Szx2 * Sxy2Sxz2Syx2Szx2
    + (Sxx2Syy2Szz2Syz2Szy2 + SyzSzymSyySzz2) * (Sxx2Syy2Szz2Syz2Szy2 - SyzSzymSyySzz2)
    + (negSxzpSzx * SyzmSzy + SxymSyx * (SxxmSyy - Szz)) * (negSxzmSzx * SyzpSzy + SxymSyx * (SxxmSyy + Szz))
    + (negSxzpSzx * SyzpSzy - SxypSyx * (SxxpSyy - Szz)) * (negSxzmSzx * SyzmSzy - SxypSyx * SxxpSyy_p_Szz)
    + (SxypSyx * SyzpSzy + SxzpSzx * (SxxmSyy + Szz)) * (negSxymSyx * SyzmSzy + SxzpSzx * SxxpSyy_p_Szz)
    + (SxypSyx * SyzmSzy + SxzmSzx * (SxxmSyy - Szz)) * (negSxymSyx * SyzpSzy + SxzmSzx * (SxxpSyy - Szz));

  // Largest root of f(x) = x**4 + C2 x**2 + C1 x + C0, by Newton-Raphson from E0, which is already close.
  let mxEigenV = E0;
  let converged = false;
  for (let it = 0; it < NR_IT; it++) {
    const oldg = mxEigenV;
    const x2 = mxEigenV * mxEigenV;
    const b = (x2 + C2) * mxEigenV;
    const a = b + C1;
    const f = a * mxEigenV + C0;
    const fPrime = 2.0 * x2 * mxEigenV + b + a;
    const delta = f / (fPrime + EVALPREC); // the nudge avoids a division by zero
    mxEigenV = Math.abs(mxEigenV - delta);
    if (Math.abs(mxEigenV - oldg) < EVALPREC * mxEigenV) { converged = true; break; }
  }
  // Upstream prints this rather than warning, and so do we: it is information about the arithmetic, not
  // about the structures, and a caller that captures stdout sees the same line.
  if (!converged) console.log(`Newton-Rhapson did not converge after ${NR_IT} iterations`);

  // The original code can refuse an RMSD below a floor; the default floor is -1, so upstream drops the check.
  const rmsd = Math.sqrt((2.0 * Math.abs(E0 - mxEigenV)) / natoms);

  const a11 = SxxpSyy + Szz - mxEigenV, a12 = SyzmSzy, a13 = negSxzmSzx, a14 = SxymSyx;
  const a21 = SyzmSzy, a22 = SxxmSyy - Szz - mxEigenV, a23 = SxypSyx, a24 = SxzpSzx;
  const a31 = a13, a32 = a23, a33 = Syy - Sxx - Szz - mxEigenV, a34 = SyzpSzy;
  const a41 = a14, a42 = a24, a43 = a34, a44 = Szz - SxxpSyy - mxEigenV;
  const a3344_4334 = a33 * a44 - a43 * a34;
  const a3244_4234 = a32 * a44 - a42 * a34;
  const a3243_4233 = a32 * a43 - a42 * a33;
  const a3143_4133 = a31 * a43 - a41 * a33;
  const a3144_4134 = a31 * a44 - a41 * a34;
  const a3142_4132 = a31 * a42 - a41 * a32;
  let q1 = a22 * a3344_4334 - a23 * a3244_4234 + a24 * a3243_4233;
  let q2 = -a21 * a3344_4334 + a23 * a3144_4134 - a24 * a3143_4133;
  let q3 = a21 * a3244_4234 - a22 * a3144_4134 + a24 * a3142_4132;
  let q4 = -a21 * a3243_4233 + a22 * a3143_4133 - a23 * a3142_4132;
  let qsqr = q1 * q1 + q2 * q2 + q3 * q3 + q4 * q4;

  // Each column of the adjugate is an eigenvector; a column that came out too small is degenerate, so the
  // next is tried, and if all four are degenerate the rotation is the identity.
  if (qsqr < EVECPREC) {
    q1 = a12 * a3344_4334 - a13 * a3244_4234 + a14 * a3243_4233;
    q2 = -a11 * a3344_4334 + a13 * a3144_4134 - a14 * a3143_4133;
    q3 = a11 * a3244_4234 - a12 * a3144_4134 + a14 * a3142_4132;
    q4 = -a11 * a3243_4233 + a12 * a3143_4133 - a13 * a3142_4132;
    qsqr = q1 * q1 + q2 * q2 + q3 * q3 + q4 * q4;

    if (qsqr < EVECPREC) {
      const a1324_1423 = a13 * a24 - a14 * a23;
      const a1224_1422 = a12 * a24 - a14 * a22;
      const a1223_1322 = a12 * a23 - a13 * a22;
      const a1124_1421 = a11 * a24 - a14 * a21;
      const a1123_1321 = a11 * a23 - a13 * a21;
      const a1122_1221 = a11 * a22 - a12 * a21;

      q1 = a42 * a1324_1423 - a43 * a1224_1422 + a44 * a1223_1322;
      q2 = -a41 * a1324_1423 + a43 * a1124_1421 - a44 * a1123_1321;
      q3 = a41 * a1224_1422 - a42 * a1124_1421 + a44 * a1122_1221;
      q4 = -a41 * a1223_1322 + a42 * a1123_1321 - a43 * a1122_1221;
      qsqr = q1 * q1 + q2 * q2 + q3 * q3 + q4 * q4;

      if (qsqr < EVECPREC) {
        q1 = a32 * a1324_1423 - a33 * a1224_1422 + a34 * a1223_1322;
        q2 = -a31 * a1324_1423 + a33 * a1124_1421 - a34 * a1123_1321;
        q3 = a31 * a1224_1422 - a32 * a1124_1421 + a34 * a1122_1221;
        q4 = -a31 * a1223_1322 + a32 * a1123_1321 - a33 * a1122_1221;
        qsqr = q1 * q1 + q2 * q2 + q3 * q3 + q4 * q4;

        if (qsqr < EVECPREC) {
          const rot: Matrix = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
          return [rmsd, rot, [q1, q2, q3, q4]];
        }
      }
    }
  }

  const normq = Math.sqrt(qsqr);
  q1 /= normq; q2 /= normq; q3 /= normq; q4 /= normq;

  const a2 = q1 * q1, x2 = q2 * q2, y2 = q3 * q3, z2 = q4 * q4;
  const xy = q2 * q3, az = q1 * q4, zx = q4 * q2;
  const ay = q1 * q3, yz = q3 * q4, ax = q1 * q2;

  const rot: Matrix = [
    [a2 + x2 - y2 - z2, 2 * (xy + az), 2 * (zx - ay)],
    [2 * (xy - az), a2 - x2 + y2 - z2, 2 * (yz + ax)],
    [2 * (zx + ay), 2 * (yz - ax), a2 - x2 - y2 + z2],
  ];
  return [rmsd, rot, [q1, q2, q3, q4]];
}

/**
 * Put one set of points on another with the least RMSD, by the quaternion characteristic polynomial.
 *
 * @example
 * ```ts
 * const sup = new QCPSuperimposer();
 * sup.setAtoms(fixedAtoms, movingAtoms);
 * sup.rms;                       // the RMSD after superposition
 * sup.apply(movingAtoms);        // move them onto the fixed ones
 * ```
 */
export class QCPSuperimposer {
  /** The points the others are put on. */
  referenceCoords: Coords | null = null;
  /** The points that are moved. */
  coords: Coords | null = null;
  /** The moved points, once {@link QCPSuperimposer.getTransformed} has been asked for them. */
  transformedCoords: number[][] | null = null;
  /** The rotation, which right-multiplies a row vector. */
  rot: Matrix | null = null;
  /** The translation. */
  tran: number[] | null = null;
  /** The RMSD after superposition. */
  rms: number | null = null;
  /** The RMSD before it. */
  initRms: number | null = null;
  /** The rotation and translation together, set by {@link QCPSuperimposer.setAtoms} only. */
  rotran?: [Matrix, number[]];
  /** How many points there are. */
  private natoms = 0;

  constructor() {
    this.resetProperties();
  }

  /** Forget everything from a previous run, so two runs cannot be mixed up. */
  private resetProperties(): void {
    this.referenceCoords = null;
    this.coords = null;
    this.transformedCoords = null;
    this.rot = null;
    this.tran = null;
    this.rms = null;
    this.initRms = null;
  }

  /**
   * Superimpose two lists of atoms, taking the coordinates from them.
   *
   * @param fixed - The atoms that stay put.
   * @param moving - The atoms to be moved onto them, one for each.
   * @throws Error (AssertionError) when the two lists differ in length.
   */
  setAtoms(fixed: CoordAtom[], moving: CoordAtom[]): void {
    if (fixed.length !== moving.length) {
      throw Object.assign(new Error("Fixed and moving atom lists differ in size"), { name: "AssertionError" });
    }
    const fixCoord = fixed.map((a) => Array.from(a.getCoord()));
    const movCoord = moving.map((a) => Array.from(a.getCoord()));
    this.set(fixCoord, movCoord);
    this.run();
    this.rms = this.getRms();
    this.rotran = this.getRotran();
  }

  /**
   * Move a set of atoms by the rotation and translation that were found.
   *
   * @param atomList - The atoms to move, in place.
   * @throws TypeError (Python's AttributeError) when the superposition was driven through
   *   {@link QCPSuperimposer.set} and {@link QCPSuperimposer.run}, which (as upstream) never set the pair
   *   this method reads. Upstream also guards against that pair being `None` with a `PDBException`, but
   *   nothing ever sets it to `None`, so that guard cannot fire in either library.
   */
  apply(atomList: CoordAtom[]): void {
    // Python raises AttributeError here, which a port answers with JavaScript's own TypeError.
    if (this.rotran === undefined) throw new TypeError("'QCPSuperimposer' object has no attribute 'rotran'");
    const [rot, tran] = this.rotran;
    for (const atom of atomList) atom.transform(rot, tran);
  }

  /**
   * Set the coordinates to superimpose, without taking them from atoms.
   *
   * @param referenceCoords - An Nx3 array of the points to put the others on.
   * @param coords - An Nx3 array of the points to move.
   * @throws PDBException when the two differ in shape or are not three-dimensional, and ValueError for an
   *   empty or ragged array, which NumPy would not read as two-dimensional at all.
   */
  set(referenceCoords: Coords, coords: Coords): void {
    this.resetProperties();
    this.referenceCoords = referenceCoords;
    this.coords = coords;
    const width = (rows: Coords): number => {
      // Neither an empty array nor a ragged one is two-dimensional to NumPy, so unpacking the shape into a
      // count and a width is what fails first, before any of the checks below.
      if (rows.length === 0 || new Set(rows.map((r) => r.length)).size > 1) {
        throw new ValueError("not enough values to unpack (expected 2, got 1)");
      }
      return rows[0]!.length;
    };
    const nDim = width(coords);
    this.natoms = coords.length;
    if (referenceCoords.length !== coords.length || width(referenceCoords) !== nDim) {
      throw new PDBException("Coordinates must have the same dimensions.");
    }
    if (nDim !== 3) throw new PDBException("Coordinates must be Nx3 arrays.");
  }

  /**
   * Superimpose the coordinate sets that were given.
   *
   * @throws PDBException when no coordinates have been set.
   */
  run(): void {
    if (this.coords === null || this.referenceCoords === null) throw new PDBException("No coordinates set.");
    const centre = (rows: Coords): [number[][], number[]] => {
      const com = [0, 1, 2].map((k) => rows.reduce((s, r) => s + r[k]!, 0) / rows.length);
      return [rows.map((r) => r.map((v, k) => v - com[k]!)), com];
    };
    const [coords, comCoords] = centre(this.coords);
    const [coordsRef, comRef] = centre(this.referenceCoords);
    const [rms, rot] = qcp(coordsRef, coords, this.natoms);
    this.rms = rms;
    this.rot = rot;
    // com_ref - np.dot(com_coords, rot): a row vector times the matrix.
    this.tran = comRef.map((v, j) => v - [0, 1, 2].reduce((s, i) => s + comCoords[i]! * rot[i]![j]!, 0));
  }

  /**
   * @returns The moved coordinates.
   * @throws PDBException when no coordinates are set or nothing is superimposed yet.
   */
  getTransformed(): number[][] {
    if (this.coords === null || this.referenceCoords === null) throw new PDBException("No coordinates set.");
    if (this.rot === null) throw new PDBException("Nothing is superimposed yet.");
    const rot = this.rot, tran = this.tran as number[];
    this.transformedCoords = this.coords.map((row) => [0, 1, 2].map((j) => [0, 1, 2].reduce((s, i) => s + row[i]! * rot[i]![j]!, 0) + tran[j]!));
    return this.transformedCoords;
  }

  /**
   * @returns The rotation (right-multiplying) and the translation.
   * @throws PDBException when nothing is superimposed yet.
   */
  getRotran(): [Matrix, number[]] {
    if (this.rot === null) throw new PDBException("Nothing is superimposed yet.");
    return [this.rot, this.tran as number[]];
  }

  /**
   * @returns The RMSD of the untransformed coordinates.
   * @throws PDBException when no coordinates are set yet.
   */
  getInitRms(): number {
    if (this.coords === null) throw new PDBException("No coordinates set yet.");
    if (this.initRms === null) {
      const ref = this.referenceCoords as Coords;
      let total = 0;
      for (let i = 0; i < this.coords.length; i++) {
        let row = 0;
        for (let k = 0; k < 3; k++) { const d = this.coords[i]![k]! - ref[i]![k]!; row += d * d; }
        total += row / this.natoms;
      }
      this.initRms = Math.sqrt(total);
    }
    return this.initRms;
  }

  /**
   * @returns The RMSD after superposition.
   * @throws PDBException when nothing is superimposed yet.
   */
  getRms(): number {
    if (this.rms === null) throw new PDBException("Nothing superimposed yet.");
    return this.rms;
  }
}
