/**
 * Infernal's table of hits: `Bio.SearchIO.InfernalIO.infernal_tab` (`--tblout`, with `--fmt 1`, `2` or `3`).
 *
 * One line for every match of every query, in columns separated by runs of spaces. Infernal has three layouts
 * of the table, with different columns, and the file's own header says which it is — so the header is read, and
 * a file without one has to be read by being told.
 */
import { pyFloat, pyInt, pyStrip, ValueError } from "@biolibs/core";
import { setAttr } from "../io/attrs.js";
import type { TextHandle } from "../io/handle.js";
import { HSP, HSPFragment, QueryResult } from "../model/index.js";
import { addHitToDict, hitToList, pyAssert, type Attrs, type HitDict } from "./base.js";

/** The columns of each layout, by Infernal's short names for them. */
const TAB_FORMAT: { [fmt: number]: readonly string[] } = {
  1: ["target_name", "target_acc", "query_name", "query_acc", "mdl", "mdl_from", "mdl_to", "seq_from", "seq_to", "strand", "trunc", "pass", "gc", "bias", "score", "evalue", "inc", "description"],
  2: ["idx", "target_name", "target_acc", "query_name", "query_acc", "clan", "mdl", "mdl_from", "mdl_to", "seq_from", "seq_to", "strand", "trunc", "pass", "gc", "bias", "score", "evalue", "inc", "olp",
    "anyidx", "afrct1", "afrct2", "winidx", "wfrct1", "wfrct2", "mdl_len", "seq_len", "description"],
  3: ["target_name", "target_acc", "query_name", "query_acc", "mdl", "mdl_from", "mdl_to", "seq_from", "seq_to", "strand", "trunc", "pass", "gc", "bias", "score", "evalue", "inc", "mdl_len", "seq_len", "description"],
};

/** The headings of each layout, as the file's first line has them. */
const HEADER_FIELDS: { [fmt: number]: readonly string[] } = {
  1: ["target name", "accession", "query name", "accession", "mdl", "mdl from", "mdl to", "seq from", "seq to", "strand", "trunc", "pass", "gc", "bias", "score", "E-value", "inc", "description of target"],
  2: ["idx", "target name", "accession", "query name", "accession", "clan name", "mdl", "mdl from", "mdl to", "seq from", "seq to", "strand", "trunc", "pass", "gc", "bias", "score", "E-value", "inc", "olp",
    "anyidx", "afrct1", "afrct2", "winidx", "wfrct1", "wfrct2", "mdl len", "seq len", "description of target"],
  3: ["target name", "accession", "query name", "accession", "mdl", "mdl from", "mdl to", "seq from", "seq to", "strand", "trunc", "pass", "gc", "bias", "score", "E-value", "inc", "mdl len", "seq len", "description of target"],
};

type Caster = (text: string) => unknown;
const str: Caster = (x) => x;
const int: Caster = (x) => pyInt(x);
const float: Caster = (x) => pyFloat(x);
/** A number, or nothing where the column has a dash — or, in the window columns, a ditto mark. */
const orNone = (cast: Caster, ...blank: string[]): Caster => (x) => (blank.includes(x) ? null : cast(x));
type Columns = { [name: string]: [attr: string, caster: Caster] };

// column to class attribute map
const COLUMN_QRESULT: Columns = { query_name: ["id", str], query_acc: ["accession", str], seq_len: ["seq_len", int], clan: ["clan", str] };
const COLUMN_HIT: Columns = { target_name: ["id", str], target_acc: ["accession", str], query_name: ["query_id", str], description: ["description", str], mdl_len: ["seq_len", int] };
const COLUMN_HSP: Columns = {
  score: ["bitscore", float], evalue: ["evalue", float], bias: ["bias", float], gc: ["gc", float], mdl: ["model", str], trunc: ["truncated", str], pass: ["pipeline_pass", int],
  inc: ["is_included", (x) => x === "!"], olp: ["olp", str], anyidx: ["anyidx", orNone(int, "-")], afrct1: ["afrct1", orNone(float, "-")], afrct2: ["afrct2", orNone(float, "-")],
  winidx: ["winidx", orNone(int, "-", '"')], wfrct1: ["wfrct1", orNone(float, "-", '"')], wfrct2: ["wfrct2", orNone(float, "-", '"')],
};
const COLUMN_FRAG: Columns = { mdl_from: ["query_start", int], mdl_to: ["query_end", int], seq_from: ["hit_start", int], seq_to: ["hit_end", int], strand: ["hit_strand", str] };

const sameList = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Infer the tabular format based on the header: `_infer_tabular_format`.
 *
 * @param handle - The file, at its start. Its first two lines are read: the headings, and the dashes under them.
 * @returns 1, 2 or 3.
 * @throws ValueError if either line is empty, or the headings are none of the three layouts'.
 * @example
 * ```ts
 * inferTabularFormat(new TextHandle(table));   // 1, for a table written without --fmt
 * ```
 */
export function inferTabularFormat(handle: TextHandle): number {
  const headerLabel = pyStrip(handle.readline());
  const headerDelim = pyStrip(handle.readline());
  if (headerLabel === "" || headerDelim === "") throw new ValueError("Unexpected empty line in the header of Infernal tabular output.");
  // get the indices of the spaces in the delimiter string: the spaces define the columns of the Infernal output
  const indices = [...headerDelim].flatMap((char, idx) => (char === " " ? [idx] : []));
  indices.push(headerDelim.length);
  let prevIdx = 1;
  const fields: string[] = [];
  for (const idx of indices) {
    fields.push(pyStrip(headerLabel.slice(prevIdx, idx)));
    prevIdx = idx;
  }
  // compare the header fields to the expected fields for each format
  for (const fmt of [1, 2, 3]) if (sameList(fields, HEADER_FIELDS[fmt]!)) return fmt;
  throw new ValueError(
    "Cannot determine the tabular format from the header.             The tabular file is likely incorrect or its format is unsupported.             Tabular format 1, 2 and 3 are currently supported).",
  );
}

/** The option the table reader takes. */
export interface InfernalTabOptions {
  /** Which of Infernal's three layouts the table is in. Read from the file's header when not given: Biopython's `_fmt`. */
  fmt?: number;
}

interface Row { qresult: Attrs; hit: Attrs; hsp: Attrs; frag: Attrs }

/**
 * Parser for the Infernal tabular format: `InfernalTabParser`.
 *
 * @example
 * ```ts
 * for (const qresult of new InfernalTabParser(new TextHandle(table))) qresult.get(0).get(0).model;   // "cm" or "hmm"
 * ```
 */
export class InfernalTabParser implements Iterable<QueryResult> {
  private line = "";
  private readonly fmt: number;

  /**
   * @param handle - The file.
   * @param options - The layout, if it is not to be read from the header.
   * @throws ValueError if the layout is not given and the header does not say.
   */
  constructor(private readonly handle: TextHandle, options: InfernalTabOptions = {}) {
    // Python's True is an int, and 1: a layout given as `true` is the first.
    const given: unknown = typeof options.fmt === "boolean" ? Number(options.fmt) : options.fmt;
    if (typeof given === "number" && Number.isInteger(given)) {
      pyAssert(given === 1 || given === 2 || given === 3);
      this.fmt = given;
    } else this.fmt = inferTabularFormat(handle);
  }

  /** @returns Each query's results, as the file gives them. */
  *[Symbol.iterator](): Generator<QueryResult> {
    // read through the header if it exists
    this.line = this.handle.readline();
    while (this.line.startsWith("#")) this.line = this.handle.readline();
    // if we have result rows, parse it
    if (this.line) yield* this.parseQresult();
  }

  /** Return a dictionary of parsed row values. */
  private parseRow(): Row {
    const names = TAB_FORMAT[this.fmt]!;
    const cols = pyStrip(this.line).split(" ").filter((x) => x !== "");
    // check that the number of columns is at least as expected
    if (cols.length < names.length) throw new ValueError(`Less columns than expected for format ${this.fmt}, only ${cols.length}`);
    // combine extra description columns into one string
    cols[names.length - 1] = cols.slice(names.length - 1).join(" ");
    const row: Row = { qresult: new Map(), hit: new Map(), hsp: new Map(), frag: new Map() };
    const groups: [Attrs, Columns][] = [[row.qresult, COLUMN_QRESULT], [row.hit, COLUMN_HIT], [row.hsp, COLUMN_HSP], [row.frag, COLUMN_FRAG]];
    names.forEach((sname, i) => {
      // A value cast for one table stays cast if another table has the column too, as it does in Python.
      let value: unknown = cols[i];
      for (const [dict, mapping] of groups) {
        if (!Object.hasOwn(mapping, sname)) continue;
        const [attrName, caster] = mapping[sname]!;
        if (caster !== str) value = caster(value as string);
        dict.set(attrName, value);
      }
    });
    // adjust start and end coordinates according to strand
    InfernalTabParser.adjustCoords(row.frag);
    return row;
  }

  /** Adjust start and end coordinates according to strand. */
  private static adjustCoords(frag: Attrs): void {
    const strand = frag.get("hit_strand");
    // switch start <--> end coordinates if strand is -1
    if (strand === "-") {
      const [hitStart, hitEnd] = [frag.get("hit_start"), frag.get("hit_end")];
      frag.set("hit_start", hitEnd).set("hit_end", hitStart).set("hit_strand", -1);
    } else frag.set("hit_strand", 0);
  }

  /** Return QueryResult objects: every row is a match, the rows for one target a hit, a run of rows for one query its results. */
  private *parseQresult(): Generator<QueryResult> {
    let atEnd = false;
    let curQid: unknown = null;
    let curHid: unknown = null;
    let prevQid: unknown = null;
    let prevHid: unknown = null;
    let cur: Row | null = null;
    let prev: Row | null = null;
    let hitDict: HitDict = new Map();
    for (;;) {
      // store previous line's parsed values for all lines after the first
      if (cur !== null) {
        prev = cur;
        prevQid = curQid;
        prevHid = curHid;
      }
      // only parse the result row if it's not EOF or a comment line
      if (this.line && !this.line.startsWith("#")) {
        cur = this.parseRow();
        curQid = cur.qresult.get("id");
        curHid = cur.hit.get("id");
      } else {
        atEnd = true;
        // mock value for cur_qid, since we have nothing to parse
        curQid = null;
        curHid = null;
      }
      const newQresult = prevQid !== curQid;
      if (prev !== null) {
        // since tabular formats only have 1 Hit per line we always create HSPFragment, HSP, and Hit per line
        const frag = new HSPFragment(prevHid as string, prevQid as string);
        for (const [attr, value] of prev.frag) setAttr(frag, attr, value);
        const hsp = new HSP([frag]);
        for (const [attr, value] of prev.hsp) setAttr(hsp, attr, value);
        addHitToDict(prev.hit, hsp, hitDict);
        // create qresult and yield if we're at a new qresult or at EOF
        if (newQresult || atEnd) {
          const qresult = new QueryResult(hitToList(hitDict), prevQid as string);
          for (const [attr, value] of prev.qresult) setAttr(qresult, attr, value);
          yield qresult;
          // if we're at EOF, break
          if (atEnd) break;
          hitDict = new Map();
        }
      }
      this.line = this.handle.readline();
    }
  }
}
