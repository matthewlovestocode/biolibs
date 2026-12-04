/** The one error this package adds to those in `@biolibs/core`. */

import { BioError } from "@biolibs/core";

/**
 * Mirrors Python's `StopIteration`, which `read` raises when its input holds no record: Biopython asks the
 * parser for the first record with `next()` and lets the exception out.
 */
export class StopIteration extends BioError {
  /** @param message - Python gives it none. */
  constructor(message = "") {
    super(message);
    this.name = "StopIteration";
  }
}
