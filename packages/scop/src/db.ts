/**
 * The database handle `Bio.SCOP` builds its SQL against.
 *
 * Biopython's SCOP classes can be backed by a MySQL database instead of the parsable files, through a
 * handle that follows Python's DB-API: `handle.cursor()`, then `cursor.execute(sql, params)` and
 * `fetchone()` / `fetchall()`. Nothing here speaks to a database, so the handle is an interface: pass
 * one that wraps whichever client you use, and the SQL and the order of the calls are Biopython's.
 */

/** A cursor over a database connection, as Python's DB-API defines one. */
export interface DbCursor {
  /**
   * Run a statement.
   *
   * @param sql - The statement, with `%s` where a parameter goes, as MySQLdb spells a placeholder.
   * @param params - The parameters. Biopython passes a tuple, a bare value or nothing at all, and all
   * three are passed on as they are.
   */
  execute(sql: string, params?: unknown): void;

  /** The next row of the last statement's result, or `null` when there are none left. @returns That row. */
  fetchone(): readonly unknown[] | null;

  /** Every remaining row of the last statement's result. @returns Those rows. */
  fetchall(): readonly (readonly unknown[])[];
}

/** A database connection: something that can hand out a {@link DbCursor}. */
export interface DbHandle {
  /** Open a cursor. @returns The cursor to run statements on. */
  cursor(): DbCursor;
}
