/**
 * The writer of BLAT's PSL output: `BlatPslWriter`.
 *
 * It writes a line for every HSP from what the reader set on it — the counts of matches and gaps — and from its
 * fragments, which are the blocks. Results from another tool have the fragments and not the counts.
 */
import { AttributeError, pyStr, ValueError } from "@biolibs/core";
import type { SeqRecord } from "@biolibs/seqrecord";
import { getAttr } from "../io/attrs.js";
import type { WriteTarget } from "../io/handle.js";
import type { HSP, Hit, QueryResult } from "../model/index.js";
import { reorientStarts } from "./psl-parser.js";

/** The options the PSL writer takes. */
export interface BlatPslWriterOptions {
  /** Whether to write BLAT's header above the table. Off by default. */
  header?: boolean;
  /** Whether to write PSLX: the blocks' sequences in two more columns. Off by default. */
  pslx?: boolean;
}

/** A number, for arithmetic or ordering: Python's is a `TypeError` on `None`. */
function number(value: unknown): number {
  if (typeof value !== "number") throw new TypeError("unsupported operand type(s): 'NoneType' and 'int'");
  return value;
}

const sameList = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Writer for the blat-psl format: `BlatPslWriter`.
 *
 * @example
 * ```ts
 * const out = new TextSink();
 * new BlatPslWriter(out, { header: true }).writeFile(parse(psl, "blat-psl"));
 * ```
 */
export class BlatPslWriter {
  private readonly header: boolean;
  private readonly pslx: boolean;

  /**
   * @param handle - Where to write.
   * @param options - Whether to write the header, and the sequences.
   */
  constructor(private readonly handle: WriteTarget, options: BlatPslWriterOptions = {}) {
    // flag for writing header or not
    this.header = options.header ?? false;
    this.pslx = options.pslx ?? false;
  }

  /**
   * Write query results to file.
   *
   * @param qresults - The query results. One with no hits writes nothing and is not counted.
   * @returns The numbers of query results, hits, HSPs and fragments written.
   * @throws ValueError if an HSP's blocks are not the same size in the query as in the hit.
   */
  writeFile(qresults: Iterable<QueryResult>): [number, number, number, number] {
    let [qresultCounter, hitCounter, hspCounter, fragCounter] = [0, 0, 0, 0];
    if (this.header) this.handle.write(BlatPslWriter.buildHeader());
    for (const qresult of qresults) {
      if (qresult.length === 0) continue;
      this.handle.write(this.buildRow(qresult));
      qresultCounter += 1;
      hitCounter += qresult.length;
      for (const hit of qresult) {
        hspCounter += hit.length;
        fragCounter += hit.fragments.length;
      }
    }
    return [qresultCounter, hitCounter, hspCounter, fragCounter];
  }

  /** Build header, tab-separated string: the one BLAT writes. */
  private static buildHeader(): string {
    // for now, always use the psLayout version 3
    return "psLayout version 3\n" +
      // adapted from BLAT's source: lib/psl.c#L496
      "\nmatch\tmis- \trep. \tN's\tQ gap\tQ gap\tT gap\tT gap\tstrand\tQ        \tQ   \tQ    \tQ  \tT        \tT   \tT    \tT  \tblock\tblockSizes \tqStarts\t tStarts\n" +
      "     \tmatch\tmatch\t   \tcount\tbases\tcount\tbases\t      \tname     \tsize\tstart\tend\tname     \tsize\tstart\tend\tcount\n" +
      "-".repeat(159) + "\n";
  }

  /** Return a string or one row or more of the QueryResult object. */
  private buildRow(qresult: QueryResult): string {
    // For now, our writer writes the row according to the order in the QueryResult and Hit objects.
    // This is different from BLAT's native output, where the rows are grouped by strand.
    // Should we tweak the behavior to better mimic the native output?
    const qresultLines: string[] = [];
    for (const hit of qresult as Iterable<Hit>) {
      for (const hsp of hit.hsps as HSP[]) {
        const queryIsProtein = hsp.queryIsProtein !== undefined && hsp.queryIsProtein !== null && hsp.queryIsProtein !== false && hsp.queryIsProtein !== 0;
        const blocksizeMultiplier = queryIsProtein ? 3 : 1;
        const line: unknown[] = [];
        for (const attr of ["match_num", "mismatch_num", "match_rep_num", "n_num", "query_gapopen_num", "query_gap_num", "hit_gapopen_num", "hit_gap_num"]) line.push(getAttr(hsp, attr));
        // check spans
        const effQuerySpans = hsp.querySpanAll.map((s) => blocksizeMultiplier * number(s));
        if (!sameList(hsp.hitSpanAll, effQuerySpans)) throw new ValueError("HSP hit span and query span values do not match.");
        const blockSizes = hsp.querySpanAll as number[];
        // set strand and starts
        const first = hsp.get(0);
        const queryStrand = number(first.queryStrand);
        // since it may be a protein seq
        let strand = queryStrand >= 0 ? "+" : "-";
        const qstarts = BlatPslWriter.reorient(hsp.queryRangeAll.map((x) => x[0]), hsp.querySpanAll, getAttr(qresult, "seq_len"), queryStrand);
        let hstrand: number;
        if (first.hitStrand === 1) {
          hstrand = 1;
          // only write hit strand if it was present in the source file
          const has = getAttr(hsp, "_has_hit_strand");
          if (has !== null && has !== false && has !== 0) strand += "+";
        } else {
          hstrand = -1;
          strand += "-";
        }
        const hstarts = BlatPslWriter.reorient(hsp.hitRangeAll.map((x) => x[0]), hsp.hitSpanAll, getAttr(hit, "seq_len"), hstrand);
        line.push(strand, qresult.id, getAttr(qresult, "seq_len"), hsp.queryStart, hsp.queryEnd, hit.id, getAttr(hit, "seq_len"), hsp.hitStart, hsp.hitEnd, hsp.length);
        const csv = (values: readonly unknown[]): string => values.map((x) => pyStr(x)).join(",") + ",";
        line.push(csv(blockSizes), csv(qstarts), csv(hstarts));
        if (this.pslx) {
          const seqs = (records: readonly (SeqRecord | null)[]): string =>
            records.map((x) => {
              if (x === null) throw new AttributeError("'NoneType' object has no attribute 'seq'");
              return pyStr(x.seq);
            }).join(",") + ",";
          line.push(seqs(hsp.queryAll), seqs(hsp.hitAll));
        }
        qresultLines.push(line.map((x) => pyStr(x)).join("\t"));
      }
    }
    return qresultLines.join("\n") + "\n";
  }

  /** `_reorient_starts`, on what an HSP has, any of which may be `None`. */
  private static reorient(starts: readonly unknown[], blksizes: readonly unknown[], seqlen: unknown, strand: number): unknown[] {
    if (strand >= 0) return [...starts];
    return reorientStarts(starts.map(number), blksizes.map(number), number(seqlen), strand);
  }
}
