/**
 * A file held in memory, with a position: Python's `io.BytesIO`, as far as BGZF uses one.
 *
 * Biopython reads and writes BGZF through a file handle, and some of what it does is only visible through
 * one: where the handle stands when a reader is made, where a writer's blocks land, what a closed handle
 * says. Nothing in these packages touches a file system, so this is the handle.
 */
import { ValueError } from "@biolibs/core";
import { UnsupportedOperation } from "./errors.js";

/** What Python says of any use of a closed `BytesIO`. */
const CLOSED = "I/O operation on closed file.";

/**
 * A growable run of bytes with a read/write position.
 *
 * It differs from Python's in one way: {@link BytesIO.getvalue} still answers after {@link BytesIO.close},
 * because a {@link BgzfWriter} closes its handle when it is closed and the bytes are wanted afterwards.
 *
 * @example
 * ```ts
 * const h = new BytesIO(Uint8Array.of(1, 2, 3, 4));
 * h.read(2);        // Uint8Array [ 1, 2 ]
 * h.tell();         // 2
 * h.seek(0);
 * h.write(Uint8Array.of(9));
 * h.getvalue();     // Uint8Array [ 9, 2, 3, 4 ]
 * ```
 */
export class BytesIO {
  private buf: Uint8Array;
  private size: number;
  private pos = 0;
  /** Whether {@link BytesIO.close} has been called. */
  closed = false;

  /** @param initial - What the file holds to begin with; it is copied. The position starts at 0. */
  constructor(initial: Uint8Array = new Uint8Array(0)) {
    this.buf = initial.slice();
    this.size = initial.length;
  }

  /** @throws {@link ValueError} if the handle is closed. */
  private open(): void {
    if (this.closed) throw new ValueError(CLOSED);
  }

  /**
   * Read from the position, and move it on.
   *
   * @param n - How many bytes at most; a negative number, or nothing, reads to the end.
   * @returns The bytes, fewer than asked for at the end of the file.
   * @throws {@link ValueError} if the handle is closed.
   */
  read(n = -1): Uint8Array {
    this.open();
    const from = Math.min(this.pos, this.size);
    const to = n < 0 ? this.size : Math.min(from + n, this.size);
    this.pos = Math.max(this.pos, to);
    return this.buf.slice(from, to);
  }

  /**
   * Write at the position, over what is there and past the end if need be, and move the position on.
   *
   * @param data - The bytes to write. A position past the end leaves zeros in between.
   * @returns How many bytes were written.
   * @throws {@link ValueError} if the handle is closed.
   */
  write(data: Uint8Array): number {
    this.open();
    if (data.length === 0) return 0;
    const end = this.pos + data.length;
    if (end > this.buf.length) {
      let room = Math.max(this.buf.length, 1024);
      while (room < end) room *= 2;
      const bigger = new Uint8Array(room);
      bigger.set(this.buf.subarray(0, this.size));
      this.buf = bigger;
    }
    if (this.pos > this.size) this.buf.fill(0, this.size, this.pos);
    this.buf.set(data, this.pos);
    this.pos = end;
    this.size = Math.max(this.size, end);
    return data.length;
  }

  /**
   * Move the position.
   *
   * @param pos - Where to, from the start of the file; it may be past the end.
   * @returns The new position.
   * @throws {@link ValueError} for a negative position, or if the handle is closed.
   */
  seek(pos: number): number {
    this.open();
    if (pos < 0) throw new ValueError(`negative seek value ${pos}`);
    this.pos = pos;
    return pos;
  }

  /** @returns The position. @throws {@link ValueError} if the handle is closed. */
  tell(): number {
    this.open();
    return this.pos;
  }

  /** Does nothing, there being nowhere for the bytes to go. @throws {@link ValueError} if the handle is closed. */
  flush(): void {
    this.open();
  }

  /** Close the handle. Closing it again does nothing. */
  close(): void {
    this.closed = true;
  }

  /** @returns A copy of everything the file holds, whether or not it has been closed. */
  getvalue(): Uint8Array {
    return this.buf.slice(0, this.size);
  }

  /** @throws {@link UnsupportedOperation} always: there is no file descriptor behind this. */
  fileno(): number {
    throw new UnsupportedOperation("fileno");
  }
}
