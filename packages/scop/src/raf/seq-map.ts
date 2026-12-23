/**
 * One ASTRAL RAF (Rapid Access Format) sequence map, ported from `Bio.SCOP.Raf`.
 *
 * A RAF record records, for one PDB chain, how the SEQRES sequence (the molecule that went into the
 * experiment) lines up with the ATOM records (the atoms that were actually seen). Each residue gets
 * seven characters: a five-character residue id, the one-letter code from the ATOM records, and the
 * one-letter code from SEQRES.
 *
 * Residues are referenced by residue id: a PDB sequence number of up to four digits with an optional
 * insertion code, e.g. `"1"`, `"10A"`, `"1010b"`, `"-1"`.
 */
import { KeyError, NotImplementedError, ValueError } from "@biolibs/core";
import { splitLines } from "../lines.js";
import { getAtoms } from "./get-atoms.js";
import type { WriteHandle } from "../handles.js";

/**
 * Turn a RAF one-letter amino acid code into an IUPAC one.
 *
 * @param oneLetterCode - The code as the file has it.
 * @returns The code upper-cased, with `"."` ("unknown") turned into `"X"`.
 * @example
 * ```ts
 * normalizeLetters("a");   // "A"
 * normalizeLetters(".");   // "X"
 * ```
 */
export function normalizeLetters(oneLetterCode: string): string {
  if (oneLetterCode === ".") return "X";
  return oneLetterCode.toUpperCase();
}

/**
 * One residue's mapping from a RAF record.
 *
 * @example
 * ```ts
 * const res = new Res();
 * res.resid = "10A";
 * ```
 */
export class Res {
  /** The chain id, a single character; `_` for a blank chain id. */
  chainid = "";

  /** The residue id: a PDB sequence number with an optional insertion code. */
  resid = "";

  /** The one-letter amino acid code from the ATOM records, or `X` where none was seen. */
  atom = "";

  /** The one-letter amino acid code from the SEQRES records. */
  seqres = "";
}

/** How many characters of a RAF line come before the per-residue fields. */
const HEADER_LEN = 38;

/**
 * An ASTRAL RAF sequence map: the header of one RAF record and its residues.
 *
 * This is a list-like object. {@link index} finds a residue, {@link slice} cuts a fragment out, and
 * {@link extend} glues fragments back together.
 *
 * @example
 * ```ts
 * const seqMap = new SeqMap("101m_ 0.01 123456 100000    1 M M   2 V V");
 * seqMap.pdbid;           // "101m"
 * seqMap.res.length;      // 2
 * seqMap.index("2", "_"); // 1
 * ```
 */
export class SeqMap {
  /** The PDB four-character id. */
  pdbid = "";

  /** The datestamp from the PDB file. */
  pdbDatestamp = "";

  /** The RAF format version, e.g. `"0.01"`. */
  version = "";

  /** The RAF flags; see the ASTRAL release notes. */
  flags = "";

  /** One {@link Res} for each residue of this sequence map, in order. */
  res: Res[] = [];

  /**
   * Read one line of a RAF file.
   *
   * @param line - The line. Omit it for an empty sequence map.
   * @throws {@link ValueError} if the header is short, the version is not 0.01 or 0.02, or a residue
   * field is not seven characters long.
   */
  constructor(line?: string | null) {
    if (line) this.process(line);
  }

  /**
   * Read a RAF record into this sequence map (private in Biopython).
   *
   * @param line - The line to read. @throws {@link ValueError} for a header or field it cannot read.
   */
  private process(line: string): void {
    const text = line.replace(/\s+$/u, ""); // no trailing whitespace

    if (text.length < HEADER_LEN) throw new ValueError(`Incomplete header: ${text}`);

    this.pdbid = text.slice(0, 4);
    const chainid = text.slice(4, 5);

    this.version = text.slice(6, 10);

    // Raf format versions 0.01 and 0.02 are identical for practical purposes
    if (this.version !== "0.01" && this.version !== "0.02") {
      throw new ValueError(`Incompatible RAF version: ${this.version}`);
    }

    this.pdbDatestamp = text.slice(14, 20);
    this.flags = text.slice(21, 27);

    for (let i = HEADER_LEN; i < text.length; i += 7) {
      const f = text.slice(i, i + 7);
      if (f.length !== 7) throw new ValueError(`Corrupt Field: (${f})`);
      const r = new Res();
      r.chainid = chainid;
      r.resid = f.slice(0, 5).trim();
      r.atom = normalizeLetters(f.slice(5, 6));
      r.seqres = normalizeLetters(f.slice(6, 7));
      this.res.push(r);
    }
  }

  /**
   * Find a residue.
   *
   * @param resid - The residue id to look for. @param chainid - The chain it is in; `_` by default,
   * which is a blank chain id.
   * @returns Its position in {@link res}.
   * @throws {@link KeyError} if this map has no such residue.
   */
  index(resid: string, chainid = "_"): number {
    for (let i = 0; i < this.res.length; i++) {
      if (this.res[i]!.resid === resid && this.res[i]!.chainid === chainid) return i;
    }
    throw new KeyError(`No such residue ${chainid}${resid}`);
  }

  /**
   * Cut a fragment out of this sequence map.
   *
   * Biopython spells this `seqMap[start:end]` and raises `NotImplementedError` for a single index,
   * since one residue of a map is not itself a map.
   *
   * @param start - The first residue to keep. @param end - One past the last.
   * @returns A copy holding that stretch of residues and this map's header.
   */
  slice(start?: number, end?: number): SeqMap {
    const s = this.copy();
    s.res = s.res.slice(start, end);
    return s;
  }

  /**
   * Take a single residue, which Biopython refuses to do.
   *
   * @param _index - The position asked for.
   * @returns Never.
   * @throws {@link NotImplementedError} always, as `SeqMap.__getitem__` does for an integer.
   */
  at(_index: number): never {
    throw new NotImplementedError("");
  }

  /** A shallow copy of this map, as Python's `copy()` makes one. @returns The copy, sharing `res` until it is replaced. */
  private copy(): SeqMap {
    const s = new SeqMap();
    s.pdbid = this.pdbid;
    s.pdbDatestamp = this.pdbDatestamp;
    s.version = this.version;
    s.flags = this.flags;
    s.res = this.res;
    return s;
  }

  /** Add another residue mapping to the end. @param res - The residue to add. */
  append(res: Res): void {
    this.res.push(res);
  }

  /**
   * Append another sequence map to this one, in place.
   *
   * Both maps must have the same PDB id, datestamp and RAF version. The flags are erased if they
   * disagree, which happens when fragments are taken from different chains.
   *
   * @param other - The map to append.
   * @throws {@link TypeError} if `other` is not a sequence map, or comes from another protein, another
   * RAF version or another PDB date.
   */
  extend(other: SeqMap): void {
    if (!(other instanceof SeqMap)) throw new TypeError("Can only extend a SeqMap with a SeqMap.");
    if (this.pdbid !== other.pdbid) throw new TypeError("Cannot add fragments from different proteins");
    if (this.version !== other.version) throw new TypeError("Incompatible rafs");
    if (this.pdbDatestamp !== other.pdbDatestamp) throw new TypeError("Different pdb dates!");
    if (this.flags !== other.flags) this.flags = "";
    // Python's `self.res += other.res` extends the list in place. `add` copies a map by sharing that
    // list, so `a + b` lengthens `a.res` as well and hands back a map that shares it; both are kept.
    this.res.push(...other.res);
  }

  /**
   * Two sequence maps one after the other, as Biopython's `+` gives them.
   *
   * Biopython copies the map by sharing its residue list and then extends that list in place, so `+`
   * lengthens the left-hand map too and the result shares its residues. Both are reproduced here.
   *
   * @param other - The map to put after this one.
   * @returns A map holding both sets of residues, sharing the list with this one.
   * @throws {@link TypeError} as {@link extend} does.
   */
  add(other: SeqMap): SeqMap {
    const s = this.copy();
    s.extend(other);
    return s;
  }

  /**
   * Copy out of a PDB file every ATOM and HETATM record for a residue of this map.
   *
   * @param pdbText - The PDB file's text. @param outHandle - Where the records are written: anything
   * with a `write(text)` method.
   * @throws {@link RuntimeError} if any residue of this map had no matching record.
   */
  getAtoms(pdbText: string, outHandle: WriteHandle): void {
    getAtoms(this, pdbText, outHandle);
  }
}

/**
 * Read a RAF file, one sequence map for each line.
 *
 * @param text - The file's text. Every line is parsed; RAF has no comments.
 * @yields One {@link SeqMap} per line.
 */
export function* parse(text: string): Generator<SeqMap> {
  for (const line of splitLines(text)) yield new SeqMap(line);
}
