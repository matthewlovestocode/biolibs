/** PROSITE, the database of protein domains, families and sites: Biopython's `Bio.ExPASy.Prosite`. */

import { IndexError, pyInt, pyLstrip, pyRepr, pyRstrip, pySplit, pyStrip, ValueError } from "@biolibs/core";
import { from, PyException, rstripSemi, TextHandle, unpack, upTo } from "./py.js";

/** A count of hits and of the sequences they fall in; both `null` until an `NR` line gives them. */
export type HitCount = [hits: number | null, sequences: number | null];

/** A Swiss-Prot entry named on a `DR` line: `[accession, name]`. */
export type SwissProtRef = [accession: string, name: string];

/**
 * One PROSITE entry: Biopython's `Bio.ExPASy.Prosite.Record`.
 *
 * The comment qualifiers that Biopython sets only when the file gives them — `ccMatrixType`, `ccScalingDb`,
 * `ccAuthor`, `ccFtKey`, `ccFtDesc`, `ccVersion` — are `undefined` here until then.
 */
export class Record {
  /** The entry's name, such as `"ADH_ZINC"`. */
  name = "";
  /** The kind of entry: `"PATTERN"`, `"MATRIX"` or `"RULE"`. */
  type = "";
  /** The accession, such as `"PS00059"`. */
  accession = "";
  /** When the entry was created: `MMM-YYYY` before 2017, `DD-MMM-YYYY` since. */
  created = "";
  /** When the primary data was last updated. */
  dataUpdate = "";
  /** When anything else was last updated. */
  infoUpdate = "";
  /** The accession of the documentation entry. */
  pdoc = "";
  /** The free-text description. */
  description = "";
  /** The pattern, its lines run together. */
  pattern = "";
  /** The lines of a matrix entry. */
  matrix: string[] = [];
  /** Rule definitions, from `RU` lines. */
  rules: string[] = [];
  /** ProRule accessions, from `PR` lines, split at semicolons. */
  prorules: string[] = [];
  /** Post-processing steps, from `PP` lines, split at semicolons. */
  postprocessing: string[] = [];
  /** The Swiss-Prot release the numerical results are for. */
  nrSpRelease = "";
  /** How many sequences that release held; `""` until an `NR` line gives it. */
  nrSpSeqs: number | "" = "";
  /** All hits in Swiss-Prot. */
  nrTotal: HitCount = [null, null];
  /** True positives. */
  nrPositive: HitCount = [null, null];
  /** Hits that may be positives. */
  nrUnknown: HitCount = [null, null];
  /** False positives. */
  nrFalsePos: HitCount = [null, null];
  /** False negatives. */
  nrFalseNeg: number | null = null;
  /** False negatives that are missed because they are fragments. */
  nrPartial: number | null = null;
  /** The taxonomic range. */
  ccTaxoRange = "";
  /** The most times the pattern repeats in one protein. */
  ccMaxRepeat = "";
  /** Sites of interest: `[position in the pattern, description]`. */
  ccSite: [number, string][] = [];
  /** Whether the entry can be skipped. */
  ccSkipFlag = "";
  /** The kind of matrix, if a comment gave it. */
  ccMatrixType?: string;
  /** The database used for scaling, if a comment gave it. */
  ccScalingDb?: string;
  /** The author, if a comment gave one. */
  ccAuthor?: string;
  /** The feature key, if a comment gave it. */
  ccFtKey?: string;
  /** The feature description, if a comment gave it. */
  ccFtDesc?: string;
  /** The version number, if a comment gave it. */
  ccVersion?: string;
  /** Swiss-Prot entries that are true positives. */
  drPositive: SwissProtRef[] = [];
  /** Swiss-Prot entries that are false negatives. */
  drFalseNeg: SwissProtRef[] = [];
  /** Swiss-Prot entries that are false positives. */
  drFalsePos: SwissProtRef[] = [];
  /** Swiss-Prot entries that may match, their region not being available yet. */
  drPotential: SwissProtRef[] = [];
  /** Swiss-Prot entries that could possibly belong. */
  drUnknown: SwissProtRef[] = [];
  /** PDB entries, from `3D` lines. */
  pdbStructs: string[] = [];
}

/** Python's `s.rsplit(" ", n)[0]`: the text before the last `n` spaces, or all of it if there are fewer. */
function beforeLastSpaces(s: string, n: number): string {
  let end = s.length;
  for (let i = 0; i < n; i += 1) {
    const at = s.lastIndexOf(" ", end - 1);
    if (at === -1 || end === 0) break;
    end = at;
  }
  return s.slice(0, end);
}

/**
 * The entry a line belongs to.
 *
 * @throws TypeError if the line came before any `ID` line; Python fails setting an attribute of `None`.
 */
function started(record: Record | null): Record {
  if (record === null) throw new TypeError("'NoneType' object has no attribute");
  return record;
}

/** One qualifier of an `NR` or `CC` line, `/NAME=value`, split at its `=` with leading space dropped. */
function qualifier(col: string): [string, string] {
  const [qual, data] = unpack(col.split("=").map(pyLstrip), 2, true);
  return [qual!, data!];
}

/** A `DT` line: the three dates, each followed by what it is the date of. */
function readDates(record: Record | null, value: string, line: string): void {
  const dates = value.replace(/\.+$/, "").split("; ");
  const part = (i: number): string => {
    if (i >= dates.length) throw new IndexError("list index out of range");
    return dates[i]!;
  };
  const bad = new ValueError(`I don't understand date line\n${line}`);
  if (!part(0).endsWith(" (CREATED)") && !part(0).endsWith(" CREATED")) throw bad;
  started(record).created = beforeLastSpaces(part(0), 1);
  if (!part(1).endsWith(" (DATA UPDATE)") && !part(1).endsWith(" DATA UPDATE")) throw bad;
  started(record).dataUpdate = beforeLastSpaces(part(1), 2);
  if (!part(2).endsWith(" (INFO UPDATE)") && !part(2).endsWith(" INFO UPDATE")) throw bad;
  started(record).infoUpdate = beforeLastSpaces(part(2), 2);
}

/** An `NR` line: the numerical results of scanning a Swiss-Prot release. */
function readNumbers(record: Record | null, value: string, line: string): void {
  for (const col of value.split(";")) {
    if (col === "") continue;
    const [qual, data] = qualifier(col);
    if (qual === "/RELEASE") {
      const [release, seqs] = unpack(data.split(","), 2);
      started(record).nrSpRelease = release!;
      started(record).nrSpSeqs = pyInt(seqs!);
    } else if (qual === "/FALSE_NEG") {
      const n = pyInt(data);
      started(record).nrFalseNeg = n;
    } else if (qual === "/PARTIAL") {
      const n = pyInt(data);
      started(record).nrPartial = n;
    } else if (qual === "/TOTAL" || qual === "/POSITIVE" || qual === "/UNKNOWN" || qual === "/FALSE_POS") {
      const m = /^(\p{Nd}+)\((\p{Nd}+)\)/u.exec(data);
      if (m === null) throw new PyException(`Broken data ${data} in comment line\n${pyRepr(line)}`);
      const hits: HitCount = [pyInt(m[1]!), pyInt(m[2]!)];
      if (qual === "/TOTAL") started(record).nrTotal = hits;
      else if (qual === "/POSITIVE") started(record).nrPositive = hits;
      else if (qual === "/UNKNOWN") started(record).nrUnknown = hits;
      else started(record).nrFalsePos = hits;
    } else {
      throw new ValueError(`Unknown qual ${qual} in comment line\n${pyRepr(line)}`);
    }
  }
}

/** A `CC` line: qualifiers such as `/TAXO-RANGE=A?EP?; /MAX-REPEAT=1;`. */
function readComment(record: Record | null, value: string, line: string): void {
  for (const col of value.split(";")) {
    // One release has a comment that is a sentence and not a qualifier; and an author list can be split by
    // a semicolon, leaving a piece with no `=`. Both are dropped.
    if (col === "" || upTo(col, 17) === "Automatic scaling") continue;
    if (!col.includes("=")) continue;
    const [qual, data] = qualifier(col);
    if (qual === "/TAXO-RANGE") started(record).ccTaxoRange = data;
    else if (qual === "/MAX-REPEAT") started(record).ccMaxRepeat = data;
    else if (qual === "/SITE") {
      const [pos, desc] = unpack(data.split(","), 2);
      const sites = started(record).ccSite;
      sites.push([pyInt(pos!), desc!]);
    } else if (qual === "/SKIP-FLAG") started(record).ccSkipFlag = data;
    else if (qual === "/MATRIX_TYPE") started(record).ccMatrixType = data;
    else if (qual === "/SCALING_DB") started(record).ccScalingDb = data;
    else if (qual === "/AUTHOR") started(record).ccAuthor = data;
    else if (qual === "/FT_KEY") started(record).ccFtKey = data;
    else if (qual === "/FT_DESC") started(record).ccFtDesc = data;
    else if (qual === "/VERSION") started(record).ccVersion = data;
    else throw new ValueError(`Unknown qual ${qual} in comment line\n${pyRepr(line)}`);
  }
}

/** A `DR` line: Swiss-Prot entries, each `accession, name, flag;`. */
function readReferences(record: Record | null, value: string): void {
  for (const ref of value.split(";")) {
    if (ref === "") continue;
    const [acc, name, type] = unpack(ref.split(",").map(pyStrip), 3, true);
    const pair: SwissProtRef = [acc!, name!];
    if (type === "T") started(record).drPositive.push(pair);
    else if (type === "F") started(record).drFalsePos.push(pair);
    else if (type === "N") started(record).drFalseNeg.push(pair);
    else if (type === "P") started(record).drPotential.push(pair);
    else if (type === "?") started(record).drUnknown.push(pair);
    else throw new ValueError(`I don't understand type flag ${type}`);
  }
}

/**
 * Read one entry, up to and including its `//`.
 *
 * @returns The entry, or `null` if the file ended first — including part-way through an entry, which
 * Biopython drops without complaint.
 */
function readOne(handle: TextHandle): Record | null {
  let record: Record | null = null;
  for (const line of handle) {
    const keyword = upTo(line, 2);
    const value = pyRstrip(from(line, 5));
    if (keyword === "ID") {
      record = new Record();
      const cols = value.split("; ");
      if (cols.length !== 2) throw new ValueError(`I don't understand identification line\n${line}`);
      record.name = cols[0]!;
      record.type = cols[1]!.replace(/\.+$/, "");
    } else if (keyword === "AC") started(record).accession = rstripSemi(value);
    else if (keyword === "DT") readDates(record, value, line);
    else if (keyword === "DE") started(record).description = value;
    else if (keyword === "PA") started(record).pattern += value;
    else if (keyword === "MA") started(record).matrix.push(value);
    else if (keyword === "PP") started(record).postprocessing.push(...value.split(";"));
    else if (keyword === "RU") started(record).rules.push(value);
    else if (keyword === "NR") readNumbers(record, value, line);
    else if (keyword === "CC") readComment(record, value, line);
    else if (keyword === "DR") readReferences(record, value);
    else if (keyword === "3D") {
      for (const id of pySplit(value)) started(record).pdbStructs.push(rstripSemi(id));
    } else if (keyword === "PR") {
      const rules = value.split(";");
      started(record).prorules.push(...rules);
    } else if (keyword === "DO") started(record).pdoc = rstripSemi(value);
    else if (keyword === "//") {
      // With no entry started, this closes the copyright notice.
      if (record !== null) return record;
    } else {
      throw new ValueError(`Unknown keyword ${keyword} found`);
    }
  }
  return null;
}

/**
 * Read every entry of a PROSITE file: Biopython's `Bio.ExPASy.Prosite.parse`.
 *
 * @param text - The file's contents.
 * @returns The entries, lazily. An entry the file ends in the middle of is not given.
 * @throws {@link ValueError} if a line has a code or a qualifier the format does not have, or is not laid out
 * as its code requires; Biopython's messages quote the line.
 * @throws {@link PyException} if a hit count on an `NR` line is not `hits(sequences)`.
 * @throws {@link IndexError} if a `DT` line has fewer than three dates.
 * @throws TypeError if a line other than `ID` or a comment comes before the first entry.
 * @example
 * ```ts
 * for (const record of parse(text)) console.log(record.accession, record.name, record.pattern);
 * ```
 */
export function* parse(text: string): Generator<Record> {
  const handle = new TextHandle(text);
  for (let record = readOne(handle); record !== null; record = readOne(handle)) yield record;
}

/**
 * Read a PROSITE file that holds exactly one entry: Biopython's `Bio.ExPASy.Prosite.read`.
 *
 * @param text - The file's contents.
 * @returns The entry, or `null` if the file has no complete entry — Biopython returns `None` here.
 * @throws {@link ValueError} ("More than one Prosite record found") if anything follows the entry's `//`.
 * @throws As {@link parse} for a malformed entry.
 */
export function read(text: string): Record | null {
  const handle = new TextHandle(text);
  const record = readOne(handle);
  if (handle.read() !== "") throw new ValueError("More than one Prosite record found");
  return record;
}
