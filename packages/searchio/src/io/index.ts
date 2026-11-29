/**
 * Reading and writing: the functions of `Bio.SearchIO` itself and what they are built on.
 *
 * - `api.ts`: `parse`, `read`, `write`, `convert`, `toDict`
 * - `handle.ts`: the text handle the readers read lines from, and a sink for the writers
 * - `attrs.ts`: Python's attribute names on the port's objects
 * - `lines.ts`: a handle that gives up on a reader which has stopped getting anywhere
 * - `errors.ts`: `StopIteration`
 *
 * @packageDocumentation
 */
export { convert, parse, read, toDict, write, type ParseOptions, type WriteOptions } from "./api.js";
export { TextHandle, TextSink, asHandle, type Source, type WriteTarget } from "./handle.js";
export { camel, getAttr, hasAttr, setAttr } from "./attrs.js";
export { StopIteration } from "./errors.js";
export { Lines } from "./lines.js";
