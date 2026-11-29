/**
 * What Infernal's two readers share: `_BaseInfernalParser`.
 *
 * Infernal lists a query's matches by score, so the matches to one target need not be together. They are
 * gathered by target as they are read, and each target made a hit once the query's are all in.
 */
import { AssertionError } from "@biolibs/core";
import { setAttr } from "../io/attrs.js";
import { Hit, type HSP } from "../model/index.js";

/** What is known of a target, by Biopython's names for the attributes, in the order it was read. */
export type Attrs = Map<string, unknown>;

/** A query's hits so far: for each target what its first match said of it, and its matches. */
export type HitDict = Map<unknown, { attrs: Attrs; hsps: HSP[] }>;

/** Python's `assert`. */
export function pyAssert(condition: boolean): asserts condition {
  if (!condition) throw new AssertionError("");
}

/**
 * Add a match to the target it is a match to: `_add_hit_to_dict`.
 *
 * @param hitAttrs - What this match's line says of its target. @param hsp - The match. @param hitDict - The query's hits so far.
 * @throws AssertionError if a target is given a different query or description by a later match.
 * @example
 * ```ts
 * const hits: HitDict = new Map();
 * addHitToDict(new Map([["id", "tRNA"], ["query_id", "q"], ["description", "tRNA"]]), hsp, hits);
 * ```
 */
export function addHitToDict(hitAttrs: Attrs, hsp: HSP, hitDict: HitDict): void {
  const hid = hitAttrs.get("id");
  const known = hitDict.get(hid);
  if (known === undefined) hitDict.set(hid, { attrs: hitAttrs, hsps: [hsp] });
  else {
    pyAssert(known.attrs.get("query_id") === hitAttrs.get("query_id"));
    pyAssert(known.attrs.get("description") === hitAttrs.get("description"));
    known.hsps.push(hsp);
  }
}

/**
 * The hits, each made of its matches: `_hit_to_list`.
 *
 * @param hitDict - The query's hits, gathered.
 * @returns A `Hit` for each target, in the order the targets were first met.
 * @example
 * ```ts
 * hitToList(hits).length;   // how many targets
 * ```
 */
export function hitToList(hitDict: HitDict): Hit[] {
  return [...hitDict.values()].map((info) => {
    const hit = new Hit(info.hsps);
    for (const [attr, value] of info.attrs) setAttr(hit, attr, value);
    return hit;
  });
}
