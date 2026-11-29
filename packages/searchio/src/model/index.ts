/**
 * @packageDocumentation
 * The object model of `Bio.SearchIO`: what any search tool's output is read into.
 *
 * - `query.ts`: `QueryResult` — one query's results: its hits, in order and by id
 * - `hit.ts`: `Hit` — one database sequence: its HSPs
 * - `hsp.ts`: `HSP` — one match: its statistics, and its fragments
 * - `fragment.ts`: `HSPFragment` — one unbroken stretch of alignment: sequences and coordinates
 * - `base.ts`: `BaseSearchObject`, `getattrStr`, and Python's slicing, sorting and deep copying
 */
export * from "./base.js";
export * from "./fragment.js";
export * from "./hsp.js";
export * from "./hit.js";
export * from "./query.js";
