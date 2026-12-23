/**
 * Replays the recombination golden cases (reference/golden/gen_recombination_cases.py) recorded from pydna.
 *
 * These are the reactions an enzyme decides: Gateway, Cre-lox, homologous recombination, any recombinase
 * given its sites, and CRISPR. The engine underneath is the one `assembly2.test.ts` already pins down, so
 * what is compared here is what each reaction does with it — which assemblies count, what is filtered out,
 * what is refused, what is warned about, and the provenance each product carries, the guides included.
 */
import { readFileSync } from "node:fs";
import { captureWarnings } from "@biolibs/core";
import { Dseqrecord } from "@biolibs/dseqrecord";
import { Recombinase, RecombinaseCollection, gatewayOverlap } from "@biolibs/recombination";
import {
  Assembly, type AssemblySource, type EdgeAssembly, type Fragment, type GatewayReaction, Primer,
  assemblyIsMultiSite, commonFunctionExcisionOrInversionProducts, commonFunctionIntegrationProducts,
  commonHandleInsertionFragments, commonSubStrings, creLoxExcision, creLoxExcisionOrInversion,
  creLoxIntegration, crisprIntegration, gatewayAssembly, homologousRecombinationExcision,
  homologousRecombinationExcisionOrInversion, homologousRecombinationIntegration, recombinaseAssembly,
  recombinaseExcision, recombinaseExcisionOrInversion, recombinaseIntegration,
} from "@biolibs/assembly2";
import { describe, expect, it } from "vitest";

/** A fragment as the generator writes one. */
type Spec = { watson: string; circular: boolean; name: string;
              features: [number, number, number | null, string, string][] } | { primer: string; name: string };
/** A value, or the error it raised, with any warnings — the generator's `guard`. */
type Guarded<T> = ({ value: T } | { exc: { type: string; msg: string } }) & { warnings?: [string, string][] };

const golden = JSON.parse(readFileSync(new URL("./golden/recombination.json", import.meta.url), "utf8")) as
  Record<string, Record<string, unknown>[]>;

/** @param spec - A fragment, as the generator writes one. @returns The fragment. */
function build(spec: Spec): Fragment {
  if ("primer" in spec) return new Primer(spec.primer, spec.name, spec.name);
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

/** @param value - Anything. @returns It as the generator would record a location. */
const loc = (value: unknown): string | null => (value === null || value === undefined ? null : String(value));

/** @param fragment - An input. @param fragments - All of them. @returns Which one it is, or null. */
function indexOf(fragment: Fragment, fragments: readonly Fragment[]): number | null {
  const found = fragments.indexOf(fragment);
  if (found >= 0) return found;
  const key = (one: Fragment): string => `${one.seq?.toString() ?? ""}|${one.id ?? ""}|${one.name}|${one.constructor.name}`;
  const byValue = fragments.findIndex((one) => key(one) === key(fragment));
  return byValue >= 0 ? byValue : null;
}

/** @param record - A product. @param fragments - What went into it. @returns It as the generator records it. */
function snap(record: Dseqrecord, fragments: readonly Fragment[]): unknown {
  const source = record.source as AssemblySource | null;
  return {
    watson: record.dseq.watson, crick: record.dseq.crick, ovhg: record.dseq.ovhg, circular: record.circular,
    code: record.dseq.code, id: record.id, name: record.name, description: record.description,
    features: record.features.map((feature) => ({
      loc: loc(feature.location), type: feature.type,
      qualifiers: Object.fromEntries([...feature.qualifiers.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
    })),
    source: source === null ? null : {
      type: source.kind, circular: source.circular,
      input: source.input.map((input) => ({
        sequence: indexOf(input.sequence, fragments), rc: input.reverseComplemented,
        left: loc(input.leftLocation), right: loc(input.rightLocation),
      })),
    },
  };
}

/**
 * The arguments of a reaction, built, and every fragment they hold.
 *
 * An entry is either one fragment or a list of them, so that a genome and its inserts are built the same
 * way; the flat list is what a product's provenance is read against.
 *
 * @param args - The arguments, as the generator writes them.
 * @returns What to call the function with, and the fragments.
 */
function argumentsOf(args: unknown[]): { built: unknown[]; fragments: Fragment[] } {
  const built: unknown[] = [];
  const fragments: Fragment[] = [];
  for (const arg of args) {
    if (Array.isArray(arg)) {
      const made = (arg as Spec[]).map(build);
      built.push(made);
      fragments.push(...made);
    } else {
      const made = build(arg as Spec);
      built.push(made);
      fragments.push(made);
    }
  }
  return { built, fragments };
}

/** The recombinases each case names, built as the generator builds them. */
const RECOMBINASES: Record<string, [string, string, string, string][]> = {
  simple: [["ATGCCCTAAaaCT", "CAaaTTTTTTTCCCT", "s1", "s2"]],
  same: [["ATGaaGTA", "ATGaaGTA", "s1", "s2"]],
  ambiguous: [["ATGNNNaaTT", "CCNNaaTTGG", "s1", "s2"]],
  pair: [["AAaaTTC", "CCaaTTC", "s1", "s2"], ["GAccACC", "TCccAAC", "s3", "s4"]],
};

/** @param key - Which one a case names. @returns It, alone or as a collection. */
function recombinaseOf(key: string): Recombinase | RecombinaseCollection {
  const made = RECOMBINASES[key]!.map((sites) => new Recombinase(...sites));
  return made.length === 1 ? made[0]! : new RecombinaseCollection(made);
}

/** @param assemblies - Assemblies. @returns Them as the generator writes them. */
const edges = (assemblies: readonly EdgeAssembly[]): unknown[] =>
  assemblies.map((assembly) => assembly.map(([u, v, locU, locV]) => [u, v, loc(locU), loc(locV)]));

describe("Gateway cloning", () => {
  const cases = golden["gateway"]!;
  it(`makes what pydna makes (${cases.length} runs)`, () => {
    for (const one of cases) {
      const fragments = (one["frags"] as Spec[]).map(build);
      const options = one["kwargs"] as Record<string, unknown>;
      const reaction = one["reaction"] as GatewayReaction;
      const where = `${reaction} ${JSON.stringify(options)} on ${(one["frags"] as Spec[]).map((s) => s.name).join("+")}`;
      same(guard(() => gatewayAssembly(fragments, reaction, (options["greedy"] ?? false) as boolean,
                                      (options["circular_only"] ?? false) as boolean,
                                      (options["multi_site_only"] ?? false) as boolean)
                         .map((product) => snap(product, fragments))),
           one["result"], where);
    }
  });
});

describe("homologous recombination", () => {
  const cases = golden["homologous"]!;
  it(`makes what pydna makes (${cases.length} runs)`, () => {
    for (const one of cases) {
      const fn = one["fn"] as string;
      if (fn === "common_handle_insertion_fragments") {
        const run = (): unknown => {
          if (one["bad"] === "genome_not_a_record") {
            return commonHandleInsertionFragments("ACGT" as unknown as Dseqrecord, [new Dseqrecord("ACGT")]);
          }
          if (one["bad"] === "inserts_not_a_list") {
            return commonHandleInsertionFragments(new Dseqrecord("ACGT"), new Dseqrecord("ACGT") as unknown as Dseqrecord[]);
          }
          if (one["bad"] === "inserts_not_records") {
            return commonHandleInsertionFragments(new Dseqrecord("ACGT"), ["ACGT"] as unknown as Dseqrecord[]);
          }
          return commonHandleInsertionFragments(new Dseqrecord("ACGT"), []);
        };
        same(guard(run), one["result"], `common_handle_insertion_fragments ${String(one["bad"])}`);
        continue;
      }
      const { built, fragments } = argumentsOf(one["args"] as unknown[]);
      const limit = (one["kwargs"] as { limit?: number }).limit;
      const where = `${fn} limit=${String(limit)} on ${fragments.map((f) => f.name).join("+")}`;
      const run = (): unknown[] => {
        const made = fn === "homologous_recombination_integration"
          ? homologousRecombinationIntegration(built[0] as Dseqrecord, built[1] as Dseqrecord[], limit)
          : fn === "homologous_recombination_excision_or_inversion"
            ? homologousRecombinationExcisionOrInversion(built[0] as Dseqrecord, limit)
            : homologousRecombinationExcision(built[0] as Dseqrecord, limit);
        return made.map((product) => snap(product, fragments));
      };
      same(guard(run), one["result"], where);
    }
  });
});

describe("Cre-lox", () => {
  const cases = golden["crelox"]!;
  it(`makes what pydna makes (${cases.length} runs)`, () => {
    for (const one of cases) {
      const fn = one["fn"] as string;
      const { built, fragments } = argumentsOf(one["args"] as unknown[]);
      const where = `${fn} on ${fragments.map((f) => f.name).join("+")}`;
      const run = (): unknown[] => {
        const made = fn === "cre_lox_integration"
          ? creLoxIntegration(built[0] as Dseqrecord, built[1] as Dseqrecord[])
          : fn === "cre_lox_excision_or_inversion"
            ? creLoxExcisionOrInversion(built[0] as Dseqrecord)
            : creLoxExcision(built[0] as Dseqrecord);
        return made.map((product) => snap(product, fragments));
      };
      same(guard(run), one["result"], where);
    }
  });
});

describe("any recombinase", () => {
  const cases = golden["recombinase"]!;
  it(`makes what pydna makes (${cases.length} runs)`, () => {
    for (const one of cases) {
      const fn = one["fn"] as string;
      const { built, fragments } = argumentsOf(one["args"] as unknown[]);
      const recombinase = recombinaseOf(one["recombinase"] as string);
      const options = one["kwargs"] as { circular_only?: boolean };
      const where = `${fn} ${String(one["recombinase"])} on ${fragments.map((f) => f.name).join("+")}`;
      const run = (): unknown[] => {
        const made = fn === "recombinase_integration"
          ? recombinaseIntegration(built[0] as Dseqrecord, built[1] as Dseqrecord[], recombinase)
          : fn === "recombinase_excision_or_inversion"
            ? recombinaseExcisionOrInversion(built[0] as Dseqrecord, recombinase)
            : fn === "recombinase_excision"
              ? recombinaseExcision(built[0] as Dseqrecord, recombinase)
              : recombinaseAssembly(built[0] as Fragment[], recombinase, options.circular_only ?? false);
        return made.map((product) => snap(product, fragments));
      };
      same(guard(run), one["result"], where);
    }
  });
});

describe("CRISPR integration", () => {
  const cases = golden["crispr"]!;
  it(`makes what pydna makes (${cases.length} runs)`, () => {
    for (const one of cases) {
      const genome = build(one["genome"] as Spec) as Dseqrecord;
      const inserts = (one["inserts"] as Spec[]).map(build) as Dseqrecord[];
      const guides = (one["guides"] as Spec[]).map(build) as Primer[];
      const fragments: Fragment[] = [genome, ...inserts, ...guides];
      const limit = one["limit"] as number;
      const where = `crispr limit=${limit} on ${(one["genome"] as Spec).name}`;
      same(guard(() => crisprIntegration(genome, inserts, guides, limit)
                         .map((product) => snap(product, fragments))),
           one["result"], where);
    }
  });
});

describe("what the reactions are built from", () => {
  const cases = golden["helpers"]!;
  it(`answers as pydna does (${cases.length} cases)`, () => {
    for (const one of cases) {
      const fn = one["fn"] as string;
      if (fn === "assembly_is_multi_site") {
        const fragments = (one["frags"] as Spec[]).map(build);
        const recorded = JSON.stringify(one["assembly"]);
        if (fragments.length === 0) {
          same(guard(() => assemblyIsMultiSite([])), one["result"], "assembly_is_multi_site of nothing");
          continue;
        }
        // The assembly is rebuilt from the graph rather than from its text, so that the locations are
        // ones the engine itself made; the recorded edges say which of them this case is about.
        const reaction = one["reaction"] as GatewayReaction;
        const assembly = new Assembly(fragments, null,
                                      (x, y) => gatewayOverlap(x, y, reaction, false), false, true);
        const kind = one["kind"] as "linear" | "circular" | "insertion";
        const found = { linear: () => assembly.getLinearAssemblies(), circular: () => assembly.getCircularAssemblies(),
                        insertion: () => assembly.getInsertionAssemblies() }[kind]();
        const at = edges(found).findIndex((edge) => JSON.stringify(edge) === recorded);
        expect(at, `${kind} assembly ${recorded} is one the engine found`).toBeGreaterThanOrEqual(0);
        same(guard(() => assemblyIsMultiSite(found[at]!)), one["result"], `assembly_is_multi_site ${recorded}`);
        continue;
      }
      const fragments = (one["frags"] as Spec[]).map(build);
      const limit = one["limit"] as number;
      const where = `${fn} limit=${limit} on ${fragments.map((f) => f.name).join("+")}`;
      const run = (): unknown[] => {
        const made = fn === "common_function_integration_products"
          ? commonFunctionIntegrationProducts(fragments, limit, commonSubStrings)
          : commonFunctionExcisionOrInversionProducts(fragments[0] as Dseqrecord, limit, commonSubStrings);
        return made.map((product) => snap(product, fragments));
      };
      same(guard(run), one["result"], where);
    }
  });
});
