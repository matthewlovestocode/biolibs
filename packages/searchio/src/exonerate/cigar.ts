/**
 * Exonerate's `cigar:` lines: `Bio.SearchIO.ExonerateIO.exonerate_cigar`.
 *
 * "Compact idiosyncratic gapped alignment report": the ids, ranges, strands and score, then the alignment as
 * matches, insertions and deletions with their lengths. Biopython keeps the steps as text and reads only the
 * ranges, so an alignment read from here is one fragment.
 */
import { pyInt } from "@biolibs/core";
import type { TextHandle } from "../io/handle.js";
import { BaseExonerateParser, END, type Parsed } from "./base.js";
import { need, strandOf } from "./fragments.js";
import { groups, takeLine } from "./vulgar.js";

/** The line: `cigar:`, the query's id, start, end and strand, the hit's, the score, and the steps. */
export const RE_CIGAR = new RegExp("^cigar:\\s+(\\S+)\\s+(\\d+)\\s+(\\d+)\\s+([+-.])\\s+(\\S+)\\s+(\\d+)\\s+(\\d+)\\s+([+-.])\\s+(\\d+)(\\s+.*)" + END);

/**
 * Parser for Exonerate cigar strings: `ExonerateCigarParser`.
 *
 * @example
 * ```ts
 * for (const qresult of new ExonerateCigarParser(new TextHandle(output))) qresult.get(0).get(0).cigarComp;
 * ```
 */
export class ExonerateCigarParser extends BaseExonerateParser {
  protected alnMark = "cigar";

  /** @param handle - The file. */
  constructor(handle: TextHandle) {
    super(handle);
  }

  /** Parse alignment block for cigar format, return query results, hits, hsps. */
  protected parseAlignmentBlock(header: Parsed): Parsed {
    const { hsp } = header;
    this.readUntil((line) => line.startsWith("cigar"));
    const cigars = groups(RE_CIGAR, this.line);
    takeLine(header, cigars, this.hasC4Alignment);
    // adjust strands
    hsp.set("query_strand", strandOf(need(hsp, "query_strand")));
    hsp.set("hit_strand", strandOf(need(hsp, "hit_strand")));
    // cast coords into ints
    const qstart = pyInt(need<string>(hsp, "query_start"));
    const qend = pyInt(need<string>(hsp, "query_end"));
    const hstart = pyInt(need<string>(hsp, "hit_start"));
    const hend = pyInt(need<string>(hsp, "hit_end"));
    hsp.set("query_start", Math.min(qstart, qend)).set("query_end", Math.max(qstart, qend));
    hsp.set("hit_start", Math.min(hstart, hend)).set("hit_end", Math.max(hstart, hend));
    hsp.set("score", pyInt(need<string>(hsp, "score")));
    // cigar parsing: store cigar components
    hsp.set("cigar_comp", cigars[9]);
    // HACK: since we can't really figure out exactly when a HSP starts or ends, we set the entire alignment as one HSP
    hsp.set("query_ranges", [[need(hsp, "query_start"), need(hsp, "query_end")]]);
    hsp.set("hit_ranges", [[need(hsp, "hit_start"), need(hsp, "hit_end")]]);
    return header;
  }
}
