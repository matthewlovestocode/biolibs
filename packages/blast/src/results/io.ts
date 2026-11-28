/** `Bio.Blast.parse`, `read` and `write`: BLAST XML in, records out, and back again. */
import { ValueError } from "@biolibs/core";
import { StreamModeError } from "@biolibs/entrez";
import { type BlastSource, Records } from "./records-list.js";
import { RUN_ATTRIBUTES, type Record as BlastRecord } from "./records.js";
import { type BinaryTarget, type WritableRecords, XML2Writer, XMLWriter } from "./writers.js";

/**
 * Parse BLAST XML and return the records: `Bio.Blast.parse`.
 *
 * What comes back is an iterator over one {@link BlastRecord} per query, which can also be used as a list.
 * Both BLAST's XML formats are read — the original, and XML2 — and which it is is found from the file.
 *
 * @param source - The XML as bytes, or a handle that yields bytes; `qblast`'s results are such bytes. Not text:
 *   XML names its own encoding.
 * @param name - What to call the source in `records.source` and `repr`, where Python would have a file name.
 * @returns The records.
 * @throws StreamModeError if the source is text.
 * @throws NotXMLError or CorruptedXMLError if the XML goes wrong before the first record.
 * @example
 * ```ts
 * const records = parse(bytes);
 * records.program;   // "blastn"
 * for (const record of records) console.log(record.query?.id, record.length);
 * ```
 */
export function parse(source: BlastSource, name: string | null = null): Records {
  return new Records(source, name);
}

/**
 * Parse BLAST XML for a single query and return its record: `Bio.Blast.read`. The record also carries what
 * describes the run — `program`, `version`, `reference`, `db`, `param`, and `mbstat` if there is one.
 *
 * @param source - As for {@link parse}.
 * @param name - As for {@link parse}.
 * @returns The record.
 * @throws ValueError if the XML holds no record, or more than one.
 * @example
 * ```ts
 * const record = read(bytes);
 * record.query?.id;           // "Query_78041"
 * record.get(0).target.id;    // the best hit
 * ```
 */
export function read(source: BlastSource, name: string | null = null): BlastRecord {
  const records = parse(source, name);
  let record: BlastRecord;
  try {
    const first = records.next();
    if (first.done) throw new ValueError("No BLAST output found.");
    record = first.value;
    if (!records.next().done) throw new ValueError("BLAST output for more than one query found.");
  } finally {
    records.close();
  }
  for (const key of RUN_ATTRIBUTES) {
    const value = (records as unknown as { [k: string]: unknown })[key];
    if (value !== undefined) (record as unknown as { [k: string]: unknown })[key] = value;
  }
  return record;
}

/**
 * Write BLAST records as XML, and return the number of records: `Bio.Blast.write`.
 *
 * @param records - What {@link parse} returned, or anything that iterates over records and has the run's
 *   `program`, `version`, `reference`, `db` and `param`.
 * @param destination - Where to write: something with a `write` that takes bytes, and a `binary` flag set, as
 *   the `ByteWriter` of `@biolibs/align` has.
 * @param fmt - `"XML"` or `"XML2"`, in any case.
 * @returns How many records were written.
 * @throws ValueError for any other format; StreamModeError for a destination that is not binary.
 * @example
 * ```ts
 * const out = new ByteWriter();
 * write(parse(bytes), out, "XML2");
 * out.toBytes();
 * ```
 */
export function write(records: WritableRecords, destination: BinaryTarget & { binary?: boolean }, fmt = "XML"): number {
  const format = fmt.toUpperCase();
  if (format !== "XML" && format !== "XML2") throw new ValueError(`Unknown format ${format}; expected 'XML' or 'XML2'`);
  if (destination.binary !== true) throw new StreamModeError("File must be opened in binary mode for writing.");
  return (format === "XML" ? new XMLWriter(destination) : new XML2Writer(destination)).write(records);
}
