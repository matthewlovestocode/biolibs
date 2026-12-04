/** How a record is written back in KEGG's layout: Biopython's `Bio.KEGG._wrap_kegg` and `_write_kegg`. */

import { RuntimeError } from "@biolibs/core";
import { splitlines } from "./py.js";

/** The width of the keyword field at the start of a line. */
export const KEGG_ITEM_LENGTH = 12;
/** The width of a whole line. */
export const KEGG_LINE_LENGTH = 80;
/** The width left for data after the keyword field. */
export const KEGG_DATA_LENGTH = KEGG_LINE_LENGTH - KEGG_ITEM_LENGTH;

/**
 * One way to break a line that is too long: at the last `splitstr` that fits.
 *
 * - `splitstr`: the text to break at
 * - `connect`: what the continuation starts with, after its indent
 * - `splitafter`: whether the break comes after `splitstr` and not before it
 * - `keep`: whether `splitstr` stays in the text, and is not swallowed by the break
 */
export type SplitRule = readonly [splitstr: string, connect: string, splitafter: boolean, keep: boolean];

/** How one kind of value is wrapped. */
export interface WrapRule {
  /** How many spaces a continuation line is indented by. */
  indent: number;
  /** What a continuation starts with when the line had to be cut at the width, no rule having applied. */
  connect: string;
  /** The places a line may be broken, tried in order. */
  rules: readonly SplitRule[];
}

/** The usual rule: break at a space, which the break swallows. */
export const defaultWrap = (indent: number): WrapRule => ({ indent, connect: "", rules: [[" ", "", true, false]] });

/** The rule for lists of structure identifiers: break after a double space, keeping it. */
export const structWrap = (indent: number): WrapRule => ({ indent, connect: "", rules: [["  ", "", true, true]] });

/** The rule for names: break after a space or a hyphen, marking the continuation with `$`. */
export const NAME_WRAP: WrapRule = { indent: 0, connect: "", rules: [[" ", "$", true, true], ["-", "$", true, true]] };

/** The rule for reactions: break after ` + ` or ` = ` if one fits, and otherwise as a name. */
export const RXN_WRAP: WrapRule = {
  indent: 0,
  connect: "",
  rules: [[" + ", "", true, true], [" = ", "", true, true], [" ", "$", true, true], ["-", "$", true, true]],
};

/**
 * Wrap one value to KEGG's data width: Biopython's `_wrap_kegg`.
 *
 * The value is broken at the last place a rule allows within the width, the rules being tried in order, and
 * cut at the width if none applies; what is left starts a new line with the rule's indent and connecting
 * text, and is wrapped in turn.
 *
 * Biopython's loop does not always end. When a continuation is indented and what follows the indent has
 * nowhere to break, the only break found is inside the indent itself, and the same line comes round again
 * for ever. That is reported here as an error.
 *
 * @param line - The value.
 * @param rule - How to break it.
 * @param maxWidth - The width to wrap to.
 * @returns The value with `\n` at each break.
 * @throws {@link RuntimeError} where Biopython would never return.
 */
export function wrapKegg(line: string, rule: WrapRule, maxWidth = KEGG_DATA_LENGTH): string {
  let wrapped = "";
  const indent = " ".repeat(rule.indent);
  for (;;) {
    if (line.length <= maxWidth) return wrapped + line;
    const before = line;
    let didSplit = false;
    for (const [splitstr, connect, splitafter, keep] of rule.rules) {
      const to = splitafter ? maxWidth : maxWidth + splitstr.length;
      // Python's `rfind(sub, 0, to)`: the match has to lie wholly before `to`.
      let at = line.slice(0, to).lastIndexOf(splitstr);
      if (at > -1) {
        if (splitafter && keep) at += splitstr.length;
        wrapped += line.slice(0, at) + "\n";
        if (!keep) at += splitstr.length;
        line = indent + connect + line.slice(at);
        didSplit = true;
        break;
      }
    }
    if (!didSplit) {
      wrapped += line.slice(0, maxWidth) + "\n";
      line = indent + rule.connect + line.slice(maxWidth);
    }
    if (line === before) throw new RuntimeError("Bio.KEGG's line wrapping never finishes for this value: a continuation line has nowhere to break but in its own indent");
  }
}

/**
 * Write one item of a record: Biopython's `_write_kegg`.
 *
 * @param item - The keyword, written on the first line only.
 * @param info - The values, already wrapped; each may hold several lines.
 * @param indent - The width of the keyword field.
 * @returns The lines, each ended with `\n`; nothing at all if there are no values.
 */
export function writeKegg(item: string, info: readonly string[], indent = KEGG_ITEM_LENGTH): string {
  let s = "";
  for (const line of info) {
    for (const partial of splitlines(line)) {
      s += item.padEnd(indent) + partial + "\n";
      item = "";
    }
  }
  return s;
}
