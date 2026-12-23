/**
 * Pulling a domain's coordinates out of a PDB file, with a sequence map to say which residues those
 * are. `Bio.SCOP.Raf.SeqMap.getAtoms` in Biopython, which notes that it predates its PDB parser.
 */
import { RuntimeError } from "@biolibs/core";
import { proteinLetters3to1Extended } from "@biolibs/pdb";
import { splitLines } from "../lines.js";
import type { Res, SeqMap } from "./seq-map.js";
import type { WriteHandle } from "../handles.js";

/**
 * Copy out of a PDB file every ATOM and HETATM record for a residue of a sequence map.
 *
 * The file is scanned once; a record is written out when its chain id, residue id and residue type all
 * match a residue of the map. This is how the coordinates of a domain are pulled out of a PDB entry.
 *
 * @param seqMap - The residues to look for. @param pdbText - The PDB file's text.
 * @param outHandle - Where the records are written: anything with a `write(text)` method.
 * @throws {@link RuntimeError} if any residue of the map had no matching record.
 */
export function getAtoms(seqMap: SeqMap, pdbText: string, outHandle: WriteHandle): void {
  // The set of residues that I have to find records for.
  const resSet = new Map<string, Res>();
  for (const r of seqMap.res) {
    if (r.atom === "X") continue; // Unknown residue type
    const chainid = r.chainid === "_" ? " " : r.chainid;
    resSet.set(`${chainid}\u0000${r.resid}`, r);
  }

  const resFound = new Set<string>();
  for (const line of splitLines(pdbText)) {
    if (!line.startsWith("ATOM  ") && !line.startsWith("HETATM")) continue;
    const chainid = line.slice(21, 22);
    const resid = line.slice(22, 27).trim();
    const key = `${chainid}\u0000${resid}`;
    const res = resSet.get(key);
    if (res === undefined) continue;
    const resName = line.slice(17, 20);
    if (Object.hasOwn(proteinLetters3to1Extended, resName) && proteinLetters3to1Extended[resName] === res.atom) {
      outHandle.write(line);
      resFound.add(key);
    }
  }

  if (resSet.size !== resFound.size) {
    throw new RuntimeError(
      "Could not find at least one ATOM or HETATM record for each and every residue in this sequence map.",
    );
  }
}
