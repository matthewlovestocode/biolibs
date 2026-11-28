# @biolibs/entrez

A TypeScript port of Biopython's `Bio.Entrez`: the eight E-utilities, the request each builds, the pacing and retrying of `_open`, and `read` and `parse` with the `Bio.Entrez.Parser` behind them. **10 of 10 items** of `Bio.Entrez` and **53 of 53** of `Bio.Entrez.Parser` are at parity, verified against Biopython 1.88. The requests have **1,092 recorded cases** — 210 calls to the public functions, 240 to `_build_request`, 160 to `_construct_params`, 237 to `_has_api_key`, 206 runs of `_open` against a scripted network and clock, 24 to `_format_ids` and 15 to `_update_ecitmatch_variables`. The parser has **1,791 recorded cases** of `read` and `parse`, and the stand-in for expat it runs on has **2,100** more; each is also run over all 291 DTDs Biopython ships. See the checklists for [Bio.Entrez](parity/Bio.Entrez.md) and [Bio.Entrez.Parser](parity/Bio.Entrez.Parser.md), and [the package README](../packages/entrez/README.md) for what the cases record and where the claim stops.

This is the one package that touches the network. It does so through `settings.transport`, a single function that can be replaced, and no test uses the real one.

```ts
import { efetch, esearch, settings } from "@biolibs/entrez";
import { read } from "@biolibs/seqio";

settings.email = "a.n.other@example.com";            // Python: Entrez.email = "..."

const handle = await efetch("nucleotide", { id: "EU490707", rettype: "gb", retmode: "text" });
const record = read(handle.readText(), "genbank");   // text for seqio

await esearch("pubmed", "biopython[title]", { retmax: 20 });   // XML, as bytes
```

## From Python

Keyword arguments become one object, in the order written; module variables become fields of `settings`.

| Python | TypeScript |
|---|---|
| `Entrez.efetch(db, **kw)` | `efetch(db, kw?)` |
| `Entrez.esearch(db, term, **kw)` | `esearch(db, term, kw?)` |
| `Entrez.epost(db, **kw)` | `epost(db, kw?)` |
| `Entrez.elink(**kw)`, `einfo`, `esummary`, `espell`, `ecitmatch` | `elink(kw?)`, `einfo`, `esummary`, `espell`, `ecitmatch` |
| `Entrez.email`, `Entrez.tool`, `Entrez.api_key` | `settings.email`, `settings.tool`, `settings.apiKey` |
| `Entrez.max_tries`, `Entrez.sleep_between_tries` | `settings.maxTries`, `settings.sleepBetweenTries` |
| `handle.read()` | `handle.read()` — text if the reply is `text/plain`, bytes otherwise; `handle.readText()` for text always |
| `handle.url` | `handle.url` |
| `urllib.error.HTTPError`, `URLError` | `HTTPError`, `URLError` |
| `Entrez._build_request`, `_construct_params`, `_format_ids`, `_has_api_key`, `_open` | `buildRequest`, `constructParams`, `formatIds`, `hasApiKey`, `open` |
| `urllib.parse.urlencode(p, doseq=True)`, `quote_plus` | `urlencode`, `quotePlus` |
| `Entrez.read(source, validate=True, escape=False, ignore_errors=False)` | `read(source, { validate?, escape?, ignoreErrors? })` |
| `Entrez.parse(source, ...)` | `parse(source, { ... })`, a generator |
| `Bio.Entrez.Parser.DataHandler(validate, escape, ignore_errors)` | `new DataHandler(validate, escape, ignoreErrors)` |
| `StringElement`, `IntegerElement`, `NoneElement`, `ListElement`, `DictionaryElement`, `OrderedListElement`, `ErrorElement` | the same names; `repr(x)` is `x.repr()`, `d[key]` is `d.get(key)`, `element.allowed_tags` is `element.allowedTags` |
| `NotXMLError`, `CorruptedXMLError`, `ValidationError`, `Bio.StreamModeError` | the same names |
| `handler.bypass_url_security` | `handler.bypassUrlSecurity` |
| a DTD in `Entrez.local_cache` | `registerDtd(filename, content)`, `registerXsd` |
| `xml.parsers.expat.ParserCreate(namespace_separator=" ")`, `ExpatError`, `expat.model` | `new ExpatParser()`, `ExpatError`, `model` |

Each E-utility function returns a promise of the reply. The request is built before the function returns, so a bad argument throws, and the missing-email warning is given, at the call and not when the promise is awaited.

## What a request looks like

- **Order.** The parameters go out in the order given, then `tool`, `email` and `api_key` from `settings` unless the caller supplied them. One whose value is `null` or `undefined` is dropped, as `None` is.
- **Identifiers.** An `id` list is joined with commas; text is split on commas and each piece trimmed. `elink` alone does not join, and repeats `id` once per element.
- **GET or POST.** POST when the encoded parameters exceed 1,000 characters, or there are 200 or more identifiers. `epost` always posts. `post` can force either.
- **Encoding.** Python's `urlencode`, not `encodeURIComponent`: a space is `+`, `~` is left alone, `!*'()` are escaped, and a value that is not text goes through Python's `str()` (`true` is `True`, `null` inside a list is `None`, `1e-7` is `1e-07`). `ecitmatch` leaves `|` unescaped.

## Pacing and retries

`open` keeps requests at least 0.37 seconds apart, or 0.1 when the request carries an API key. It tries up to `settings.maxTries` times: an HTTP error is retried at once unless it is a 4xx other than 429, which is final; a connection that got no answer is retried after `settings.sleepBetweenTries` seconds. `settings.now` and `settings.sleep` are the clock and the wait, and can be replaced.

## Differences from Python

- **A reply is read in full before it is returned.** Biopython returns an open connection; this returns an `EntrezHandle` holding the bytes.
- **The time of the last request is recorded before waiting, not after.** The value is the same. It means a second request started during the wait queues behind the first instead of going out with it, which cannot happen in Python's single thread.
- **One number type.** A whole number is written as a Python `int`; pass a `bigint` for one too large to hold exactly, and text for a `float` with no fractional part.
- **Errors.** `HTTPError`, `URLError`, `UnicodeEncodeError` and `UnicodeDecodeError` are defined here with Python's names and messages. `TypeError` is JavaScript's own. A `KeyError`'s message is the key, without the quotes Python's `str()` adds.
- **`fetchTransport` is not measured against Biopython**, since it is the part that talks to the network. It has its own tests against a stand-in for `fetch`.
- **Not ported:** `Entrez.local_cache` and the two `DataHandler` methods that save a downloaded DTD to it. There is no disk, and nothing is downloaded.

## Reading XML: `read` and `parse`

NCBI's XML does not say whether an element is a list or a dictionary. Its DTD does, in each element's content model: `(Id*)` is a list, `(Count, RetMax, IdList)` a dictionary, `(#PCDATA)` a string, and a model that mixes single and repeatable children a dictionary whose repeatable keys hold lists. `Bio.Entrez.Parser` reads the DTD a document names through expat's `ElementDeclHandler`, classifies every element, and then builds the record by swapping expat's handlers as the document goes by. The port keeps all of that: `Schema.elementDecl` is the classification, and `ElementHandlers` and `DataHandler` are the handlers, set and reset at the same moments.

```ts
import { type DictionaryElement, read } from "@biolibs/entrez";

const record = read(handle) as DictionaryElement;   // a handle from esearch, or a Uint8Array
record.get("Count")?.toString();
record.repr();                                      // what Python prints
```

- **The elements.** `StringElement` and `ErrorElement` extend `String`, `IntegerElement` extends `Number` (with `big`, a `bigint`, for a value past 2^53), `ListElement` and `OrderedListElement` extend `Array`, `DictionaryElement` extends `Map`, and `NoneElement` stands for `None`. Each has `tag` and `attributes`; a container also has `allowedTags`. `attributes` is a `Map` in expat's order: the attributes as written, then the DTD's defaults.
- **The DTDs.** All 291 files of `Bio/Entrez/DTDs` and the three of `Bio/Entrez/XSDs` are in the package, deflated, in `src/data/` (generated by `reference/gen_entrez_dtds.py`). A file is unpacked the first time it is asked for. `registerDtd` and `registerXsd` add others, and are looked in first, as Biopython looks in its local cache first.
- **Security.** `verifySecurity` is Biopython's: a DTD or schema must come from `https://`, and from a host under `nlm.nih.gov` unless a DTD that was itself trusted names it. Nothing is fetched either way — the check is on the address the document gives, and it decides whether the shipped copy is used. `DataHandler.bypassUrlSecurity` turns it off.
- **`parse` and its 1,024 bytes.** `parse` feeds the parser 1,024 bytes at a time and yields a record once the next one has begun, so a document that goes wrong late yields the records before the fault, then raises. The port feeds the same blocks. Since expat 2.6 the parser will not look again at a token it could not finish until there is twice as much of it, unless its buffer is nearly full; `ExpatParser.Parse` models both, because a long comment in a reply changes which records `parse` has yielded when it fails.

### Oddities that are Biopython's and are kept

- A document whose first 1,024 bytes do not reach the root element makes `parse` raise `RuntimeError: Failed to parse the XML file correctly, possibly due to a bug in Bio.Entrez`.
- A document whose root is a string element (`<Count>3</Count>` alone) makes `read` fail on `None`: `AttributeError` in Python, `TypeError` here.
- An error raised while a DTD is being read is reported as `NotXMLError`, not `CorruptedXMLError`: pyexpat drops every handler when one of them raises, and Biopython tells the two apart by whether a handler is still set. `ExpatParser` drops them the same way.
- The JATS DTD gives every `<article>` a default `xmlns:xsi`, which Biopython takes for an XML Schema, so a JATS article with its own DOCTYPE fails with `KeyError`. Inside a `pmc-articleset`, where the DTD is loaded by `<processing-meta>`, it reads.
- An `http://` DOCTYPE is refused with `ValueError: Expected secure URL to NCBI`, which rules out most replies saved before NCBI moved to `https://`.

### Differences from Python

- **Nothing is downloaded.** A DTD that is neither shipped nor registered raises `RuntimeError: Failed to access <file> at <url>`, which is what Biopython raises when its download fails. A missing XML Schema raises `URLError`.
- **Text is refused.** `read` and `parse` take a `Uint8Array` or anything with a `read()` that returns one. A string, or a handle whose reply was `text/plain`, raises `StreamModeError`, as a file opened in text mode does. There is no file system, so a string is not a path.
- **Repeatable keys are alphabetical.** A `DictionaryElement` starts with an empty list under each tag that may repeat. Biopython creates them by iterating a `frozenset`, whose order changes with `PYTHONHASHSEED`; the port sorts them, and the generator sorts Biopython's before recording.
- **DTD file names are matched exactly**, as on Linux. On macOS Biopython's lookup ignores case because the file system does.
- **Options are one object**, `{ validate, escape, ignoreErrors }`, where Python has three arguments.

## The stand-in for expat

`src/expat/` is a parser with pyexpat's shape — handlers are properties, set and cleared while it runs — so that `DataHandler` could be ported line for line. It is not a port of expat: the scanning is done by the XML scanner in `@biolibs/seqio`, run a step at a time (`XmlPullScanner`), and what is new is the part of expat that reads a DTD.

- `prolog-tok.ts` and `roles.ts` are ports of `prologTok` in `xmltok_impl.c` and of `xmlrole.c`: the tokens of a DTD and the grammar over them, state for state. A DTD that is not well-formed fails with expat's words at expat's line and column.
- `processor.ts` is the part of `doProlog` that acts on each token: entities, attribute lists, content models, conditional sections, parameter entities followed into their replacement text or handed to `ExternalEntityRefHandler`.
- What a DTD declares is fed back to the scanner: general entities are expanded in content and in attribute values, an attribute the tag leaves out takes its default, and a non-`CDATA` attribute has its value normalised.
- `ExpatParser.Parse(count, isFinal)` takes a byte count, not bytes: the document is given once to `setSource`, and `Parse` says how much more of it is now available.

`reference/golden/gen_expat_cases.py` records what real expat does — every handler call, in order — and `test/expat.test.ts` holds the stand-in to it.

## Source layout

```
packages/entrez/src/
  eutils.ts      the eight E-utilities; updateEcitmatchVariables
  request.ts     EntrezRequest, buildRequest, hasApiKey
  params.ts      constructParams, formatIds, toMap, Params, EMAIL_WARNING
  urlencode.ts   urlencode, quotePlus
  pytext.ts      pyText, pyTypeOf
  open.ts        open, EntrezHandle, throttle, contentSubtype
  transport.ts   Transport, Reply, fetchTransport
  settings.ts    settings
  errors.ts      HTTPError, URLError, UnicodeEncodeError, UnicodeDecodeError
```

```
packages/entrez/src/
  bundled.ts     openDtdFile, openXsdFile, registerDtd, registerXsd, clearRegisteredSchemas, bundledDtdNames
  data/          dtds.ts, xsds.ts — generated: the files Biopython ships, deflated
  parser/
    read.ts              read, parse, ReadOptions, XmlSource
    handler.ts           DataHandler
    element-handlers.ts  ElementHandlers — the start, end and character handlers
    schema.ts            Schema — elementDecl, parseXsd; Constructor; pyAssert
    elements.ts          the seven element classes; reprElement
    security.ts          verifySecurity, urlParts, dirname, basename
    errors.ts            NotXMLError, CorruptedXMLError, ValidationError, StreamModeError
  expat/
    parser.ts      ExpatParser, ExternalEntityParser
    processor.ts   PrologProcessor, DtdHost
    roles.ts       PrologState
    prolog-tok.ts  prologTok, ignoreSectionTok
    literals.ts    entity values, attribute defaults, character references, text declarations
    dtd.ts         Dtd, Entity, ContentModel, model
    chars.ts       character classes
    errors.ts      ExpatError
```

Golden cases, all in `packages/entrez/test/golden/`: `entrez.json` (`reference/golden/gen_entrez_cases.py`), `entrez-parser.json` (`gen_entrezparser_cases.py`) and `expat.json` (`gen_expat_cases.py`).
