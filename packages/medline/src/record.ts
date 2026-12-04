/** `Record`: one Medline citation, keyed by the mnemonics of the file. */

/**
 * One Medline record: Biopython's `Bio.Medline.Record`, a dictionary from the mnemonic at the start of a
 * line (`PMID`, `TI`, `AU`, `MH`, …) to what followed it.
 *
 * A mnemonic that can occur only once in a record — the title, the abstract, the journal, the dates; see
 * `TEXT_KEYS` — maps to a string, its continuation lines joined with spaces. Every other mnemonic maps to a
 * list of strings, one for each time it appeared, whether or not it appeared more than once. Keys are in the
 * order the file first gave them.
 *
 * Some of the mnemonics NCBI uses: `AB` abstract, `AD` affiliation, `AID` article identifier, `AU` author,
 * `FAU` full author, `DP` date of publication, `IP` issue, `JT` journal title, `LA` language, `MH` MeSH
 * terms, `PG` pagination, `PMID` PubMed identifier, `PT` publication type, `SO` source, `TA` journal title
 * abbreviation, `TI` title, `VI` volume.
 *
 * @example
 * ```ts
 * const record = read("PMID- 12230038\nTI  - The Bio* toolkits--a brief\n      overview.\nAU  - Mangalam H\n");
 * record.get("TI");   // "The Bio* toolkits--a brief overview."
 * record.get("AU");   // ["Mangalam H"]
 * ```
 */
export class Record extends Map<string, string | string[]> {}

/**
 * The mnemonics whose value is a single string. A record's lines for one of these are joined with spaces
 * when the record is complete; all others are left as lists.
 */
export const TEXT_KEYS: ReadonlySet<string> = new Set([
  "ID", "PMID", "SO", "RF", "NI", "JC", "TA", "IS", "CY", "TT", "CA", "IP", "VI", "DP", "YR", "PG", "LID", "DA",
  "LR", "OWN", "STAT", "DCOM", "PUBM", "DEP", "PL", "JID", "SB", "PMC", "EDAT", "MHDA", "PST", "AB", "EA", "TI", "JT",
]);
