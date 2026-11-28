/**
 * @packageDocumentation
 * A stand-in for Python's `xml.parsers.expat`, as far as `Bio.Entrez.Parser` uses it: a document parser whose
 * handlers are swapped while it runs, and a DTD parser that reports each element's content model.
 *
 * - `parser.ts`: `ExpatParser`, `ExternalEntityParser` — handlers as properties, `Parse`, `ParseFile`
 * - `processor.ts`: `PrologProcessor` — reads a doctype declaration or an external subset
 * - `roles.ts`: `PrologState` — the grammar of a DTD, state by state (expat's `xmlrole.c`)
 * - `prolog-tok.ts`: `prologTok`, `ignoreSectionTok` — the tokens of a DTD (expat's `xmltok_impl.c`)
 * - `literals.ts`: entity values, attribute defaults, character references, public identifiers
 * - `dtd.ts`: `Dtd`, `ContentModel`, `model` — what a DTD declares
 * - `chars.ts`: character classes
 * - `errors.ts`: `ExpatError`
 */
export * from "./errors.js";
export * from "./dtd.js";
export * from "./parser.js";
