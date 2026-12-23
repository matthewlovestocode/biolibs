/**
 * @packageDocumentation
 * ASTRAL RAF (Rapid Access Format) sequence maps, ported from `Bio.SCOP.Raf`.
 *
 * A RAF record records, for one PDB chain, how the SEQRES sequence -- the molecule that went into the
 * experiment -- lines up with the ATOM records, the atoms that were actually seen. Each residue gets
 * seven characters: a five-character residue id, the one-letter code from the ATOM records, and the
 * one-letter code from SEQRES.
 *
 * Residues are referenced by residue id: a PDB sequence number of up to four digits with an optional
 * insertion code, e.g. `"1"`, `"10A"`, `"1010b"`, `"-1"`.
 *
 * - `seq-map.ts`: `SeqMap` and `Res`, one record and one residue of it, with `parse` and
 *   `normalizeLetters`
 * - `get-atoms.ts`: `getAtoms`, the ATOM and HETATM records of a map's residues
 * - `seq-map-index.ts`: `SeqMapIndex`, a whole RAF file indexed by PDB id and chain id
 */
export { normalizeLetters, parse, Res, SeqMap } from "./seq-map.js";
export { getAtoms } from "./get-atoms.js";
export { SeqMapIndex } from "./seq-map-index.js";
