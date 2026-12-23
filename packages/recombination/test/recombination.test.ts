/**
 * Replays the recombinase golden cases (reference/golden/gen_recombinase_cases.py) recorded from pydna.
 *
 * Each layer is compared on its own, so that a difference shows up where it starts: the pattern a site
 * is turned into, what that pattern matches, the tables themselves, then the overlaps, the sites found,
 * the features written, and what Cas9 makes of a guide. The **order** is compared too — it is the order
 * the assembly engine will join fragments in.
 */
import { readFileSync } from "node:fs";
import { captureWarnings } from "@biolibs/core";
import { Dseqrecord } from "@biolibs/dseqrecord";
import type { Location } from "@biolibs/seqfeature";
import {
  GATEWAY_CONSERVATIVE_SITES, GATEWAY_GREEDY_SITES, LOXP_SEQUENCE, Recombinase, RecombinaseCollection,
  ambiguousBaseCodes, annotateGatewaySites, annotateLoxPSites, cas9, casCutsites, computeRegexSite,
  creLoxPOverlap, dseqrecordFinditer, findGatewaySites, findLoxPSites, gatewayOverlap, getRegexDict,
  homologyOffsetAndLength,
  loxPConsensus, loxPDict, loxPRegex, loxPSequences, protospacer, recombinaseDict,
} from "@biolibs/recombination";
import { describe, expect, it } from "vitest";

/** A molecule as the generator writes one. */
interface Spec { watson: string; circular: boolean; name: string;
                 features: [number, number, number | null, string, string][] }
/** A value, or the error it raised, with any warnings — the generator's `guard`. */
type Guarded<T> = ({ value: T } | { exc: { type: string; msg: string } }) & { warnings?: [string, string][] };

const golden = JSON.parse(readFileSync(new URL("./golden/recombination.json", import.meta.url), "utf8")) as
  Record<string, Record<string, unknown>[]>;

/** @param spec - A molecule, as the generator writes one. @returns The molecule. */
function build(spec: Spec): Dseqrecord {
  const record = new Dseqrecord(spec.watson, spec.circular, undefined, spec.name, spec.name);
  for (const [start, end, strand, type, label] of spec.features) {
    record.addFeature(start, end, null, type, strand as 1 | -1 | 0 | null, { label: [label] });
  }
  return record;
}

/** @param fn - What to run. @returns Its value or its error, with any warnings, as the generator records it. */
function guard<T>(fn: () => T): Guarded<unknown> {
  const { result, error, warnings } = captureWarnings(fn);
  const out: Guarded<unknown> = error === undefined
    ? { value: result }
    : { exc: { type: (error as Error).name, msg: (error as Error).message } };
  if (warnings.length > 0) out.warnings = warnings.map((one) => [one.category, one.message] as [string, string]);
  return out;
}

/** @param got - What the port gave. @param want - What pydna gave. @param what - Where to say it went wrong. */
function same(got: Guarded<unknown>, want: unknown, what: string): void {
  expect(got, what).toEqual(want);
}

/** @param found - What a `find` returned. @returns It as the generator records one: pairs, in order. */
const listed = (found: Map<string, Location[]>): unknown[] =>
  [...found].map(([name, locations]) => [name, locations.map((one) => String(one))]);

/** @param record - A molecule. @returns Its features as the generator records them. */
const features = (record: Dseqrecord): unknown[] => record.features.map((feature) => ({
  loc: String(feature.location), type: feature.type,
  qualifiers: Object.fromEntries([...feature.qualifiers.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
}));

/** @param one - A case naming a recombinase's sites. @returns The recombinase. */
const recombinaseOf = (one: Record<string, unknown>): Recombinase =>
  new Recombinase(one["site1"] as string, one["site2"] as string, "s1", "s2");

describe("a site as a pattern", () => {
  const cases = golden["regex"]!;
  it(`is the pattern pydna computes (${cases.length} cases)`, () => {
    for (const one of cases) {
      if (one["fn"] === "compute_regex_site") {
        same(guard(() => computeRegexSite(one["site"] as string)), one["result"], `site ${String(one["site"])}`);
        continue;
      }
      const record = build(one["seq"] as Spec);
      same(guard(() => dseqrecordFinditer(one["pattern"] as string, record)
                         .map((match) => [match.start, match.end, match.text])),
           one["result"], `finditer ${String(one["pattern"]).slice(0, 40)} on ${(one["seq"] as Spec).name}`);
    }
  });
});

describe("the site tables", () => {
  const cases = golden["tables"]!;
  it(`are pydna's own, base for base (${cases.length} tables)`, () => {
    for (const one of cases) {
      const run = (): unknown => {
        if (one["name"] === "loxP") {
          return {
            LOXP_SEQUENCE, loxP_sequences: [...loxPSequences], loxP_consensus: loxPConsensus,
            loxP_regex: [...loxPRegex], loxP_dict: loxPDict, ambiguous_base_dict: ambiguousBaseCodes,
            regex_dict: Object.fromEntries(Object.entries(getRegexDict(loxPDict)).map(([name, patterns]) =>
              [name, { forward_regex: patterns.forwardRegex, reverse_regex: patterns.reverseRegex }])),
          };
        }
        if (one["name"] === "gateway") {
          return Object.fromEntries((["BP", "LR"] as const).map((reaction) => [reaction,
            Object.fromEntries((["conservative", "greedy"] as const).map((mode) => [mode,
              recombinaseDict[reaction][mode].recombinases.map((rec) =>
                [rec.site1, rec.site2, rec.site1Name, rec.site2Name, rec.name])]))]));
        }
        return { scaffold: cas9.scaffold, pam: cas9.pam, size: cas9.size, fst5: cas9.fst5,
                 fst3: cas9.fst3, ovhg: cas9.ovhg };
      };
      same(guard(run), one["result"], `table ${String(one["name"])}`);
    }
  });

  it("holds the same att sites in both readings", () => {
    // The two readings differ only in attP, which is what makes the greedy one greedy.
    for (const [name, site] of Object.entries(GATEWAY_CONSERVATIVE_SITES)) {
      if (name.startsWith("attP")) expect(GATEWAY_GREEDY_SITES[name], name).not.toEqual(site);
      else expect(GATEWAY_GREEDY_SITES[name], name).toEqual(site);
    }
  });
});

describe("a recombinase", () => {
  const cases = golden["recombinase"]!;
  it(`behaves as pydna's does (${cases.length} cases)`, () => {
    for (const one of cases) {
      const where = `${String(one["fn"])} ${String(one["site1"])} / ${String(one["site2"])}`;
      if (one["fn"] === "init") {
        same(guard(() => recombinaseOf(one).repr()), one["result"], where);
        continue;
      }
      if (one["fn"] === "homology") {
        same(guard(() => homologyOffsetAndLength(one["site1"] as string)), one["result"], where);
        continue;
      }
      if (one["fn"] === "model") {
        same(guard(() => new Recombinase(one["site1"] as string, one["site2"] as string, "s1", "s2",
                                         one["name"] as string).toOpenCloningModel()),
             one["result"], where);
        continue;
      }
      if (one["fn"] === "reverse" || one["fn"] === "reverse_named") {
        const [first, second] = one["names"] as [string, string];
        same(guard(() => one["fn"] === "reverse"
                           ? new Recombinase(one["site1"] as string, one["site2"] as string, first, second)
                               .getReverseRecombinase().repr()
                           : new Recombinase(one["site1"] as string, one["site2"] as string, "attB", "attP")
                               .getReverseRecombinase("x", "y").repr()),
             one["result"], `${where} ${first}/${second}`);
        continue;
      }
      if (one["fn"] === "annotate_existing") {
        // This case's recombinase keeps the default site names, which is what it labels the features.
        const recombinase = new Recombinase(one["site1"] as string, one["site2"] as string);
        const already = recombinase.annotate(build(one["x"] as Spec));
        same(guard(() => features(recombinase.annotate(already))), one["result"], where);
        continue;
      }
      const recombinase = recombinaseOf(one);
      const x = build(one["x"] as Spec);
      const y = build(one["y"] as Spec);
      same(guard(() => recombinase.overlap(x, y).map((match) => [...match])), one["result"], `${where} overlap`);
      same(guard(() => listed(recombinase.find(x))), one["find"], `${where} find`);
      same(guard(() => features(recombinase.annotate(x))), one["annotate"], `${where} annotate`);
      same(guard(() => features(recombinase.annotate(recombinase.annotate(x)))), one["annotate_twice"],
           `${where} annotate twice`);
      same(guard(() => features(x)), one["untouched"], `${where} the original is untouched`);
    }
  });
});

describe("a collection of recombinases", () => {
  const cases = golden["collection"]!;
  it(`answers as one does (${cases.length} cases)`, () => {
    for (const one of cases) {
      if (one["fn"] === "model") {
        const collection = new RecombinaseCollection((one["sites"] as [string, string, string, string][])
          .map((sites) => new Recombinase(...sites)));
        same(guard(() => collection.toOpenCloningModel()), one["result"], "collection model");
        continue;
      }
      if (one["fn"] === "init") {
        const run = (): unknown => {
          if (one["bad"] === "empty") return new RecombinaseCollection([]);
          if (one["bad"] === "not_a_list") {
            return new RecombinaseCollection(new Recombinase("AAaaTTC", "CCaaTTC") as unknown as Recombinase[]);
          }
          return new RecombinaseCollection(["AAaaTTC"] as unknown as Recombinase[]);
        };
        same(guard(run), one["result"], `collection ${String(one["bad"])}`);
        continue;
      }
      const collection = new RecombinaseCollection((one["sites"] as [string, string, string, string][])
        .map((sites) => new Recombinase(...sites)));
      const record = build(one["seq"] as Spec);
      const partner = new Dseqrecord("tttCCAATTCggg", false, undefined, "partner", "partner");
      const where = `collection on ${(one["seq"] as Spec).name}`;
      same(guard(() => collection.overlap(record, partner).map((match) => [...match])), one["overlap"], `${where} overlap`);
      same(guard(() => listed(collection.find(record))), one["find"], `${where} find`);
      same(guard(() => features(collection.annotate(record))), one["annotate"], `${where} annotate`);
    }
  });
});

describe("Cre and lox", () => {
  const cases = golden["crelox"]!;
  it(`finds what pydna finds (${cases.length} pairs)`, () => {
    for (const one of cases) {
      const x = build(one["x"] as Spec);
      const y = build(one["y"] as Spec);
      const where = `${(one["x"] as Spec).name} / ${(one["y"] as Spec).name}`;
      same(guard(() => creLoxPOverlap(x, y).map((match) => [...match])), one["overlap"], `${where} overlap`);
      same(guard(() => creLoxPOverlap(y, x).map((match) => [...match])), one["reverse"], `${where} reversed`);
      same(guard(() => listed(findLoxPSites(x))), one["find"], `${where} find`);
      same(guard(() => features(annotateLoxPSites(build(one["x"] as Spec)))), one["annotate"], `${where} annotate`);
    }
  });
});

describe("Gateway att sites", () => {
  const cases = golden["gateway"]!;
  it(`are found where pydna finds them (${cases.length} cases)`, () => {
    for (const one of cases) {
      const x = build(one["x"] as Spec);
      const y = build(one["y"] as Spec);
      const reaction = one["reaction"] as "BP" | "LR";
      const greedy = one["greedy"] as boolean;
      const where = `${reaction}${greedy ? " greedy" : ""} on ${(one["x"] as Spec).name}/${(one["y"] as Spec).name}`;
      same(guard(() => gatewayOverlap(x, y, reaction, greedy).map((match) => [...match])), one["overlap"],
           `${where} overlap`);
      same(guard(() => listed(findGatewaySites(x, greedy))), one["find"], `${where} find`);
      same(guard(() => features(annotateGatewaySites(x, greedy))), one["annotate"], `${where} annotate`);
    }
  });
});

describe("Cas9", () => {
  const cases = golden["crispr"]!;
  it(`cuts where pydna says it cuts (${cases.length} cases)`, () => {
    for (const one of cases) {
      const guide = one["guide"] as string;
      if (one["fn"] === "enzyme") {
        const enzyme = new cas9(guide);
        same(guard(() => ({ repr: enzyme.repr(), str: enzyme.toString(), compsite: enzyme.compsite,
                            protospacer: enzyme.protospacer })),
             one["result"], `enzyme ${guide}`);
        continue;
      }
      if (one["fn"] === "search_not_a_sequence") {
        same(guard(() => new cas9("ttcaatgcaaacagtaatga").search("ACGT" as unknown as never)),
             one["result"], "search of a plain string");
        continue;
      }
      if (one["fn"] === "protospacer") {
        const construct = build(one["construct"] as Spec);
        same(guard(() => protospacer(construct)), one["result"], `protospacer of ${(one["construct"] as Spec).name}`);
        continue;
      }
      const record = build(one["seq"] as Spec);
      const where = `${guide} on ${(one["seq"] as Spec).name}`;
      same(guard(() => new cas9(guide).search(record.dseq, true)), one["linear"], `${where} linear`);
      same(guard(() => new cas9(guide).search(record.dseq, false)), one["circular"], `${where} circular`);
      same(guard(() => casCutsites(record.dseq, new cas9(guide))
                         .map((cut) => [[cut.watson, cut.ovhg], String(cut.enzyme)])),
           one["cutsites"], `${where} cutsites`);
    }
  });
});
