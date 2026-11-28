/**
 * Replays the expat golden cases (reference/golden/gen_expat_cases.py).
 *
 * Each case is a document, the external entities it may ask for, and every handler call real expat made for
 * it, ending in the error if there was one. The stand-in is given the same handlers and must make the same
 * calls, in the same order, and fail with the same words at the same line and column.
 */
import { readFileSync } from "node:fs";
import { base64, sha1 } from "@biolibs/core";
import { type ContentModel, ExpatError, ExpatParser, openDtdFile } from "@biolibs/entrez";
import { describe, expect, it } from "vitest";

type Event = unknown[];
interface Case { kind: string; xml: string; files: Record<string, string>; chunk: number | null; ext: boolean; events: Event[] }
interface Bundled { name: string; count: number; sha1: string; error: Event | null }

const golden = JSON.parse(readFileSync(new URL("./golden/expat.json", import.meta.url), "utf8")) as {
  cases: Case[]; bundled: Bundled[]; after: { xml: string; calls: (Event | null)[] }[];
};
const latin1 = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const listed = (m: ContentModel): unknown => [m[0], m[1], m[2], m[3].map(listed)];

/** Parse as the generator does, recording every handler call. @returns The calls, the last being the error if there was one. */
function run(xml: Uint8Array, files: (systemId: string) => Uint8Array | string | null, chunk: number | null, ext: boolean): Event[] {
  const ev: Event[] = [];
  const p = new ExpatParser();
  p.XmlDeclHandler = (v, e, s) => ev.push(["X", v, e, s]);
  p.StartElementHandler = (n, a) => ev.push(["S", n, [...a]]);
  p.EndElementHandler = (n) => ev.push(["E", n]);
  p.CharacterDataHandler = (d) => ev.push(["C", d]);
  p.StartNamespaceDeclHandler = (pre, uri) => ev.push(["N+", pre, uri]);
  p.EndNamespaceDeclHandler = (pre) => ev.push(["N-", pre]);
  p.AttlistDeclHandler = (e, a, t, d, r) => ev.push(["ATT", e, a, t, d, r]);
  p.EntityDeclHandler = (n, pe, v, _b, s, pub, nn) => ev.push(["ENT", n, pe, v, s, pub, nn]);
  if (ext) {
    p.ExternalEntityRefHandler = (context, _base, systemId, publicId) => {
      ev.push(["EXT", systemId, publicId]);
      const data = files(systemId!);
      if (data === null) return 1;
      const sub = p.ExternalEntityParserCreate(context);
      sub.ElementDeclHandler = (n, m) => ev.push(["EL", n, listed(m)]);
      sub.AttlistDeclHandler = (e, a, t, d, r) => ev.push(["ATT", e, a, t, d, r]);
      sub.EntityDeclHandler = (n, pe, v, _b, s, pub, nn) => ev.push(["ENT", n, pe, v, s, pub, nn]);
      sub.ParseFile(data);
      return 1;
    };
  }
  try {
    if (chunk) {
      p.setSource(xml);
      for (let i = 0; i < xml.length; i += chunk) {
        const size = Math.min(chunk, xml.length - i);
        p.Parse(size, false);
        ev.push(["FED", i + size]);
      }
      p.Parse(0, true);
    } else p.ParseFile(xml);
  } catch (e) {
    if (!(e instanceof ExpatError)) throw e;
    ev.push(["ERR", e.reason, e.lineno, e.offset]);
  }
  const out: Event[] = [];
  for (const e of chunk ? ev.filter((x) => x[0] !== "C") : ev) {
    const last = out.at(-1);
    if (e[0] === "C" && last !== undefined && last[0] === "C") last[1] = (last[1] as string) + (e[1] as string);
    else out.push(e);
  }
  return out;
}

describe("expat stand-in: parity with pyexpat", () => {
  const kinds = [...new Set(golden.cases.map((c) => c.kind))];
  for (const kind of kinds) {
    const cases = golden.cases.filter((c) => c.kind === kind);
    it(`${kind} (${cases.length} cases)`, () => {
      for (const c of cases) {
        const got = run(latin1(c.xml), (id) => c.files[id] ?? null, c.chunk, c.ext);
        expect(got, `${c.xml}\n${JSON.stringify(c.files)}`).toEqual(c.events);
      }
    });
  }

  it("refuses every call once the document is over", () => {
    for (const { xml, calls } of golden.after) {
      const bytes = latin1(xml);
      const p = new ExpatParser();
      p.setSource(bytes);
      const got = [[bytes.length, true], [0, true], [0, false], [0, false]].map(([count, final]) => {
        try {
          p.Parse(count as number, final as boolean);
          return null;
        } catch (e) {
          if (!(e instanceof ExpatError)) throw e;
          return [e.reason, e.lineno, e.offset];
        }
      });
      expect(got, xml).toEqual(calls);
    }
  });

  it(`every DTD Biopython ships (${golden.bundled.length})`, () => {
    for (const b of golden.bundled) {
      const xml = new TextEncoder().encode(`<?xml version="1.0"?>\n<!DOCTYPE x SYSTEM "${b.name}">\n<x/>`);
      const events = run(xml, (id) => openDtdFile(id.split("/").at(-1)!), null, true);
      const last = events.at(-1)!;
      expect(last[0] === "ERR" ? last : null, b.name).toEqual(b.error);
      expect(events.length, b.name).toBe(b.count);
      const digest = Array.from(sha1(new TextEncoder().encode(JSON.stringify(events))), (x) => x.toString(16).padStart(2, "0")).join("");
      expect(digest, b.name).toBe(b.sha1);
    }
  });
});
void base64;
