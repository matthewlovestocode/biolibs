/** Replays the Bio.Cluster golden cases (reference/golden/gen_cluster_cases.py). */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as Cluster from "../src/index.js";
import { Node, read, seed, sortSeed, Tree } from "../src/index.js";

type Exc = [type: string, msg: string];
type Result = { v?: unknown; exc?: Exc };
interface Case { fn: string; data: unknown; kw: { [k: string]: unknown }; seed?: [number, number]; after?: [number, number]; sortseed: number; r: Result }
interface TreeCase { nodes: [number, number, number?][] | null; ops: unknown[][]; made: Result; results: Result[] }
interface RecordCase { file: string; ops: [string, ...unknown[]][]; fields: Result; results: Result[] }
interface Golden { vals: { [k: string]: unknown }; cases: Case[]; trees: TreeCase[]; nodes: Result[]; node_args: (number | string)[][]; files: { [k: string]: string }; records: RecordCase[] }

const golden = JSON.parse(readFileSync(new URL("./golden/cluster.json", import.meta.url), "utf8")) as Golden;

/** The three floats JSON cannot hold, which the generator writes as words. */
const WORDS: { [k: string]: number } = { nan: NaN, inf: Infinity, "-inf": -Infinity };

/** An argument as the generator passed it: "@name" is a named value, and "nan" is NaN. */
function arg(x: unknown): unknown {
  if (typeof x === "string" && x.startsWith("@")) return arg(golden.vals[x.slice(1)]);
  if (Array.isArray(x)) return x.map(arg);
  return x === "nan" ? NaN : x;
}

/**
 * Where a result first differs from the recorded one, or null if it does not: floats are compared to 1e-12
 * (the C library uses fused multiply-add, which JavaScript does not have), everything else exactly.
 */
function differs(want: unknown, got: unknown, path = ""): string | null {
  const here = (): string => `${path || "result"}: want ${JSON.stringify(want)}, got ${JSON.stringify(got)}`;
  if (typeof want === "string" && want in WORDS && typeof got === "number") return Object.is(WORDS[want], got) ? null : here();
  if (typeof want === "number" && typeof got === "number") return want === got || Math.abs(want - got) <= 1e-12 * Math.max(1, Math.abs(want)) ? null : here();
  if (Array.isArray(want)) {
    if (!Array.isArray(got) || want.length !== got.length) return here();
    for (let i = 0; i < want.length; i++) { const d = differs(want[i], got[i], `${path}[${i}]`); if (d) return d; }
    return null;
  }
  if (want !== null && typeof want === "object") {
    if (got === null || typeof got !== "object" || Object.keys(want).length !== Object.keys(got).length) return here();
    for (const k of Object.keys(want)) { const d = differs((want as { [k: string]: unknown })[k], (got as { [k: string]: unknown })[k], `${path}.${k}`); if (d) return d; }
    return null;
  }
  return want === got ? null : here();
}

/** An exception as recorded: Python's TypeError and AttributeError are both a JavaScript TypeError, compared by kind only. */
function excOf(e: unknown): Exc {
  const err = e as Error;
  return err.name === "TypeError" || err.name === "AttributeError" ? ["TypeError", ""] : [err.name, err.message];
}

/** Call a function: what it returned, or what it raised. */
function attempt(fn: () => unknown): Result {
  try {
    return { v: fn() };
  } catch (e) {
    return { exc: excOf(e) };
  }
}

/** Fail with the two results side by side unless they are the same. */
function check(got: Result, want: Result, label: string): void {
  if (want.exc) want = { exc: want.exc[0] === "TypeError" || want.exc[0] === "AttributeError" ? ["TypeError", ""] : want.exc };
  const d = differs(want, got);
  if (d) expect.fail(`${label}\n  ${d.slice(0, 600)}`);
}

/** A tree as the generator records one: `[left, right, distance]` for each node. */
const nodesOf = (tree: Tree): number[][] => tree.nodes().map((n) => [n.left, n.right, n.distance]);

/** What the generator asks of every tree `treecluster` gives (its `tree_ops`). */
function treeOps(tree: Tree, n: number, order: number[]): unknown {
  const out: { [k: string]: unknown } = { nodes: nodesOf(tree), str: String(tree), len: tree.length, order };
  out.cut = Array.from({ length: n + 2 }, (_, k) => attempt(() => tree.cut(k)));
  out.cut_default = attempt(() => tree.cut());
  out.sort_default = attempt(() => tree.sort());
  out.after_default = nodesOf(tree);
  out.sort = attempt(() => tree.sort(order));
  out.after_sort = nodesOf(tree);
  out.get = [0, -1, n - 2, n - 1, -n].map((i) => attempt(() => { const node = tree.get(i); return [node.left, node.right, node.distance]; }));
  tree.scale();
  out.scaled = nodesOf(tree);
  return out;
}

/**
 * Whether a principal component analysis is the recorded one.
 *
 * A matrix of rank r has only r components that mean anything: the rest have an eigenvalue of zero, and
 * their directions are whatever rounding left, which is not the same in C and in JavaScript. Those are
 * checked for being zero, not for their direction.
 */
function pcaDiffers(want: [number[], number[][], number[][], number[]], got: [number[], number[][], number[][], number[]]): string | null {
  const [, wantCoords, wantPc, wantEig] = want;
  const [, coords, pc, eig] = got;
  const eps = 1e-9 * Math.max(1, wantEig[0]!);
  const real = wantEig.map((e) => e > eps);
  if (eig.length !== wantEig.length || eig.some((e, i) => Math.abs(e - wantEig[i]!) > eps)) return differs(wantEig, eig, "eigenvalues");
  // A component and its coordinates can both change sign without changing what they describe, and which
  // sign the decomposition settles on can turn on the last bit; give each component the recorded sign.
  for (let k = 0; k < eig.length; k++) {
    if (!real[k] || pc[k]!.reduce((dot, v, j) => dot + v * wantPc[k]![j]!, 0) >= 0) continue;
    pc[k] = pc[k]!.map((v) => -v);
    for (const row of coords) row[k] = -row[k]!;
  }
  const keepRows = (m: number[][]): number[][] => m.filter((_, i) => real[i]);
  const keepCols = (m: number[][]): number[][] => m.map((r) => r.filter((_, j) => real[j]));
  const noise = (m: number[][]): number[] => m.flatMap((r) => r.filter((_, j) => !real[j]));
  if (noise(coords).some((v) => Math.abs(v) > 1e-6 * Math.max(1, wantEig[0]!))) return "coordinates along a component with no variance are not zero";
  return differs(want[0], got[0], "columnmean") ?? differs(keepCols(wantCoords), keepCols(coords), "coordinates")
    ?? differs(keepRows(wantPc), keepRows(pc), "pc");
}

/** Call one of the package's functions as the generator called Bio.Cluster's. */
function run(c: Case): unknown {
  const data = arg(c.data) as never;
  const kw = Object.fromEntries(Object.entries(c.kw).map(([k, v]) => [k, arg(v)])) as never;
  const fn = (Cluster as unknown as { [k: string]: (data: never, kw: never) => unknown })[c.fn]!;
  const r = fn(data, kw);
  if (r instanceof Tree) {
    const want = c.r.v as { order: number[]; cut: unknown[] };
    return treeOps(r, want.cut.length - 2, want.order);
  }
  return r;
}

describe("Bio.Cluster functions", () => {
  const byFn = new Map<string, Case[]>();
  for (const c of golden.cases) byFn.set(c.fn, [...(byFn.get(c.fn) ?? []), c]);
  for (const [fn, cases] of byFn) {
    it(`${fn}: ${cases.length} calls`, () => {
      cases.forEach((c, i) => {
        const label = `${fn} #${i} ${JSON.stringify(c.data)} ${JSON.stringify(c.kw)}`;
        sortSeed(0);
        if (c.seed) seed(c.seed);
        const got = attempt(() => run(c));
        if (fn === "pca" && c.r.v && got.v) {
          const d = pcaDiffers(c.r.v as never, got.v as never);
          if (d) expect.fail(`${label}\n  ${d.slice(0, 600)}`);
        } else check(got, c.r, label);
        if (c.after) expect({ label, state: seed() }).toEqual({ label, state: c.after });
        expect({ label, sortseed: sortSeed() }).toEqual({ label, sortseed: c.sortseed });
      });
    });
  }
});

describe("Node and Tree", () => {
  it("shows a node as Python does", () => {
    golden.node_args.forEach((a, i) => {
      const [left, right, distance] = a.map((v) => (typeof v === "string" ? WORDS[v]! : v)) as [number, number, number?];
      check(attempt(() => String(new Node(left, right, distance))), golden.nodes[i]!, JSON.stringify(a));
    });
  });

  it(`builds trees from nodes and works on them: ${golden.trees.length} trees`, () => {
    for (const t of golden.trees) {
      const label = JSON.stringify(t.nodes);
      const build = (): Tree => (t.nodes === null ? new Tree() : new Tree(t.nodes.map((n) => new Node(n[0], n[1], n[2]))));
      check(attempt(() => String(build())), t.made, label);
      if (t.made.exc) continue;
      const tree = build();
      const got: Result[] = [];
      for (const op of t.ops) {
        if (op[0] === "cut") got.push(attempt(() => tree.cut(op[1] as number | undefined)));
        else if (op[0] === "sort") got.push(attempt(() => tree.sort(op[1] as number[] | undefined)));
        else if (op[0] === "scale") got.push(attempt(() => { tree.scale(); return null; }));
        else got.push(attempt(() => { const node = tree.get(op[1] as number); return [node.left, node.right, node.distance]; }));
        got.push({ v: [nodesOf(tree), String(tree), tree.length] });
      }
      got.forEach((g, i) => check(g, t.results[i]!, `${label} step ${i}`));
      expect(got.length).toBe(t.results.length);
    }
  });

  it("refuses what is not a list of nodes", () => {
    expect(() => new Tree("nodes" as never)).toThrow(new TypeError("Argument should be a list of Node objects"));
    expect(() => new Tree([new Node(0, 1), { left: 2, right: -1, distance: 1 }] as never)).toThrow(new TypeError("Row 1 in list is not a Node object"));
  });
});

describe("Record", () => {
  const FIELDS = ["uniqid", "expid", "geneid", "genename", "gweight", "gorder", "eweight", "eorder", "data", "mask"] as const;

  /** A clustering as `save` is given one in a case: none, a tree the record makes, or cluster numbers. */
  const clusters = (record: Cluster.Record, spec: { tree?: object; ids?: number[] } | null): Tree | number[] | null =>
    spec === null ? null : spec.tree ? record.treecluster(spec.tree) : spec.ids!;

  for (const c of golden.records) {
    it(`${c.file}: read, and ${c.ops.length} calls`, () => {
      const text = golden.files[c.file]!;
      check(attempt(() => { const r = read(text); return Object.fromEntries(FIELDS.map((f) => [f, r[f]])); }), c.fields, c.file);
      if (c.fields.exc) return;
      c.ops.forEach((op, i) => {
        const record = read(text);
        const label = `${c.file} ${JSON.stringify(op)}`;
        sortSeed(0);
        seed([424242, 242424]);
        const got = attempt(() => {
          if (op[0] === "save") {
            const files = record.save("job", clusters(record, op[1] as never), clusters(record, op[2] as never));
            return Array.from(files).sort((a, b) => (a[0] < b[0] ? -1 : 1));
          }
          const r = (record as unknown as { [k: string]: (kw: unknown) => unknown })[op[0]]!(op[1]);
          return r instanceof Tree ? nodesOf(r) : r;
        });
        check(got, c.results[i]!, label);
      });
    });
  }

  it("reads lines as well as text, and an empty record has nothing", () => {
    const text = golden.files.full!;
    expect(read(text.split("\n").slice(0, -1).map((l) => l + "\n"))).toEqual(read(text));
    expect(new Cluster.Record().data).toBeNull();
    expect(new Cluster.Record().uniqid).toBeNull();
  });
});
