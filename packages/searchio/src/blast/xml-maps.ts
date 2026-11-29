/**
 * The tables of `Bio.SearchIO.BlastIO.blast_xml`: which element is which attribute, and of which type.
 *
 * BLAST's XML names every value by its place (`Hsp_bit-score`, `Statistics_db-len`). The reader and the writer
 * are both driven from these tables, in Biopython's order, which is the order the attributes are set in and
 * the order the elements are written in.
 */

/** How an element's text becomes a value. */
export type Caster = "str" | "int" | "float";

/** Element name to attribute name and type. */
export type ElementMap = readonly (readonly [element: string, attr: string, caster: Caster])[];

/** Statistics a query's results may carry. */
export const ELEM_QRESULT_OPT: ElementMap = [
  ["Statistics_db-num", "stat_db_num", "int"], ["Statistics_db-len", "stat_db_len", "int"], ["Statistics_eff-space", "stat_eff_space", "float"],
  ["Statistics_hsp-len", "stat_hsp_len", "int"], ["Statistics_kappa", "stat_kappa", "float"], ["Statistics_lambda", "stat_lambda", "float"],
  ["Statistics_entropy", "stat_entropy", "float"],
];

/** What a hit says of itself, besides its id and description. */
export const ELEM_HIT: ElementMap = [["Hit_accession", "accession", "str"], ["Hit_len", "seq_len", "int"]];

/** The scores of an HSP. */
export const ELEM_HSP: ElementMap = [
  ["Hsp_bit-score", "bitscore", "float"], ["Hsp_score", "bitscore_raw", "int"], ["Hsp_evalue", "evalue", "float"], ["Hsp_identity", "ident_num", "int"],
  ["Hsp_positive", "pos_num", "int"], ["Hsp_gaps", "gap_num", "int"], ["Hsp_density", "density", "float"],
];

/** The alignment of an HSP: what goes on its one fragment. */
export const ELEM_FRAG: ElementMap = [
  ["Hsp_query-from", "query_start", "int"], ["Hsp_query-to", "query_end", "int"], ["Hsp_hit-from", "hit_start", "int"], ["Hsp_hit-to", "hit_end", "int"],
  ["Hsp_query-frame", "query_frame", "int"], ["Hsp_hit-frame", "hit_frame", "int"], ["Hsp_align-len", "aln_span", "int"],
  ["Hsp_pattern-from", "pattern_start", "int"], ["Hsp_pattern-to", "pattern_end", "int"], ["Hsp_hseq", "hit", "str"], ["Hsp_qseq", "query", "str"],
];

/** What the file says once, of the whole search, and every query's results are given. */
export const ELEM_META: ElementMap = [
  ["BlastOutput_db", "target", "str"], ["BlastOutput_program", "program", "str"], ["BlastOutput_version", "version", "str"],
  ["BlastOutput_reference", "reference", "str"], ["Parameters_expect", "param_evalue_threshold", "float"], ["Parameters_entrez-query", "param_entrez_query", "str"],
  ["Parameters_filter", "param_filter", "str"], ["Parameters_gap-extend", "param_gap_extend", "int"], ["Parameters_gap-open", "param_gap_open", "int"],
  ["Parameters_include", "param_include", "str"], ["Parameters_matrix", "param_matrix", "str"], ["Parameters_pattern", "param_pattern", "str"],
  ["Parameters_sc-match", "param_score_match", "int"], ["Parameters_sc-mismatch", "param_score_mismatch", "int"],
];

/** The query as the head of the file names it, for a file whose iterations do not. */
export const ELEM_QRESULT_FALLBACK: ElementMap = [
  ["BlastOutput_query-ID", "id", "str"], ["BlastOutput_query-def", "description", "str"], ["BlastOutput_query-len", "len", "str"],
];

/** The attributes the reader makes floats of. A number in one of these is written as Python writes a float. */
export const FLOAT_ATTRS: ReadonlySet<string> = new Set(
  [ELEM_QRESULT_OPT, ELEM_HSP, ELEM_META].flatMap((map) => map.filter(([, , caster]) => caster === "float").map(([, attr]) => attr)),
);

type WriteMap = readonly (readonly [element: string, attr: string | null])[];

/** What the writer writes in each block, in order: the element's name after its prefix, and the attribute. */
export const WRITE_MAPS: { readonly [block in "preamble" | "param" | "qresult" | "stat" | "hit" | "hsp"]: WriteMap } = {
  preamble: [["program", "program"], ["version", "version"], ["reference", "reference"], ["db", "target"], ["query-ID", "id"], ["query-def", "description"], ["query-len", "seq_len"], ["param", null]],
  param: [["matrix", "param_matrix"], ["expect", "param_evalue_threshold"], ["sc-match", "param_score_match"], ["sc-mismatch", "param_score_mismatch"], ["gap-open", "param_gap_open"], ["gap-extend", "param_gap_extend"], ["filter", "param_filter"], ["pattern", "param_pattern"], ["entrez-query", "param_entrez_query"]],
  qresult: [["query-ID", "id"], ["query-def", "description"], ["query-len", "seq_len"]],
  stat: [["db-num", "stat_db_num"], ["db-len", "stat_db_len"], ["hsp-len", "stat_hsp_len"], ["eff-space", "stat_eff_space"], ["kappa", "stat_kappa"], ["lambda", "stat_lambda"], ["entropy", "stat_entropy"]],
  hit: [["id", "id"], ["def", "description"], ["accession", "accession"], ["len", "seq_len"]],
  hsp: [["bit-score", "bitscore"], ["score", "bitscore_raw"], ["evalue", "evalue"], ["query-from", "query_start"], ["query-to", "query_end"], ["hit-from", "hit_start"], ["hit-to", "hit_end"], ["pattern-from", "pattern_start"], ["pattern-to", "pattern_end"], ["query-frame", "query_frame"], ["hit-frame", "hit_frame"], ["identity", "ident_num"], ["positive", "pos_num"], ["gaps", "gap_num"], ["align-len", "aln_span"], ["density", "density"], ["qseq", "query"], ["hseq", "hit"], ["midline", null]],
};

/** The elements BLAST's DTD lets a file leave out. Any other the writer cannot find a value for is an error. */
export const DTD_OPT: ReadonlySet<string> = new Set([
  "BlastOutput_query-seq", "BlastOutput_mbstat", "Iteration_query-def", "Iteration_query-len", "Iteration-hits", "Iteration_stat", "Iteration_message",
  "Parameters_matrix", "Parameters_include", "Parameters_sc-match", "Parameters_sc-mismatch", "Parameters_filter", "Parameters_pattern", "Parameters_entrez-query",
  "Hit_hsps", "Hsp_pattern-from", "Hsp_pattern-to", "Hsp_query-frame", "Hsp_hit-frame", "Hsp_identity", "Hsp_positive", "Hsp_gaps", "Hsp_align-len", "Hsp_density", "Hsp_midline",
]);
