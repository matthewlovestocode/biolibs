/**
 * Chopping a structure up: Biopython's `Bio.PDB.Dice`.
 *
 * One stretch of one chain, written out on its own — the protein without its water, its ligands, its
 * hydrogens or its other chains. This is what `Bio.PDB.extract()` is built on.
 */

import { warn } from "@biolibs/core";
import { PDBIO } from "./pdbio.js";
import { Select, type StructureLike } from "./structure-io.js";
import type { ResidueId } from "./residue.js";

/** Hydrogens as the PDB names them: `H`, `1HB`, `HG21`, and so on. */
const HYDROGEN = /^[123 ]*H.*/s;

/**
 * Accept only the residues of one chain between two sequence numbers.
 *
 * Hydrogens, waters and ligands are dropped with them, and only one model is kept.
 */
export class ChainSelector extends Select {
  /**
   * @param chainId - The chain to keep.
   * @param start - The first sequence number to keep.
   * @param end - The last one.
   * @param modelId - Which model to keep (the first by default).
   */
  constructor(public chainId: string, public start: number, public end: number, public modelId: number = 0) {
    super();
  }

  /** @param model - A model. @returns 1 for the wanted model, 0 for any other. */
  override acceptModel(model: { getId(): unknown }): number {
    return model.getId() === this.modelId ? 1 : 0;
  }

  /** @param chain - A chain. @returns 1 for the wanted chain, 0 for any other. */
  override acceptChain(chain: { getId(): unknown }): number {
    return chain.getId() === this.chainId ? 1 : 0;
  }

  /**
   * @param residue - A residue.
   * @returns 1 when it is a standard residue inside the range, 0 otherwise.
   *   A residue with an insertion code is still kept, with a warning, because its sequence number alone
   *   cannot say where in the range it falls.
   */
  override acceptResidue(residue: { getId(): unknown }): number {
    const [hetatmFlag, resseq, icode] = residue.getId() as ResidueId;
    if (hetatmFlag !== " ") return 0; // skip HETATMs
    if (icode !== " ") warn(`WARNING: Icode ${icode} at position ${resseq}`, "BiopythonWarning");
    return this.start <= resseq && resseq <= this.end ? 1 : 0;
  }

  /** @param atom - An atom. @returns 0 for a hydrogen, 1 for anything else. */
  override acceptAtom(atom: { getId(): unknown }): number {
    return HYDROGEN.test(atom.getId() as string) ? 0 : 1;
  }
}

/**
 * Write out one stretch of one chain.
 *
 * Upstream saves to a file name; nothing here touches a file system, so the text is returned instead and
 * the `filename` argument is gone with it.
 *
 * @param structure - The structure to cut from.
 * @param chainId - The chain to keep.
 * @param start - The first sequence number to keep.
 * @param end - The last one.
 * @returns The PDB text of that stretch.
 *
 * @example
 * ```ts
 * extract(structure, "A", 10, 20);    // Python: extract(structure, "A", 10, 20, "out.pdb")
 * ```
 */
export function extract(structure: StructureLike, chainId: string, start: number,
                        end: number): string {
  const sel = new ChainSelector(chainId, start, end);
  const io = new PDBIO();
  io.setStructure(structure);
  return io.save(sel);
}
