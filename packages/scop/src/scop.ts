/**
 * The whole SCOP hierarchy, ported from `Bio.SCOP.Scop`.
 *
 * A hierarchy is built from the three parsable files — CLA, DES and HIE — and can be written back out
 * as the same three. The DES file supplies the nodes, the HIE file glues them together, and the CLA
 * file fills in which residues each domain is made of.
 */
import { AttributeError, RuntimeError } from "@biolibs/core";
import { buildTree } from "./build-tree.js";
import { Domain } from "./domain.js";
import { Node } from "./node.js";
import { openFile, scopFilePath, type DirectoryFiles } from "./files.js";
import { getAscendentFromSQL, getDescendentsFromSQL, getDomainFromSQL, writeClaSql, writeDesSql, writeHieSql } from "./scop-sql.js";
import type { DbHandle } from "./db.js";
import type { WriteHandle } from "./handles.js";

/**
 * What a hierarchy can be built from: the three files as text, a directory and a release version, or a
 * database handle. Give none of them for a hierarchy with nothing in it.
 */
export interface ScopOptions {
  /** The CLA file's text. */
  cla?: string | null;
  /** The DES file's text. */
  des?: string | null;
  /** The HIE file's text. */
  hie?: string | null;
  /** A directory holding the three files, in place of naming them one by one. */
  dirPath?: string | null;
  /** The files that directory holds, keyed by path. */
  files?: DirectoryFiles;
  /** A database to read the hierarchy out of as it is asked for. */
  dbHandle?: DbHandle | null;
  /** The SCOP release, e.g. `"1.75"`, which the file names in a directory are built from. */
  version?: string | null;
}

/**
 * The entire SCOP classification.
 *
 * Built from the files, the whole tree is in memory and every node points at its parent and children.
 * Built from a database, only the nodes that have been asked for exist, and each one is read when it
 * is first wanted.
 *
 * @example
 * ```ts
 * const scop = new Scop({ cla: claText, des: desText, hie: hieText });
 * scop.getRoot()!.description;            // "SCOP Root"
 * scop.getDomainBySid("d1dlwa_")!.sccs;   // "a.1.1.1"
 * scop.getDomains().length;               // every domain in the files
 * ```
 */
export class Scop {
  /** The root node of the hierarchy. Only set when the files were read. */
  root!: Node;

  /** The database behind this hierarchy, if there is one. Only set when something was given to build from. */
  dbHandle!: DbHandle | null;

  /** Whether the constructor got as far as setting {@link dbHandle}, which an empty hierarchy does not. */
  private built = false;

  /** Every node that is known, by sunid. */
  private sunidDict = new Map<number | string, Node>();

  /** Every domain that is known, by SCOP domain identifier. */
  private sidDict = new Map<string, Domain>();

  /** Every domain, in the order the DES file lists them. Only set when the files were read. */
  private domains: readonly Domain[] = [];

  /**
   * Build the hierarchy.
   *
   * @param options - Where to build it from; see {@link ScopOptions}.
   * @throws {@link RuntimeError} if only some of the three files are given, or a directory is given
   * without a version or alongside individual files; and whatever {@link buildTree} raises about the
   * files themselves.
   */
  constructor(options: ScopOptions = {}) {
    let { cla, des, hie } = options;
    const { dirPath, files = {}, dbHandle, version } = options;

    if ([cla, des, hie, dirPath, dbHandle].every((h) => h === null || h === undefined)) return;

    if ((dirPath === null || dirPath === undefined) && (dbHandle === null || dbHandle === undefined)) {
      if (!cla || !des || !hie) throw new RuntimeError("Need CLA, DES and HIE files to build SCOP");
    }

    const sunidDict = new Map<number | string, Node>();

    this.built = true;
    this.dbHandle = dbHandle ?? null;

    // With a database handle there is nothing to do here: every node is read when it is asked for.
    if (dbHandle) return;

    if (dirPath) {
      if (!version) throw new RuntimeError("Need SCOP version to find parsable files in directory");
      if (cla || des || hie) throw new RuntimeError("Cannot specify SCOP directory and specific files");

      cla = openFile(files, scopFilePath(dirPath, version, "cla"));
      des = openFile(files, scopFilePath(dirPath, version, "des"));
      hie = openFile(files, scopFilePath(dirPath, version, "hie"));
    }

    const { root, domains, sidDict } = buildTree(sunidDict, cla!, des!, hie!);
    this.root = root;

    // Clean up
    this.sunidDict = sunidDict;
    this.sidDict = sidDict;
    this.domains = domains;
  }

  /** The database behind this hierarchy. @returns It, or `null`. @throws {@link AttributeError} on a hierarchy built from nothing, which never set it. */
  private get db(): DbHandle | null {
    if (!this.built) throw new AttributeError("'Scop' object has no attribute 'db_handle'");
    return this.dbHandle;
  }

  /** The root of the hierarchy. @returns The node with sunid 0, or `null` if there is none. */
  getRoot(): Node | null {
    return this.getNodeBySunid(0);
  }

  /**
   * A domain by its SCOP identifier.
   *
   * @param sid - The identifier, e.g. `"d1dlwa_"`.
   * @returns The domain, or `null` if the hierarchy does not hold it. With a database behind it, the
   * domain is read from there first.
   */
  getDomainBySid(sid: string): Domain | null {
    if (this.sidDict.has(sid)) return this.sidDict.get(sid)!;
    if (this.db) {
      getDomainFromSQL(this, { sid });
      if (this.sidDict.has(sid)) return this.sidDict.get(sid)!;
    }
    return null;
  }

  /**
   * A node by its SCOP unique identifier.
   *
   * @param sunid - The identifier, e.g. `46456`.
   * @returns The node, or `null` if the hierarchy does not hold it. With a database behind it, the
   * node is read from there first.
   */
  getNodeBySunid(sunid: number | string): Node | null {
    if (this.sunidDict.has(sunid)) return this.sunidDict.get(sunid)!;
    if (this.db) {
      getDomainFromSQL(this, { sunid });
      if (this.sunidDict.has(sunid)) return this.sunidDict.get(sunid)!;
    }
    return null;
  }

  /**
   * Every domain in the hierarchy.
   *
   * @returns The domains in the order the DES file lists them; with a database behind the hierarchy,
   * every `px` node below the root instead.
   */
  getDomains(): readonly (Domain | Node)[] {
    if (this.db) return this.getRoot()!.getDescendents("px");
    return this.domains;
  }

  /** Write this hierarchy as a HIE file. @param handle - Where to write it; nodes are written in sunid order. */
  writeHie(handle: WriteHandle): void {
    // We order nodes to ease comparison with original file
    for (const n of this.nodesInSunidOrder()) handle.write(String(n.toHieRecord()));
  }

  /** Write this hierarchy as a DES file. @param handle - Where to write it; every node but the root. */
  writeDes(handle: WriteHandle): void {
    // Original SCOP file is not ordered?
    for (const n of this.nodesInSunidOrder()) if (n !== this.root) handle.write(String(n.toDesRecord()));
  }

  /** Write this hierarchy as a CLA file. @param handle - Where to write it; domains in sunid order. */
  writeCla(handle: WriteHandle): void {
    // We order nodes to ease comparison with original file
    const domains = [...this.sidDict.values()].sort((a, b) => compareSunids(a.sunid, b.sunid));
    for (const n of domains) handle.write(String(n.toClaRecord()));
  }

  /** Every known node, sorted by sunid as Python's `sorted` sorts them. @returns The nodes in that order. */
  private nodesInSunidOrder(): Node[] {
    return [...this.sunidDict.values()].sort((a, b) => compareSunids(a.sunid, b.sunid));
  }

  /**
   * Read one node out of the database, by sunid or by sid.
   *
   * @param key - Which node to read; give `sunid`, `sid`, or neither to do nothing.
   */
  getDomainFromSQL(key: { sunid?: number | string; sid?: string }): void {
    getDomainFromSQL(this, key);
  }

  /**
   * The ancestor of a node, read from the database.
   *
   * @param node - The node to start from. @param type - The two-letter type wanted.
   * @returns That ancestor, or `null` if the node is at or above that level, or the table has none.
   */
  getAscendentFromSQL(node: Node, type: string): Node | null {
    return getAscendentFromSQL(this, node, type);
  }

  /**
   * Every descendant of a node of a given type, read from the database in one query per level.
   *
   * @param node - The node to start from. @param type - The two-letter type wanted.
   * @returns Those nodes; empty if the node is at or below that level.
   */
  getDescendentsFromSQL(node: Node, type: string): Node[] {
    return getDescendentsFromSQL(this, node, type);
  }

  /** Write the HIE data to a database. @param handle - The database to write to. */
  writeHieSql(handle: DbHandle): void {
    writeHieSql(this, handle);
  }

  /** Write the CLA data to a database. @param handle - The database to write to. */
  writeClaSql(handle: DbHandle): void {
    writeClaSql(this, handle);
  }

  /** Write the DES data to a database. @param handle - The database to write to. */
  writeDesSql(handle: DbHandle): void {
    writeDesSql(this, handle);
  }

  /** The nodes this hierarchy knows, by sunid. Used by the SQL readers, which fill it in. @returns That map. */
  get nodes(): Map<number | string, Node> {
    return this.sunidDict;
  }

  /** The domains this hierarchy knows, by sid. Used by the SQL readers, which fill it in. @returns That map. */
  get domainsBySid(): Map<string, Domain> {
    return this.sidDict;
  }
}

/**
 * Compare two sunids the way Python's `sorted` does: numerically, with text after numbers.
 *
 * @param a - One sunid. @param b - The other. @returns Negative, zero or positive.
 */
function compareSunids(a: number | string, b: number | string): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
}
