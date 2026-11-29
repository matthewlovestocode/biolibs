/** Reading a report a line at a time, for the readers of text output that look ahead for a line they know. */
import { pyStrip, ValueError } from "@biolibs/core";
import type { TextHandle } from "./handle.js";

/** How many times the end of a file may be read before a reader is taken to be going round in circles. */
const PATIENCE = 10000;

/**
 * A handle that gives up on a reader which has stopped getting anywhere.
 *
 * Biopython's readers of text reports look for the next line they know by reading until they find it. In a
 * report that stops short there is no such line, and they read the end of the file for ever. Python has to be
 * interrupted; here the ten-thousandth read of the end is an error.
 *
 * @example
 * ```ts
 * const lines = new Lines(new TextHandle("one\n"));
 * lines.readline();      // "one\n"
 * lines.readForward();   // ""
 * ```
 */
export class Lines {
  private atEnd = 0;

  /** @param handle - The file. */
  constructor(private readonly handle: TextHandle) {}

  /**
   * The next line, whatever it is.
   *
   * @returns The line with its line end, or an empty string at the end of the file.
   * @throws ValueError once the end of the file has been read ten thousand times.
   */
  readline(): string {
    const line = this.handle.readline();
    if (line === "" && ++this.atEnd > PATIENCE) throw new ValueError("Unexpected end of file: the report stops before it is finished");
    return line;
  }

  /**
   * Read through whitespaces, return the first non-whitespace line: `read_forward`.
   *
   * @returns The line, or an empty string at the end of the file.
   */
  readForward(): string {
    for (;;) {
      const line = this.readline();
      // if line is empty or line has characters and stripping does not remove them, return the line
      if (!line || pyStrip(line)) return line;
    }
  }
}
