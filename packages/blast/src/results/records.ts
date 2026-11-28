/**
 * What a BLAST search found: `Bio.Blast.HSP`, `Hit` and `Record`.
 *
 * A search has one record per query. A record is a list of hits, one per database sequence that resembled the
 * query. A hit is a list of HSPs — high-scoring segment pairs — each one a stretch of the query lined up against
 * a stretch of that sequence. An HSP is an alignment, and behaves as one.
 */
import { Alignment, Alignments } from "@biolibs/align";
import { IndexError, KeyError, type PyFloat, ValueError, pyFormatFixed, pyFormatG, pyPercent, pyRepr, pyRound, pyStr, pyTextwrapFill } from "@biolibs/core";
import type { SeqRecord } from "@biolibs/seqrecord";

/** The summary statistics of a search: `db-num`, `db-len`, `hsp-len`, `eff-space`, `kappa`, `lambda`, `entropy`. */
export type Statistics = Map<string, number | PyFloat>;

/** The parameters a search was run with: `matrix`, `expect`, `gap-open` and the rest. */
export type Parameters = Map<string, number | string>;

/** Python's `textwrap.wrap`: the lines `fill` would join. */
function wrap(text: string, indent: string): string[] {
  const filled = pyTextwrapFill(text, { width: 80, initialIndent: indent, subsequentIndent: indent });
  return filled === "" ? [] : filled.split("\n");
}

/** How many columns an alignment spans: at each step, the longer of the two sequences' moves. */
function span(coordinates: number[][]): number {
  const [target, query] = coordinates as [number[], number[]];
  let total = 0;
  for (let i = 1; i < target.length; i++) total += Math.max(Math.abs(target[i]! - target[i - 1]!), Math.abs(query[i]! - query[i - 1]!));
  return total;
}

/** Python's `x[index]` for a list: negative indices count from the end, and anything outside is an error. */
function at<T>(list: readonly T[], index: number): T {
  const i = index < 0 ? index + list.length : index;
  if (i < 0 || i >= list.length) throw new IndexError("index out of range");
  return list[i]!;
}

/** Python's `x[start:stop]` bounds. */
function bounds(length: number, start: number | null, stop: number | null): [number, number] {
  const clamp = (v: number | null, fallback: number) => (v === null ? fallback : Math.max(0, Math.min(length, v < 0 ? v + length : v)));
  return [clamp(start, 0), clamp(stop, length)];
}

/**
 * Mirrors `Bio.Blast.HSP`: one alignment of a stretch of the query against a stretch of a target. It is an
 * `Alignment` — `target`, `query`, `coordinates` and everything else an alignment has — with BLAST's numbers
 * for it: `score`, and in `annotations` the `bit score`, `evalue`, `identity`, `positive`, `gaps` and `midline`.
 *
 * @example
 * ```ts
 * const hsp = record[0]![0] as HSP;
 * hsp.annotations.get("evalue");   // 1.69599e-64
 * hsp.toString();                  // BLAST's own summary, then the alignment
 * ```
 */
export class HSP extends Alignment {
  /** Which HSP of its hit this is, counting from one. */
  num!: number;
  /** BLAST's numbers for the alignment. */
  declare annotations: Map<string, unknown>;

  /** @returns Python's `repr`. */
  repr(): string {
    const query = this.query as SeqRecord;
    const target = this.target as SeqRecord;
    const [n, m] = this.shape;
    return `<Bio.Blast.HSP target.id=${pyRepr(target.id)} query.id=${pyRepr(query.id)}; ${n} rows x ${m} columns>`;
  }

  /** @returns Python's `str`: the query and target, the scores and counts as BLAST prints them, then the alignment. */
  override toString(): string {
    const alignmentText = super.toString();
    const query = this.query as SeqRecord;
    const target = this.target as SeqRecord;
    const coordinates = this.coordinates!;
    const strand = (row: number[]) => (row[0]! <= row.at(-1)! ? "Plus" : "Minus");
    const indent = " ".repeat(8);
    const describe = (record: SeqRecord) => pyTextwrapFill(record.description, { width: 80, initialIndent: indent, subsequentIndent: indent });
    const annotation = (key: string): number => {
      if (!this.annotations.has(key)) throw new KeyError(pyRepr(key));
      return this.annotations.get(key) as number;
    };
    const evalue = annotation("evalue");
    const bitscore = annotation("bit score");
    const alnSpan = span(coordinates);
    const terms: string[] = [];
    const identity = annotation("identity");
    terms.push(pyPercent("Identities:%d/%d(%d%%)", identity, alnSpan, pyRound((100.0 * identity) / alnSpan)));
    const positive = this.annotations.get("positive") as number | undefined;
    if (positive !== undefined && positive !== null) terms.push(pyPercent("Positives:%d/%d(%d%%)", positive, alnSpan, pyRound((100.0 * positive) / alnSpan)));
    if (this.annotations.has("gaps")) {
      const gaps = this.annotations.get("gaps") as number;
      terms.push(pyPercent("Gaps:%d.%d(%d%%)", gaps, alnSpan, pyRound((100.0 * gaps) / alnSpan)));
    }
    return pyPercent(
      "Query : %s Length: %d Strand: %s\n%s\nTarget: %s Length: %d Strand: %s\n%s\n\nScore:%d bits(%d), Expect:%.1g,\n%s\n\n%s\n",
      query.id, query.length, strand(coordinates[1]!), describe(query), target.id, target.length, strand(coordinates[0]!), describe(target),
      bitscore, this.score as number, evalue, terms.join(",  "), alignmentText,
    );
  }
}

/**
 * Mirrors `Bio.Blast.Hit`: everything a search found in one target sequence, as a list of {@link HSP}s.
 *
 * `target` describes the sequence: `target.id`, `target.description`, `target.name` (its accession) and
 * `target.seq.length`. BLAST XML2 can name several sequences for one hit; they are in `targets`.
 *
 * @example
 * ```ts
 * const hit = record[0] as Hit;
 * hit.target.id;      // "gi|12654095|gb|AAH00859.1|"
 * hit.length;         // how many HSPs
 * hit.get(0);         // the first
 * ```
 */
export class Hit extends Alignments {
  /** The sequence that was hit. */
  target!: SeqRecord;
  /** Every sequence the hit names, where the file names more than one (XML2). */
  targets?: SeqRecord[];
  /** Which hit of its record this is, counting from one. */
  num?: number;

  /**
   * Python's `hit[index]`.
   *
   * @param index - Which HSP; a negative index counts from the end.
   * @returns The HSP.
   * @throws IndexError if there is no such HSP.
   */
  get(index: number): HSP {
    return at(this, index) as HSP;
  }

  /**
   * Python's `hit[start:stop]`: a hit holding some of the HSPs, with the same target.
   *
   * @param start - The first HSP to keep, or null for the beginning.
   * @param stop - Where to stop, or null for the end.
   * @returns The new hit.
   */
  getSlice(start: number | null = null, stop: number | null = null): Hit {
    const [from, to] = bounds(this.length, start, stop);
    const hit = new Hit();
    for (let i = from; i < to; i++) hit.push(this[i]!);
    hit.target = this.target;
    return hit;
  }

  /** @returns Python's `repr`. */
  repr(): string {
    const target = this.target;
    if (this.length === 0) return `<Bio.Blast.Hit target.id=${pyRepr(target.id)}; no hits>`;
    const query = this[0]!.query as SeqRecord;
    return `<Bio.Blast.Hit target.id=${pyRepr(target.id)} query.id=${pyRepr(query.id)}; ${this.length} ${this.length === 1 ? "HSP" : "HSPs"}>`;
  }

  /** @returns Python's `str`: the query, the target, and a table of the HSPs. */
  override toString(): string {
    const lines: string[] = [];
    // set query id line
    const query = this.get(0).query as SeqRecord;
    lines.push(`Query: ${query.id}`);
    const indent = " ".repeat(7);
    lines.push(...wrap(query.description, indent));
    // set hit id line
    const target = this.target;
    lines.push(pyPercent("  Hit: %s (length=%i)", target.id, target.length));
    lines.push(...wrap(target.description, indent));
    // set hsp line and table
    const rule = ["-".repeat(4), "-".repeat(8), "-".repeat(9), "-".repeat(6), "-".repeat(15), "-".repeat(21)];
    lines.push(pyPercent(" HSPs: %s  %s  %s  %s  %s  %s", ...rule));
    const pattern = "%11s  %8s  %9s  %6s  %15s  %21s";
    lines.push(pyPercent(pattern, "#", "E-value", "Bit score", "Span", "Query range", "Hit range"));
    lines.push(pyPercent(pattern, ...rule));
    this.forEach((alignment, idx) => {
      const hsp = alignment as HSP;
      const coordinates = hsp.coordinates!;
      const evalue = pyFormatG(hsp.annotations.get("evalue") as number, 2);
      const bitscore = pyFormatFixed(hsp.annotations.get("bit score") as number, 2);
      // query region; max column length is 18
      let queryRange = `[${coordinates[1]![0]}:${coordinates[1]!.at(-1)}]`;
      if (queryRange.length > 15) queryRange = queryRange.slice(0, 13) + "~]";
      // hit region
      let hitRange = `[${coordinates[0]![0]}:${coordinates[0]!.at(-1)}]`;
      if (hitRange.length > 21) hitRange = hitRange.slice(0, 19) + "~]";
      lines.push(pyPercent(pattern, idx, evalue, bitscore, span(coordinates), queryRange, hitRange));
    });
    return lines.join("\n");
  }
}

/** The attributes of a whole BLAST run that `read` copies onto its one record, and a slice of a record keeps. */
export const RUN_ATTRIBUTES = ["source", "program", "version", "reference", "db", "param", "mbstat"] as const;

/**
 * Mirrors `Bio.Blast.Record`: the results for one query, as a list of {@link Hit}s.
 *
 * `query` describes the query (`query.id`, `query.description`, `query.seq.length`), `stat` holds the search's
 * summary statistics, and `message` anything BLAST had to say — usually that there were no hits. A record that
 * came from `read` also carries what describes the whole run: `program`, `version`, `reference`, `db`, `param`.
 *
 * Python reaches a hit by position or by the id of its target, and a record is also asked what ids it holds.
 * An array already has `keys` and `indexOf` meaning something else, so here those are {@link Record.get},
 * {@link Record.ids}, {@link Record.has} and {@link Record.index}.
 *
 * @example
 * ```ts
 * const record = read(bytes);
 * record.length;                              // how many hits
 * record.get(0).target.id;                    // by position
 * record.get("gi|12654095|gb|AAH00859.1|");   // by target id
 * ```
 */
export class Record extends Array<Hit> {
  /** The query, or null where a legacy file with no hits says nothing about it. */
  query: SeqRecord | null = null;
  /** Which iteration this is, counting from one. */
  num?: number;
  /** The summary statistics of the search. */
  stat?: Statistics;
  /** What BLAST said about this query, if anything. */
  message?: string;
  /** Where the results were read from. */
  source?: unknown;
  /** The BLAST program, such as `blastn`. */
  program?: string;
  /** The program's version, such as `BLASTN 2.2.27+`. */
  version?: string;
  /** The paper to cite. */
  reference?: string;
  /** The database that was searched. */
  db?: string;
  /** The parameters of the run. */
  param?: Parameters;
  /** Mega BLAST's statistics for the run. */
  mbstat?: Statistics;

  /** @returns Python's `repr`. */
  repr(): string {
    const queryId = this.query === null ? "unknown" : this.query.id;
    const hits = this.length === 0 ? "no hits" : this.length === 1 ? "1 hit" : `${this.length} hits`;
    return `<Bio.Blast.Record query.id=${pyRepr(queryId)}; ${hits}>`;
  }

  /** @returns Python's `str`: the program, database and query, and a table of the hits — the first thirty and the last three. */
  override toString(): string {
    const lines: string[] = [];
    if (this.version !== undefined) lines.push(`Program: ${this.version}`);
    if (this.db !== undefined) lines.push(`     db: ${this.db}`);
    if (this.query !== null) {
      // self.query may be None with legacy Blast if there are no hits
      lines.push(pyPercent("  Query: %s (length=%d)", this.query.id, this.query.length));
      lines.push(...wrap(this.query.description, " ".repeat(9)));
    }
    if (this.length === 0) {
      lines.push("   Hits: No hits found");
      return lines.join("\n");
    }
    lines.push(pyPercent("   Hits: %s  %s  %s", "-".repeat(4), "-".repeat(5), "-".repeat(58)));
    const pattern = "%13s  %5s  %s";
    lines.push(pyPercent(pattern, "#", "# HSP", "ID + description"));
    lines.push(pyPercent(pattern, "-".repeat(4), "-".repeat(5), "-".repeat(58)));
    this.forEach((hit, idx) => {
      if (idx < 30 || idx > this.length - 4) {
        let line = `${hit.target.id}  ${hit.target.description}`;
        if (line.length > 58) line = line.slice(0, 55) + "...";
        lines.push(pyPercent(pattern, idx, hit.length, line));
      } else if (idx === 30) lines.push(pyPercent("%14s", "~~~"));
    });
    return lines.join("\n");
  }

  /**
   * Python's `record[key]`: a hit by position, or by the id of its target.
   *
   * @param key - A position (negative counts from the end) or a target id.
   * @returns The hit.
   * @throws IndexError for a position with no hit; KeyError for an id no hit has; TypeError for any other key.
   */
  get(key: number | string): Hit {
    if (typeof key === "number" && Number.isInteger(key)) return at(this, key);
    if (typeof key !== "string") throw new TypeError("key must be an integer, slice, or str");
    for (const hit of this) if (hit.target.id === key) return hit;
    throw new KeyError(pyRepr(key));
  }

  /**
   * Python's `record[start:stop]`: a record holding some of the hits. It keeps the query and what describes
   * the run, and not the statistics, which were for the whole search.
   *
   * @param start - The first hit to keep, or null for the beginning.
   * @param stop - Where to stop, or null for the end.
   * @returns The new record.
   */
  getSlice(start: number | null = null, stop: number | null = null): Record {
    const [from, to] = bounds(this.length, start, stop);
    const record = new Record();
    for (let i = from; i < to; i++) record.push(this[i]!);
    // Only store the query attribute, as the other attributes pertain to the complete Blast record:
    record.query = this.query;
    // The following keys may be present if the record was created by Blast.read:
    for (const key of RUN_ATTRIBUTES) if (this[key] !== undefined) (record as unknown as { [k: string]: unknown })[key] = this[key];
    return record;
  }

  /**
   * Python's `record.keys()`: the `target.id` of each hit.
   *
   * @returns The ids, in order.
   */
  ids(): string[] {
    return Array.from(this, (hit) => hit.target.id as string);
  }

  /**
   * Python's `key in record`.
   *
   * @param key - A target id.
   * @returns Whether a hit has it.
   */
  has(key: unknown): boolean {
    return this.some((hit) => hit.target.id === key);
  }

  /**
   * Python's `record.index(key)`: the position of the hit whose `target.id` is the key.
   *
   * @param key - A target id.
   * @returns The position.
   * @throws ValueError if no hit has it.
   */
  index(key: unknown): number {
    const i = this.findIndex((hit) => hit.target.id === key);
    if (i === -1) throw new ValueError(`'${pyStr(key)}' not found`);
    return i;
  }
}
