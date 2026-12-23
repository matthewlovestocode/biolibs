/**
 * The SQL backend of `Bio.SCOP.Astral`: reading a clustering out of the `astral` table, and writing the
 * whole database in. Every statement is Biopython's, down to its spacing.
 */
import { astralBibIds, astralEvs, astralEvToSql } from "./tables.js";
import type { Astral } from "./astral.js";
import type { DbHandle } from "./db.js";
import type { Domain } from "./domain.js";

/**
 * Read a clustering out of the database, from one flag column of the `astral` table.
 *
 * @param astral - The database to read from. @param column - The column's name, e.g. `"id40"` or `"e_5"`.
 * @returns The domains whose flag is set, looked up in the hierarchy.
 */
export function getAstralDomainsFromSQL(astral: Astral, column: string): (Domain | null)[] {
  const cur = astral.dbHandle!.cursor();
  cur.execute(`SELECT sid FROM astral WHERE ${column}=1`);
  const data = cur.fetchall();
  return data.map((x) => astral.scop.getDomainBySid(x[0] as string));
}

/**
 * Write an ASTRAL database to a SQL database: the sequences, then a flag column for every clustering.
 *
 * @param astral - The ASTRAL database to write. @param dbHandle - The database to write it to.
 */
export function writeToSQL(astral: Astral, dbHandle: DbHandle): void {
  const cur = dbHandle.cursor();

  cur.execute("DROP TABLE IF EXISTS astral");
  cur.execute("CREATE TABLE astral (sid CHAR(8), seq TEXT, PRIMARY KEY (sid))");

  for (const [dom, record] of astral.fastaDict) {
    cur.execute("INSERT INTO astral (sid,seq) values (%s,%s)", [dom, record.seq]);
  }

  for (const i of astralBibIds) {
    cur.execute(`ALTER TABLE astral ADD (id${i} TINYINT)`);
    for (const d of astral.domainsClusteredById(i)) {
      cur.execute(`UPDATE astral SET id${i}=1  WHERE sid=%s`, d!.sid);
    }
  }

  for (const ev of astralEvs) {
    cur.execute(`ALTER TABLE astral ADD (${astralEvToSql.get(ev)} TINYINT)`);
    for (const d of astral.domainsClusteredByEv(ev)) {
      cur.execute(`UPDATE astral SET ${astralEvToSql.get(ev)}=1  WHERE sid=%s`, d!.sid);
    }
  }
}
