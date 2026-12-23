/**
 * Replays the Bio.SCOP golden cases (reference/golden/gen_scop_cases.py).
 *
 * The files every case is built from are the golden file's own first entry, so there is no second copy
 * of them here to drift. The `sql` cases carry the statements Biopython sent, in order, with the rows
 * it was answered with: the cursor below hands those rows back and insists on the same statement and
 * the same parameters each time, so the port is held to Biopython's SQL without either of us needing a
 * database.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  Astral, Cla, Des, Dom, Domain, Hie, Node, Raf, Residues, Scop, StringHandle, astralBibIds,
  astralEvToFile, astralEvToSql, cmpSccs, nodeCodeDict, nodeCodeOrder, parseDomain,
  type DbCursor, type DbHandle, type DirectoryFiles,
} from "@biolibs/scop";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

const cases: Json[] = JSON.parse(readFileSync(new URL("./golden/scop.json", import.meta.url), "utf8"));

/** The texts and the directory every case works from, recorded by the generator. */
const F: Json = cases[0]!.value;

/** The files of a release, keyed by the path they would have on disk. */
const DIR: DirectoryFiles = F.dir;

/** The text a case names, for the cases that take one of the fixture files. */
const text = (which: string): string => (which === "empty" ? "" : which === "comment" ? "# just a comment\n"
  : which === "cla-no-comments" ? (F.cla as string).split("\n").slice(1).join("\n") : (F[which] as string));

// --- the encoders, which mirror the generator's -----------------------------------------------------

/** A {@link Residues} as the generator records one. */
const encResidues = (r: Residues | null | undefined): Json =>
  r === null || r === undefined ? null
    : { pdbid: r.pdbid, fragments: r.fragments.map((f) => [...f]), str: String(r) };

/** A CLA record. */
const encCla = (rec: Cla.Record): Json => ({
  sid: rec.sid, residues: encResidues(rec.residues), sccs: rec.sccs, sunid: rec.sunid,
  hierarchy: Object.fromEntries(Object.entries(rec.hierarchy).map(([k, v]) => [k, String(v)])),
  str: String(rec),
});

/** A DES record. */
const encDes = (rec: Des.Record): Json => ({
  sunid: rec.sunid, nodetype: rec.nodetype, sccs: rec.sccs, name: rec.name,
  description: rec.description, str: String(rec),
});

/** A DOM record. Its `residues` starts life as an empty list rather than a {@link Residues}. */
const encDom = (rec: Dom.Record): Json => ({
  sid: rec.sid, residues: rec.residues instanceof Residues ? encResidues(rec.residues) : null,
  hierarchy: rec.hierarchy, str: String(rec),
});

/** A HIE record. */
const encHie = (rec: Hie.Record): Json => ({
  sunid: String(rec.sunid), parent: String(rec.parent), children: rec.children.map(String),
  str: String(rec),
});

/** A RAF sequence map. */
const encSeqMap = (sm: Raf.SeqMap | null): Json =>
  sm === null ? null : {
    pdbid: sm.pdbid, datestamp: sm.pdbDatestamp, version: sm.version, flags: sm.flags,
    res: sm.res.map((r) => [r.chainid, r.resid, r.atom, r.seqres]),
  };

/**
 * One node of the hierarchy.
 *
 * The fields are filled in the order the generator fills them -- the string form before the parent and
 * the children -- because with a database behind the node each of those sends its own statements, and
 * the `sql` cases check the order they arrive in.
 */
const encNode = (n: Node | null | undefined): Json => {
  if (n === null || n === undefined) return null;
  const out: Json = { sunid: String(n.sunid), sccs: n.sccs, type: n.type, description: n.description };
  out.str = String(n);
  const parent = n.parent;
  out.parent = parent === null || parent === "" ? null
    : String(parent instanceof Node ? parent.sunid : parent);
  out.children = n.children.map((c) => String(c instanceof Node ? c.sunid : c));
  if (n instanceof Domain) {
    out.sid = n.sid;
    out.residues = encResidues(n.residues);
  }
  return out;
};

/** An exception as the generator records one: its name, and the message where Python fixes the wording. */
const encError = (e: unknown): Json => {
  const err = e as { name: string; message: string };
  return { error: err.name, message: err.message };
};

/** A value, or the exception it raised, in the shape the generator's inner `try` records. */
function tried(fn: () => Json): Json {
  try {
    return fn();
  } catch (e) {
    return encError(e);
  }
}

// --- the database stub ------------------------------------------------------------------------------

/** One cell of a parameter list, as the generator encodes one. */
const encCell = (value: unknown): Json =>
  typeof value === "number" && Number.isInteger(value) ? value : String(value);

/** A statement's parameters, keeping Biopython's bare value and tuple forms apart. */
const encParams = (params: unknown): Json => {
  if (params === undefined || params === null) return null;
  if (Array.isArray(params)) return params.map(encCell);
  return [encCell(params)];
};

/** A cursor that answers from a recorded run and insists the statements match it. */
class ReplayCursor implements DbCursor {
  /** The rows the last statement was answered with. */
  private rows: readonly (readonly unknown[])[] = [];

  /** @param log - The recorded statements. @param at - How far through them the run is, shared. */
  constructor(private readonly log: Json[], private readonly at: { i: number }) {}

  /** Run a statement: check it against the recording, and take its rows from there. */
  execute(sql: string, params?: unknown): void {
    const step = this.log[this.at.i++];
    expect(step, `statement ${this.at.i} was not in the recording: ${sql}`).toBeDefined();
    expect(sql).toBe(step.sql);
    expect(encParams(params)).toEqual(step.params);
    this.rows = step.rows as readonly (readonly unknown[])[];
  }

  /** The first row of the last answer, or null. */
  fetchone(): readonly unknown[] | null {
    return this.rows.length > 0 ? this.rows[0]! : null;
  }

  /** Every row of the last answer. */
  fetchall(): readonly (readonly unknown[])[] {
    return this.rows;
  }
}

/** A database handle whose cursors all read the same recording. */
class ReplayHandle implements DbHandle {
  /** How far through the recording the run is. */
  readonly at = { i: 0 };

  /** @param log - The recorded statements. */
  constructor(private readonly log: Json[]) {}

  /** A cursor on this handle. */
  cursor(): DbCursor {
    return new ReplayCursor(this.log, this.at);
  }
}

// --- the cases ----------------------------------------------------------------------------------------

/** The mini hierarchy, built from the three files. */
const built = (): Scop => new Scop({ cla: F.cla, des: F.des, hie: F.hie });

/** The node a case works on: the root, a sunid, or `sid:` and a domain identifier. */
const subject = (scop: Scop, which: Json): Node | null =>
  which === "root" ? scop.getRoot()
    : typeof which === "string" && which.startsWith("sid:") ? scop.getDomainBySid(which.slice(4))
      : scop.getNodeBySunid(which as number);

describe("Bio.SCOP", () => {
  cases.forEach((c, n) => {
    if (c.kind === "fixtures") return;
    it(`${n} ${c.kind} ${c.name}`, () => {
      const printed: string[] = [];
      const spy = vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => void printed.push(`${args.join(" ")}\n`));
      let value: Json;
      let error: unknown;
      try {
        value = runCase(c);
      } catch (e) {
        error = e;
      } finally {
        spy.mockRestore();
      }
      if (c.error !== undefined) {
        expect(error, "expected an exception").toBeDefined();
        const err = error as { name: string; message: string };
        expect(err.name).toBe(c.error);
        if (c.message !== null) expect(err.message).toBe(c.message);
      } else {
        if (error) throw error;
        expect(value).toEqual(c.value);
      }
      expect(printed.join("")).toBe(c.stdout ?? "");
    });
  });
});

/** Run one case, giving back the shape its group records. */
function runCase(c: Json): Json {
  const a: Json[] = c.args ?? [];
  switch (c.kind) {
    case "residues": return runResidues(c.op, a);
    case "records": return runRecords(c.op, a);
    case "index": return runIndex(c, a);
    case "raf": return runRaf(c.op, a);
    case "scop": return runScop(c.op, a);
    case "sccs": return runSccs(c.op, a);
    case "files": return runFiles(c.op, a);
    case "astral": return runAstral(c, a);
    case "sql": return runSql(c, a);
    default: throw new Error(`unknown kind ${c.kind}`);
  }
}

/** The {@link Residues} cases. */
function runResidues(op: string, a: Json[]): Json {
  if (op === "parse") return encResidues(new Residues(a[0] as string));
  if (op === "empty") return encResidues(new Residues());
  if (op === "none") return encResidues(new Residues(null));
  const r = new Residues("A:1-100");
  r.pdbid = "1bba";
  return encResidues(r);
}

/** The four record files. */
function runRecords(op: string, a: Json[]): Json {
  const line = a[0] as string;
  switch (op) {
    case "cla": return encCla(new Cla.Record(line));
    case "cla-empty": return encCla(new Cla.Record());
    case "cla-parse": return [...Cla.parse(text(line))].map(encCla);
    case "des": return encDes(new Des.Record(line));
    case "des-empty": return encDes(new Des.Record());
    case "des-parse": return [...Des.parse(text(line))].map(encDes);
    case "dom": return encDom(new Dom.Record(line));
    case "dom-empty": return encDom(new Dom.Record());
    case "dom-parse": return [...Dom.parse(text(line))].map(encDom);
    case "hie": return encHie(new Hie.Record(line));
    case "hie-empty": return encHie(new Hie.Record());
    case "hie-parse": return [...Hie.parse(text(line))].map(encHie);
    default: throw new Error(`unknown op ${op}`);
  }
}

/** The two index classes. */
function runIndex(c: Json, a: Json[]): Json {
  if (c.op === "cla-index") {
    const index = new Cla.Index(text(a[0] as string));
    const records: Json = {};
    for (const k of c.keys as string[]) records[k] = tried(() => encCla(index.get(k)));
    return { positions: Object.fromEntries(index.positions), records };
  }
  if (c.op === "raf-index") {
    const index = new Raf.SeqMapIndex(text(a[0] as string));
    const records: Json = {};
    for (const k of c.keys as string[]) records[k] = tried(() => encSeqMap(index.get(k)));
    const maps: Json = {};
    for (const d of c.maps as string[]) maps[d] = tried(() => encSeqMap(index.getSeqMap(d)));
    return { positions: Object.fromEntries(index.positions), records, maps };
  }
  return encSeqMap(new Raf.SeqMapIndex(F.raf as string).getSeqMap(new Residues(a[0] as string)));
}

/** The RAF sequence maps. */
function runRaf(op: string, a: Json[]): Json {
  switch (op) {
    case "seqmap": return encSeqMap(new Raf.SeqMap(a[0] as string));
    case "seqmap-empty": return encSeqMap(new Raf.SeqMap());
    case "parse": return [...Raf.parse(text(a[0] as string))].map(encSeqMap);
    case "normalize": return Raf.normalizeLetters(a[0] as string);
    case "index": return new Raf.SeqMap(a[0] as string).index(a[1] as string, a[2] as string);
    case "index-default": return new Raf.SeqMap(a[0] as string).index(a[1] as string);
    case "slice": return encSeqMap(new Raf.SeqMap(a[0] as string).slice(a[1] as number, (a[2] ?? undefined) as number | undefined));
    case "single-index": return encSeqMap(new Raf.SeqMap(a[0] as string).at(a[1] as number));
    case "slice-original": {
      const left = new Raf.SeqMap(a[0] as string);
      const sliced = left.slice(0, 2);
      return { left: encSeqMap(left), slice: encSeqMap(sliced), shared: sliced.res === left.res };
    }
    case "append": {
      const map = new Raf.SeqMap(a[0] as string);
      const r = new Raf.Res();
      r.chainid = "A";
      r.resid = "4";
      r.atom = "G";
      r.seqres = "G";
      map.append(r);
      return encSeqMap(map);
    }
    case "extend": {
      const left = new Raf.SeqMap(a[0] as string);
      const right = new Raf.SeqMap(a[1] as string);
      left.extend(right);
      return { left: encSeqMap(left), right: encSeqMap(right) };
    }
    case "add": {
      const left = new Raf.SeqMap(a[0] as string);
      const right = new Raf.SeqMap(a[1] as string);
      const sum = left.add(right);
      return { left: encSeqMap(left), right: encSeqMap(right), sum: encSeqMap(sum), shared: sum.res === left.res };
    }
    case "extend-other": {
      const left = new Raf.SeqMap(a[0] as string);
      left.extend(a[1] as unknown as Raf.SeqMap);
      return encSeqMap(left);
    }
    case "add-self": {
      const left = new Raf.SeqMap(a[0] as string);
      const sum = left.add(left);
      return { left: encSeqMap(left), sum: encSeqMap(sum) };
    }
    case "iadd": {
      const left = new Raf.SeqMap(a[0] as string);
      left.extend(new Raf.SeqMap(a[1] as string));
      return encSeqMap(left);
    }
    case "getatoms": {
      const out = new StringHandle();
      new Raf.SeqMap(a[0] as string).getAtoms(F.pdb as string, out);
      return out.value;
    }
    default: throw new Error(`unknown op ${op}`);
  }
}

/** The hierarchy. */
function runScop(op: string, a: Json[]): Json {
  switch (op) {
    case "root": return encNode(built().getRoot());
    case "domains": return built().getDomains().map((d) => encNode(d as Node));
    case "domain-by-sid": return encNode(built().getDomainBySid(a[0] as string));
    case "node-by-sunid": return encNode(built().getNodeBySunid(a[0] as number));
    case "str": return String(subject(built(), a[0]));
    case "to-hie": return encHie(subject(built(), a[0])!.toHieRecord());
    case "to-des": return encDes(subject(built(), a[0])!.toDesRecord());
    case "to-cla": return encCla(built().getDomainBySid(a[0] as string)!.toClaRecord());
    case "descendents": return subject(built(), a[0])!.getDescendents(a[1] as string).map(encNode);
    case "ascendent": return encNode(subject(built(), a[0])!.getAscendent(a[1] as string));
    case "children": return subject(built(), a[0])!.getChildren().map(encNode);
    case "parent": return encNode(subject(built(), a[0])!.getParent());
    case "write": {
      const handle = new StringHandle();
      const scop = built();
      if (a[0] === "hie") scop.writeHie(handle);
      else if (a[0] === "des") scop.writeDes(handle);
      else scop.writeCla(handle);
      return handle.value;
    }
    case "empty": {
      const scop = new Scop();
      if (a[0] === "root") return encNode(scop.getRoot());
      if (a[0] === "domain-by-sid") return encNode(scop.getDomainBySid("d1dlwa_"));
      if (a[0] === "node-by-sunid") return encNode(scop.getNodeBySunid(0));
      return scop.getDomains();
    }
    case "build": return encNode(new Scop({ cla: a[0] as string, des: a[1] as string, hie: a[2] as string }).getRoot());
    case "dir": return new Scop({ dirPath: F.dirPath, files: DIR, version: a[0] as string }).getDomains().map((d) => encNode(d as Node));
    case "dir-and-file": return new Scop({ dirPath: F.dirPath, files: DIR, version: a[0] as string, cla: F.cla }).getDomains().map((d) => encNode(d as Node));
    case "dir-missing": return new Scop({ dirPath: "/nope", files: DIR, version: a[0] as string }).getDomains().map((d) => encNode(d as Node));
    default: throw new Error(`unknown op ${op}`);
  }
}

/** SCOP's shorthand. */
function runSccs(op: string, a: Json[]): Json {
  if (op === "cmp") return cmpSccs(a[0] as string, a[1] as string);
  if (op === "parse-domain") return encNode(parseDomain(a[0] as string));
  return String(parseDomain(a[0] as string));
}

/** The names of a release's files, and the tables they are built from. */
function runFiles(op: string, a: Json[]): Json {
  const version = a[0] as string;
  if (op === "scop-names") {
    return Object.fromEntries((["cla", "des", "hie"] as const).map((t) => [t, `dir.${t}.scop.txt_${version}`]));
  }
  if (op === "astral-names") {
    return {
      all: `astral-scopdom-seqres-all-${version}.fa`,
      bib: astralBibIds.map((i) => `astral-scopdom-seqres-sel-gs-bib-${i}-${version}.id`),
      ev: [...astralEvToFile.values()].map((e) => `astral-scopdom-seqres-sel-gs-e100m-${e}-${version}.id`),
    };
  }
  return {
    nodeCodeDict,
    nodeCodeOrder: [...nodeCodeOrder],
    astralBibIds: [...astralBibIds],
    astralEv_to_file: [...astralEvToFile].map(([k, v]) => [k, v]),
    astralEv_to_sql: [...astralEvToSql].map(([k, v]) => [k, v]),
  };
}

/** The ASTRAL database. */
function runAstral(c: Json, a: Json[]): Json {
  const fromFile = (): Astral => new Astral({ scop: built(), astralFile: F.fasta });
  const fromDir = (): Astral => new Astral({ scop: built(), dirPath: F.dirPath, files: DIR, version: F.version });
  switch (c.op) {
    case "seq-by-sid": return String(fromFile().getSeqBySid(a[0] as string));
    case "seq": return String(fromFile().getSeq(built().getDomainBySid(a[0] as string)!));
    case "fasta-keys": return [...fromFile().fastaDict.keys()].sort();
    case "no-scop": return new Astral({ astralFile: "/nope" });
    case "nothing": return new Astral({ scop: built() });
    case "dir-no-version": return new Astral({ scop: built(), dirPath: "/nope" });
    case "file-clustered-id": return fromFile().domainsClusteredById(a[0] as number);
    case "file-clustered-ev": return fromFile().domainsClusteredByEv(a[0] as number);
    case "clustered-id": return fromDir().domainsClusteredById(a[0] as number).map(encNode);
    case "clustered-ev": return fromDir().domainsClusteredByEv(a[0] as number).map(encNode);
    case "clustered-id-twice": {
      const astral = fromDir();
      return [astral.domainsClusteredById(a[0] as number).length, astral.domainsClusteredById(a[0] as number).length];
    }
    case "hashed-id": return [...fromDir().hashedDomainsById(a[0] as number)].map((d) => d!.sid).sort();
    case "hashed-ev": return [...fromDir().hashedDomainsByEv(a[0] as number)].map((d) => d!.sid).sort();
    case "in-id": {
      const astral = fromDir();
      return (c.sids as string[]).map((s) => astral.isDomainInId(astral.scop.getDomainBySid(s)!, a[0] as number));
    }
    case "in-ev": {
      const astral = fromDir();
      return (c.sids as string[]).map((s) => astral.isDomainInEv(astral.scop.getDomainBySid(s)!, a[0] as number));
    }
    case "domains-from-text": return fromFile().getAstralDomainsFromFile(null, a[0] as string).map(encNode);
    case "domains-from-nothing": return fromFile().getAstralDomainsFromFile();
    default: throw new Error(`unknown op ${c.op}`);
  }
}

/** The SQL backend, replayed against the recorded statements. */
function runSql(c: Json, a: Json[]): Json {
  const log = (c.sql ?? []) as Json[];
  const handle = new ReplayHandle(log);
  const scop = (): Scop => new Scop({ dbHandle: handle });
  const astral = (): Astral => new Astral({ scop: built(), dbHandle: handle });
  let value: Json;
  switch (c.op) {
    case "domain-by-sid": value = encNode(scop().getDomainBySid(a[0] as string)); break;
    case "node-by-sunid": value = encNode(scop().getNodeBySunid(a[0] as number)); break;
    case "from-sql-neither": value = scop().getDomainFromSQL({}) ?? null; break;
    case "root": value = encNode(scop().getRoot()); break;
    case "domains": value = scop().getDomains().map((d) => encNode(d as Node)); break;
    case "children": value = subject(scop(), a[0])!.getChildren().map(encNode); break;
    case "parent": value = encNode(subject(scop(), a[0])!.getParent()); break;
    case "ascendent": value = encNode(subject(scop(), a[0])!.getAscendent(a[1] as string)); break;
    case "descendents": value = subject(scop(), a[0])!.getDescendents(a[1] as string).map(encNode); break;
    case "write-sql": {
      const tree = built();
      if (a[0] === "hie") tree.writeHieSql(handle);
      else if (a[0] === "des") tree.writeDesSql(handle);
      else tree.writeClaSql(handle);
      value = null;
      break;
    }
    case "astral-seq": value = String(astral().getSeqBySid(a[0] as string)); break;
    case "astral-clustered-id": value = astral().domainsClusteredById(a[0] as number).map(encNode); break;
    case "astral-clustered-ev": value = astral().domainsClusteredByEv(a[0] as number).map(encNode); break;
    case "astral-column": value = astral().getAstralDomainsFromSQL(a[0] as string).map(encNode); break;
    case "astral-write": {
      new Astral({ scop: built(), dirPath: F.dirPath, files: DIR, version: F.version }).writeToSQL(handle);
      value = null;
      break;
    }
    default: throw new Error(`unknown op ${c.op}`);
  }
  // Every statement of the recording must have been sent, and no more.
  expect(handle.at.i).toBe(log.length);
  return value;
}
