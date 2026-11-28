/**
 * @packageDocumentation
 * `Bio.Entrez.Parser`: NCBI's XML read into lists, dictionaries, strings and integers, with the DTD deciding
 * which element is which.
 *
 * - `read.ts`: `read`, `parse`, `ReadOptions` — the two functions `Bio.Entrez` exposes
 * - `handler.ts`: `DataHandler` — starting and finishing a parse, loading DTDs and schemas, namespaces
 * - `element-handlers.ts`: `ElementHandlers` — the handlers that build elements as the document goes by
 * - `schema.ts`: `Schema` — `elementDecl` and `parseXsd`: what a DTD or schema says each tag is
 * - `elements.ts`: `StringElement`, `IntegerElement`, `NoneElement`, `ListElement`, `DictionaryElement`,
 *   `OrderedListElement`, `ErrorElement`
 * - `security.ts`: `verifySecurity`, `urlParts` — which addresses a DTD may come from
 * - `errors.ts`: `NotXMLError`, `CorruptedXMLError`, `ValidationError`, `StreamModeError`
 */
export * from "./elements.js";
export * from "./errors.js";
export * from "./security.js";
export * from "./schema.js";
export * from "./element-handlers.js";
export * from "./handler.js";
export * from "./read.js";
