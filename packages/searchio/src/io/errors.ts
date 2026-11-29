/** The exceptions of Python's that the readers and writers raise and the core package has no name for. */
import { BioError } from "@biolibs/core";

/**
 * Python's `StopIteration`, which is what Biopython's XML writer lets out when it is given no query results
 * to write.
 *
 * @example
 * ```ts
 * new StopIteration().name;   // "StopIteration"
 * ```
 */
export class StopIteration extends BioError {
  /** @param message - Usually nothing, as in Python. */
  constructor(message = "") {
    super(message);
    this.name = "StopIteration";
  }
}
