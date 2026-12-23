/**
 * The SQL backend of `Bio.SCOP.Scop`: reading the hierarchy out of a database a node at a time, and
 * writing it in.
 *
 * These are {@link Scop}'s own methods in Biopython; they live here so that the class itself stays
 * about the files. Every statement, and the order the statements go in, is Biopython's.
 */
import { ValueError } from "@biolibs/core";
import { Domain } from "./domain.js";
import { Node } from "./node.js";
import { Residues } from "./residues.js";
import { nodeCodeOrder } from "./tables.js";
import type { DbHandle } from "./db.js";
import type { Scop } from "./scop.js";

/**
 * Read one node out of the database and add it to the hierarchy.
 *
 * A node that is not a domain also has its children read; a domain has its residues read; and anything
 * but the root has its parent read. The node is left pointing at its relatives by sunid, which
 * {@link Node.getChildren} and {@link Node.getParent} look up as they are asked for.
 *
 * @param scop - The hierarchy to add it to. @param key - Which node: `sunid`, `sid`, or neither.
 * @throws {@link ValueError} if the `des` row does not have exactly four columns.
 */
export function getDomainFromSQL(scop: Scop, key: { sunid?: number | string; sid?: string }): void {
  let { sunid } = key;
  const { sid } = key;
  if (sunid === undefined && sid === undefined) return;

  const cur = scop.dbHandle!.cursor();

  if (sid) {
    cur.execute("SELECT sunid FROM cla WHERE sid=%s", sid);
    const res = cur.fetchone();
    if (res === null) return;
    sunid = res[0] as number;
  }

  cur.execute("SELECT * FROM des WHERE sunid=%s", sunid);
  const data = cur.fetchone();

  if (data === null) return;

  let n: Node;
  // determine if Node or Domain
  if (data[1] !== "px") {
    n = new Node(scop);

    cur.execute("SELECT child FROM hie WHERE parent=%s", sunid);
    const children: (number | string)[] = [];
    for (const c of cur.fetchall()) children.push(c[0] as number);
    n.children = children;
  } else {
    const d = new Domain(scop);
    cur.execute("select sid, residues, pdbid from cla where sunid=%s", sunid);
    const row = cur.fetchone()!;
    const [sidValue, residues, pdbid] = row as [string, string, string];
    d.sid = sidValue;
    d.residues = new Residues(residues);
    d.residues.pdbid = pdbid;
    scop.domainsBySid.set(d.sid, d);
    n = d;
  }

  if (data.length !== 4) {
    throw new ValueError(
      data.length < 4
        ? `not enough values to unpack (expected 4, got ${data.length})`
        : "too many values to unpack (expected 4)",
    );
  }
  n.sunid = data[0] as number;
  n.type = data[1] as string;
  n.sccs = data[2] as string;
  n.description = data[3] as string;

  if (data[1] !== "ro") {
    cur.execute("SELECT parent FROM hie WHERE child=%s", sunid);
    n.parent = cur.fetchone()![0] as number;
  }

  n.sunid = Number(n.sunid);

  scop.nodes.set(n.sunid, n);
}

/**
 * The ancestor of a node, from the `cla` table, which holds every level's sunid on the domain's row.
 *
 * @param scop - The hierarchy. @param node - The node to start from. @param type - The type wanted.
 * @returns That ancestor, or `null`.
 * @throws {@link ValueError} if either type is not one of SCOP's own.
 */
export function getAscendentFromSQL(scop: Scop, node: Node, type: string): Node | null {
  if (codeIndex(type) >= codeIndex(node.type)) return null;

  const cur = scop.dbHandle!.cursor();
  cur.execute(`SELECT ${type} from cla WHERE ${node.type}=%s`, node.sunid);
  const result = cur.fetchone();
  if (result !== null) return scop.getNodeBySunid(result[0] as number);
  return null;
}

/**
 * Every descendant of a node of a given type, in one query rather than a walk down the tree.
 *
 * @param scop - The hierarchy. @param node - The node to start from. @param type - The type wanted.
 * @returns Those nodes, in the order the database gives them.
 * @throws {@link ValueError} if either type is not one of SCOP's own.
 */
export function getDescendentsFromSQL(scop: Scop, node: Node, type: string): Node[] {
  if (codeIndex(type) <= codeIndex(node.type)) return [];

  const desList: Node[] = [];

  // SQL cla table knows nothing about 'ro'
  if (node.type === "ro") {
    for (const c of node.getChildren()) {
      for (const d of getDescendentsFromSQL(scop, c as Node, type)) desList.push(d);
    }
    return desList;
  }

  const cur = scop.dbHandle!.cursor();

  if (type !== "px") {
    cur.execute(
      "SELECT DISTINCT des.sunid,des.type,des.sccs,description FROM "
      + `cla,des WHERE cla.${node.type}=%s AND cla.${type}=des.sunid`,
      node.sunid,
    );
    for (const d of cur.fetchall()) {
      if (!scop.nodes.has(Number(d[0]))) {
        const n = new Node(scop);
        n.sunid = d[0] as number;
        n.type = d[1] as string;
        n.sccs = d[2] as string;
        n.description = d[3] as string;
        n.sunid = Number(n.sunid);
        scop.nodes.set(n.sunid, n);

        cur.execute("SELECT parent FROM hie WHERE child=%s", n.sunid);
        n.parent = cur.fetchone()![0] as number;

        cur.execute("SELECT child FROM hie WHERE parent=%s", n.sunid);
        const children: (number | string)[] = [];
        for (const c of cur.fetchall()) children.push(c[0] as number);
        n.children = children;
      }

      desList.push(scop.nodes.get(Number(d[0]))!);
    }
  } else {
    cur.execute(
      "SELECT cla.sunid,sid,pdbid,residues,cla.sccs,type,description,sp "
      + `FROM cla,des where cla.sunid=des.sunid and cla.${node.type}=%s`,
      node.sunid,
    );

    for (const d of cur.fetchall()) {
      if (!scop.nodes.has(Number(d[0]))) {
        const n = new Domain(scop);
        n.sunid = d[0] as number;
        n.sid = d[1] as string;
        const pdbid = d[2] as string;
        n.sccs = d[4] as string;
        n.type = d[5] as string;
        n.description = d[6] as string;
        n.parent = d[7] as number;
        n.residues = new Residues(d[3] as string);
        n.residues.pdbid = pdbid;
        n.sunid = Number(n.sunid);
        scop.nodes.set(n.sunid, n);
        scop.domainsBySid.set(n.sid, n);
      }

      desList.push(scop.nodes.get(Number(d[0]))!);
    }
  }

  return desList;
}

/**
 * Write the parent-child links to a database, as a table `hie`.
 *
 * @param scop - The hierarchy to write. @param handle - The database to write it to.
 */
export function writeHieSql(scop: Scop, handle: DbHandle): void {
  const cur = handle.cursor();

  cur.execute("DROP TABLE IF EXISTS hie");
  cur.execute("CREATE TABLE hie (parent INT, child INT, PRIMARY KEY (child), INDEX (parent) )");

  for (const p of scop.nodes.values()) {
    for (const c of p.children) cur.execute(`INSERT INTO hie VALUES (${String(p.sunid)},${String((c as Node).sunid)})`);
  }
}

/**
 * Write the domains to a database, as a table `cla` with a column for each level of the hierarchy.
 *
 * @param scop - The hierarchy to write. @param handle - The database to write it to.
 */
export function writeClaSql(scop: Scop, handle: DbHandle): void {
  const cur = handle.cursor();

  cur.execute("DROP TABLE IF EXISTS cla");
  cur.execute(
    "CREATE TABLE cla (sunid INT, sid CHAR(8), pdbid CHAR(4), "
    + "residues VARCHAR(50), sccs CHAR(10), cl INT, cf INT, sf INT, fa INT, "
    + "dm INT, sp INT, px INT, PRIMARY KEY (sunid), INDEX (SID) )",
  );

  for (const n of scop.domainsBySid.values()) {
    const c = n.toClaRecord();
    cur.execute("INSERT INTO cla VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)", [
      n.sunid, n.sid, c.residues?.pdbid, c.residues, n.sccs,
      n.getAscendent("cl")!.sunid, n.getAscendent("cf")!.sunid, n.getAscendent("sf")!.sunid,
      n.getAscendent("fa")!.sunid, n.getAscendent("dm")!.sunid, n.getAscendent("sp")!.sunid,
      n.sunid,
    ]);
  }
}

/**
 * Write the node descriptions to a database, as a table `des`.
 *
 * @param scop - The hierarchy to write. @param handle - The database to write it to.
 */
export function writeDesSql(scop: Scop, handle: DbHandle): void {
  const cur = handle.cursor();

  cur.execute("DROP TABLE IF EXISTS des");
  cur.execute("CREATE TABLE des (sunid INT, type CHAR(2), sccs CHAR(10), description VARCHAR(255), PRIMARY KEY (sunid) )");

  for (const n of scop.nodes.values()) {
    cur.execute("INSERT INTO des VALUES (%s,%s,%s,%s)", [n.sunid, n.type, n.sccs, n.description]);
  }
}

/**
 * Where a node code sits in the hierarchy, as `nodeCodeOrder.index` reports it.
 *
 * @param type - The two-letter code. @returns Its position.
 * @throws {@link ValueError} with the message Python's `list.index` gives for a code SCOP does not use.
 */
function codeIndex(type: string): number {
  const i = nodeCodeOrder.indexOf(type);
  if (i === -1) throw new ValueError("list.index(x): x not in list");
  return i;
}
