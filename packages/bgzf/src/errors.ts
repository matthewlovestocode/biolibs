/** The exceptions of Python's that `Bio.bgzf` lets out and the core package has no name for. */
import { BioError, ValueError } from "@biolibs/core";

/**
 * Python's `struct.error`: a field was read from fewer bytes than it needs, or a number does not fit the
 * field it is being written to. A BGZF file that is cut short inside a block header usually ends this way.
 *
 * Its `name` is `"error"`, which is what Python calls the class.
 *
 * @example
 * ```ts
 * new StructError("unpack requires a buffer of 4 bytes").name;   // "error"
 * ```
 */
export class StructError extends BioError {
  /** @param message - Python's wording. */
  constructor(message: string) {
    super(message);
    this.name = "error";
  }
}

/**
 * Python's `StopIteration`, which {@link BgzfReader.nextLine} raises when there are no more lines.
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

/**
 * Python's `io.UnsupportedOperation`, which a file held in memory raises when asked for a file descriptor.
 *
 * @example
 * ```ts
 * new UnsupportedOperation("fileno").name;   // "UnsupportedOperation"
 * ```
 */
export class UnsupportedOperation extends ValueError {
  /** @param message - The operation's name. */
  constructor(message: string) {
    super(message);
    this.name = "UnsupportedOperation";
  }
}

/**
 * Python's `UnicodeEncodeError`: text given to a {@link BgzfWriter} had a character outside Latin-1.
 *
 * @example
 * ```ts
 * new UnicodeEncodeError("'latin-1' codec can't encode character '\\u0100' in position 0: ordinal not in range(256)").name;
 * // "UnicodeEncodeError"
 * ```
 */
export class UnicodeEncodeError extends ValueError {
  /** @param message - Python's wording. */
  constructor(message: string) {
    super(message);
    this.name = "UnicodeEncodeError";
  }
}
