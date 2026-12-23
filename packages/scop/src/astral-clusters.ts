/**
 * ASTRAL's non-redundant subsets: which file holds the clustering at a given percentage identity or
 * E-value, and reading a list of SCOP identifiers back into domains. `Bio.SCOP.Astral`'s own methods.
 */
import { IndexError, RuntimeError } from "@biolibs/core";
import { astralEvToFile, astralEvToSql } from "./tables.js";
import { getAstralDomainsFromSQL } from "./astral-sql.js";
import { joinPath, openFile } from "./files.js";
import { splitLines } from "./lines.js";
import type { Astral } from "./astral.js";
import type { Domain } from "./domain.js";

/**
 * The domains left when ASTRAL clusters at an E-value.
 *
 * @param astral - The database to read from. @param id - The E-value, one of {@link astralEvs}.
 * @returns Those domains, looked up in the hierarchy; a domain the hierarchy does not hold is `null`.
 * @throws {@link RuntimeError} if there is no directory and no database to read the clustering from.
 */
export function domainsClusteredByEv(astral: Astral, id: number): (Domain | null)[] {
  if (!astral.evDatasets.has(id)) {
    if (astral.dbHandle) {
      astral.evDatasets.set(id, astral.getAstralDomainsFromSQL(astralEvToSql.get(id)!));
    } else {
      if (!astral.scopseqPath) throw new RuntimeError("No scopseq directory specified");

      const filePrefix = "astral-scopdom-seqres-sel-gs";
      const filename = joinPath(astral.scopseqPath, `${filePrefix}-e100m-${astralEvToFile.get(id)}-${astral.version}.id`);
      astral.evDatasets.set(id, astral.getAstralDomainsFromFile(filename));
    }
  }
  return astral.evDatasets.get(id)!;
}

/**
 * The domains left when ASTRAL clusters at a percentage sequence identity.
 *
 * @param astral - The database to read from. @param id - The percentage, one of {@link astralBibIds}.
 * @returns Those domains, looked up in the hierarchy.
 * @throws {@link RuntimeError} if there is no directory and no database to read the clustering from.
 */
export function domainsClusteredById(astral: Astral, id: number): (Domain | null)[] {
  if (!astral.idDatasets.has(id)) {
    if (astral.dbHandle) {
      astral.idDatasets.set(id, astral.getAstralDomainsFromSQL(`id${id}`));
    } else {
      if (!astral.scopseqPath) throw new RuntimeError("No scopseq directory specified");

      const filePrefix = "astral-scopdom-seqres-sel-gs";
      astral.idDatasets.set(id, astral.getAstralDomainsFromFile(joinPath(astral.scopseqPath, `${filePrefix}-bib-${id}-${astral.version}.id`)));
    }
  }
  return astral.idDatasets.get(id)!;
}

/**
 * Read a list of SCOP identifiers and look each one up in the hierarchy.
 *
 * @param astral - The database to read from. @param filename - The path of the list inside the directory this ASTRAL was given.
 * @param fileText - The list's text, in place of a path, as Biopython takes an open handle.
 * @returns The domains, skipping any line that does not begin with `d`.
 * @throws {@link RuntimeError} if neither is given.
 */
export function getAstralDomainsFromFile(astral: Astral, filename?: string | null, fileText?: string | null): (Domain | null)[] {
  if (fileText === undefined && (filename === undefined || filename === null)) {
    throw new RuntimeError("You must provide a filename or handle");
  }
  const text = fileText ?? openFile(astral.files, filename!);
  const doms: string[] = [];
  for (const line of splitLines(text)) doms.push(line.replace(/\s+$/u, ""));
  // Biopython tests `a[0] == "d"`, which raises on a line that is blank once stripped rather than
  // skipping it.
  for (const a of doms) if (a === "") throw new IndexError("string index out of range");
  return doms.filter((a) => a[0] === "d").map((x) => astral.scop.getDomainBySid(x));
}
