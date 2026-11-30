/**
 * Runs every code block in this package's README, so the published examples cannot drift.
 *
 * Each `it` mirrors one section; the assertions are the outputs the README prints as comments.
 */
import { BgzfReader, BgzfWriter, bgzfBlocks, makeVirtualOffset, splitVirtualOffset } from "@biolibs/bgzf";
import { describe, expect, it } from "vitest";

/** The file the README's reading section writes first. */
function example(): Uint8Array {
  const writer = new BgzfWriter();
  writer.write(">seq1\nACGT\n>seq2\nTTGA\n");
  writer.close();
  return writer.getvalue();
}

describe("the README's examples", () => {
  it("Reading", () => {
    const file = example();
    const reader = new BgzfReader(file);
    expect(reader.readline()).toBe(">seq1\n");
    const here = reader.tell();
    expect(here).toBe(6);
    expect(reader.readline()).toBe("ACGT\n");
    expect([...reader]).toEqual([">seq2\n", "TTGA\n"]);
    reader.seek(here);
    expect(reader.read(4)).toBe("ACGT");
    expect(new BgzfReader(file, { mode: "rb" }).read(5)).toEqual(Uint8Array.of(62, 115, 101, 113, 49));
  });

  it("Writing", () => {
    const writer = new BgzfWriter(undefined, { compresslevel: 9 });
    writer.write("first record\n");
    expect(writer.tell()).toBe(13);
    writer.flush();
    expect(writer.tell()).toBe(2686976);
    writer.write(Uint8Array.of(1, 2, 3));
    writer.close();
    const file = writer.getvalue();
    expect([...bgzfBlocks(file)].map((b) => b[3])).toEqual([13, 3, 0]);
  });

  it("Blocks and virtual offsets", () => {
    expect([...bgzfBlocks(example())]).toEqual([[0, 48, 0, 22], [48, 28, 22, 0]]);
    expect(makeVirtualOffset(48, 0)).toBe(3145728);
    expect(splitVirtualOffset(3145728)).toEqual([48, 0]);
  });
});
