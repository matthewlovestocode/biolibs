/**
 * Where this package writes to.
 *
 * Biopython's SCOP writers are handed an open file and call `write(line)` on it. Nothing here touches a
 * file system, so a writer is handed any object with a `write` method; {@link StringHandle} collects
 * what is written into a string.
 */

/** A writable text target: anything with a `write(text)` method. */
export interface WriteHandle {
  /** Take the next piece of text. @param text - What to write. */
  write(text: string): void;
}

/**
 * A {@link WriteHandle} that keeps everything written to it.
 *
 * @example
 * ```ts
 * const handle = new StringHandle();
 * scop.writeHie(handle);
 * handle.value;   // the whole HIE file
 * ```
 */
export class StringHandle implements WriteHandle {
  /** The pieces written so far. */
  private readonly parts: string[] = [];

  /** Take the next piece of text. @param text - What to write. */
  write(text: string): void {
    this.parts.push(text);
  }

  /** Everything written so far, run together. */
  get value(): string {
    return this.parts.join("");
  }

  /** Everything written so far. @returns The same text as {@link value}. */
  toString(): string {
    return this.value;
  }
}
