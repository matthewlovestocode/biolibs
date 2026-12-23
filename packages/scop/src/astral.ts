/**
 * The ASTRAL database, ported from `Bio.SCOP.Astral`.
 *
 * ASTRAL holds a sequence for every SCOP domain, and the subsets left when domains that are too much
 * alike are thrown away — clustered either by percentage sequence identity or by the E-value at which
 * two of them still looked similar.
 */
import { AttributeError, KeyError, RuntimeError } from "@biolibs/core";
import { Seq } from "@biolibs/seq";
import { parse as parseFasta, toDict } from "@biolibs/seqio";
import type { SeqRecord } from "@biolibs/seqrecord";
import { joinPath, openFile, type DirectoryFiles } from "./files.js";
import { domainsClusteredByEv, domainsClusteredById, getAstralDomainsFromFile } from "./astral-clusters.js";
import { getAstralDomainsFromSQL, writeToSQL } from "./astral-sql.js";
import type { DbHandle } from "./db.js";
import type { Domain } from "./domain.js";
import type { Scop } from "./scop.js";

/** What an ASTRAL database can be built from. A {@link Scop} is always needed, to look domains up in. */
export interface AstralOptions {
  /** The directory the `scopseq-x.xx` folder sits in. */
  dirPath?: string | null;
  /** The SCOP release, e.g. `"1.75"`, which the folder and file names are built from. */
  version?: string | null;
  /** The hierarchy the domains belong to. Required. */
  scop?: Scop | null;
  /** A FASTA file of every domain's sequence, as text, in place of naming a directory. */
  astralFile?: string | null;
  /** A database holding an `astral` table, in place of either. */
  dbHandle?: DbHandle | null;
  /** The files the directory holds, keyed by path. */
  files?: DirectoryFiles;
}

/**
 * The ASTRAL database for one SCOP release.
 *
 * @example
 * ```ts
 * const astral = new Astral({ scop, astralFile: fastaText });
 * String(astral.getSeqBySid("d1dlwa_"));   // the domain's sequence
 * astral.getSeq(domain);                   // the same, from a Domain
 * ```
 */
export class Astral {
  /** The hierarchy the domains belong to. */
  readonly scop: Scop;

  /** The database behind this ASTRAL, if there is one. */
  readonly dbHandle: DbHandle | null;

  /** The SCOP release this ASTRAL is for, when a directory was given. */
  version?: string;

  /**
   * The `scopseq-x.xx` folder inside the directory, when one was given. Biopython only sets it in that
   * case, so {@link scopseqPath} raises where this port would otherwise read an unset field.
   */
  path?: string;

  /**
   * The FASTA file of sequences: its path when a directory was given, and the text itself when the
   * text was given, which is the one place this port cannot keep Biopython's meaning — it is handed a
   * path there and a handle here.
   */
  astralFile: string | null = null;

  /**
   * Every domain's sequence, by SCOP identifier, when a FASTA file was given. Left unset when only a
   * database was given, since the sequences are then read from it one at a time.
   */
  fastaDict!: Map<string, SeqRecord>;

  /** The FASTA text the sequences were read from, if any. */
  private fastaText?: string;

  /** The clusterings by E-value that have been read, keyed by E-value. */
  readonly evDatasets = new Map<number, (Domain | null)[]>();

  /** Those same clusterings as sets, for asking whether a domain is in one. */
  readonly evDatahash = new Map<number, Set<Domain | null>>();

  /** The clusterings by percentage identity that have been read, keyed by percentage. */
  readonly idDatasets = new Map<number, (Domain | null)[]>();

  /** Those same clusterings as sets, for asking whether a domain is in one. */
  readonly idDatahash = new Map<number, Set<Domain | null>>();

  /** The directory the file names are looked up in. */
  readonly files: DirectoryFiles;

  /**
   * The `scopseq-x.xx` folder, insisted upon.
   *
   * @returns {@link path}.
   * @throws {@link AttributeError} where no directory was given, since Biopython never set the field
   * and asking for a clustering then fails on it rather than on the test below.
   */
  get scopseqPath(): string {
    if (!("path" in this) || this.path === undefined) {
      throw new AttributeError("'Astral' object has no attribute 'path'");
    }
    return this.path;
  }

  /**
   * Open an ASTRAL database.
   *
   * @param options - Where to read it from; see {@link AstralOptions}.
   * @throws {@link RuntimeError} if none of a file, a directory and a database is given, if no
   * hierarchy is given, or if a directory is given without a version.
   */
  constructor(options: AstralOptions = {}) {
    const { dirPath, version, scop, dbHandle, files = {} } = options;
    let { astralFile } = options;

    if (!astralFile && !dirPath && !dbHandle) {
      throw new RuntimeError(
        "Need either file handle, or (dir_path + version), or database handle to construct Astral",
      );
    }
    if (!scop) throw new RuntimeError("Must provide a Scop instance to construct");

    this.scop = scop;
    this.dbHandle = dbHandle ?? null;
    this.files = files;

    if (!astralFile && !dbHandle) {
      if (!dirPath || !version) throw new RuntimeError("must provide dir_path and version");

      this.version = version;
      this.path = joinPath(dirPath, `scopseq-${version}`);
      astralFile = joinPath(this.path, `astral-scopdom-seqres-all-${this.version}.fa`);
      // Biopython now has a path and opens it below; here the directory supplies the text.
      this.fastaText = openFile(files, astralFile);
    } else if (astralFile) {
      // A file given in place of a directory is its text, which is what is parsed.
      this.fastaText = astralFile;
    }

    if (astralFile) {
      // Build a dictionary of SeqRecord objects in the FASTA file, IN MEMORY
      this.fastaDict = toDict(parseFasta(this.fastaText!, "fasta"));
    }

    this.astralFile = astralFile ?? null;
  }

  /**
   * The domains left when ASTRAL clusters at an E-value.
   *
   * @param id - The E-value, one of {@link astralEvs}.
   * @returns Those domains, looked up in the hierarchy; a domain the hierarchy does not hold is `null`.
   * @throws {@link RuntimeError} if there is no directory and no database to read the clustering from.
   */
  domainsClusteredByEv(id: number): (Domain | null)[] {
    return domainsClusteredByEv(this, id);
  }

  /**
   * The domains left when ASTRAL clusters at a percentage sequence identity.
   *
   * @param id - The percentage, one of {@link astralBibIds}.
   * @returns Those domains, looked up in the hierarchy.
   * @throws {@link RuntimeError} if there is no directory and no database to read the clustering from.
   */
  domainsClusteredById(id: number): (Domain | null)[] {
    return domainsClusteredById(this, id);
  }

  /**
   * Read a list of SCOP identifiers and look each one up in the hierarchy.
   *
   * @param filename - The path of the list inside the directory this ASTRAL was given.
   * @param fileText - The list's text, in place of a path, as Biopython takes an open handle.
   * @returns The domains, skipping any line that does not begin with `d`.
   * @throws {@link RuntimeError} if neither is given.
   */
  getAstralDomainsFromFile(filename?: string | null, fileText?: string | null): (Domain | null)[] {
    return getAstralDomainsFromFile(this, filename, fileText);
  }

  /**
   * Read a clustering out of the database, from one flag column of the `astral` table.
   *
   * @param column - The column's name, e.g. `"id40"` or `"e_5"`.
   * @returns The domains whose flag is set, looked up in the hierarchy.
   */
  getAstralDomainsFromSQL(column: string): (Domain | null)[] {
    return getAstralDomainsFromSQL(this, column);
  }

  /**
   * A domain's sequence, by SCOP identifier.
   *
   * @param domain - The identifier, e.g. `"d1dlwa_"`.
   * @returns The sequence, from the FASTA file or from the database.
   * @throws {@link KeyError} if the FASTA file has no such domain.
   */
  getSeqBySid(domain: string): Seq {
    if (this.dbHandle === null) {
      const record = this.fastaDict.get(domain);
      if (record === undefined) throw new KeyError(domain);
      return record.seq as Seq;
    }
    const cur = this.dbHandle.cursor();
    cur.execute("SELECT seq FROM astral WHERE sid=%s", domain);
    return new Seq(cur.fetchone()![0] as string);
  }

  /** A domain's sequence. @param domain - The domain. @returns Its sequence, by way of {@link getSeqBySid}. */
  getSeq(domain: Domain): Seq {
    return this.getSeqBySid(domain.sid);
  }

  /**
   * The domains of a percentage-identity clustering, as a set.
   *
   * @param id - The percentage. @returns The set, built once and kept.
   */
  hashedDomainsById(id: number): Set<Domain | null> {
    if (!this.idDatahash.has(id)) {
      this.idDatahash.set(id, new Set(this.domainsClusteredById(id)));
    }
    return this.idDatahash.get(id)!;
  }

  /**
   * The domains of an E-value clustering, as a set.
   *
   * @param id - The E-value. @returns The set, built once and kept.
   */
  hashedDomainsByEv(id: number): Set<Domain | null> {
    if (!this.evDatahash.has(id)) {
      this.evDatahash.set(id, new Set(this.domainsClusteredByEv(id)));
    }
    return this.evDatahash.get(id)!;
  }

  /**
   * Whether a domain survives clustering at a percentage identity.
   *
   * @param dom - The domain. @param id - The percentage. @returns `true` if it is in that clustering.
   */
  isDomainInId(dom: Domain, id: number): boolean {
    return this.hashedDomainsById(id).has(dom);
  }

  /**
   * Whether a domain survives clustering at an E-value.
   *
   * @param dom - The domain. @param id - The E-value. @returns `true` if it is in that clustering.
   */
  isDomainInEv(dom: Domain, id: number): boolean {
    return this.hashedDomainsByEv(id).has(dom);
  }

  /**
   * Write this ASTRAL to a database: the sequences, then a flag column for every clustering.
   *
   * @param dbHandle - The database to write to.
   */
  writeToSQL(dbHandle: DbHandle): void {
    writeToSQL(this, dbHandle);
  }
}
