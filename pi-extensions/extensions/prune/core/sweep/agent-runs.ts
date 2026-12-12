import { readFile, rm, rmdir } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { parseJsonOrUndefined } from "../../../../../shared/helpers/index.ts";
import { RUN_MANIFEST, runRules, runsDir, sessionStem } from "../../../../platform/shared/index.ts";
import { pathKey } from "./path-key.ts";
import { pooled } from "./pool.ts";
import { type Aged, measure, type Sized, subdirsIn, unlinked } from "./real-dirs.ts";

export type Run = Sized & { id: string; touched: number; keep: boolean; links: string[] };

export const SESSION_EXT = ".jsonl";

type Stem = { dir: string; listed: boolean };

type Found = {
  files: readonly string[];
  stems: readonly Stem[];
  held: ReadonlySet<string>;
  kept: Set<string>;
};

const unreadable = (dir: string): Run => ({
  id: basename(dir),
  dir,
  touched: Number.POSITIVE_INFINITY,
  bytes: 0,
  keep: true,
  links: [],
});

const readRun = async (dir: string): Promise<Run> => {
  try {
    const rules = runRules(parseJsonOrUndefined(await readFile(join(dir, RUN_MANIFEST), "utf8")));
    const { touched, bytes } = await measure(dir);

    return { id: basename(dir), dir, touched, bytes, ...rules };
  } catch {
    return unreadable(dir);
  }
};

const gather = (runs: Map<string, Run>, id: string, chain: Set<Run>) => {
  const run = runs.get(id);

  if (!run || chain.has(run)) {
    return chain;
  }

  chain.add(run);
  run.links.forEach((link) => {
    gather(runs, link, chain);
  });

  return chain;
};

const expired = (runs: Map<string, Run>, run: Run, cutoff: number) =>
  Array.from(gather(runs, run.id, new Set())).every((link) => link.touched < cutoff && !link.keep);

const readRuns = async (stems: readonly string[]) => {
  const dirs = await pooled(stems, (stem) => subdirsIn(runsDir(stem)));
  const runs = await pooled(dirs.flat(), readRun);
  const byDir = new Map(runs.map((run) => [run.dir, run]));

  return dirs.map((group) => group.flatMap((dir) => byDir.get(dir) ?? []));
};

const isChildOf = (parent: string) => (dir: string) =>
  isAbsolute(dir) && resolve(dir) === dir && pathKey(dirname(dir)) === pathKey(parent);

export const trustedRoots = (agentDir: string, announced: readonly string[]) =>
  Array.from(new Map(announced.filter(isChildOf(agentDir)).map((dir) => [pathKey(dir), dir])).values());

export const scanRuns = async (roots: readonly string[], found: Found) => {
  const stemDirs = new Set(found.stems.map(({ dir }) => pathKey(dir)));
  const reading = found.files.filter((file) => stemDirs.has(pathKey(sessionStem(file))));
  const rootDirs = await pooled(roots, subdirsIn);
  const sessionless = rootDirs.flat().filter((dir) => !found.kept.has(basename(dir)));
  const orphans = found.stems.filter(
    ({ dir, listed }) => !listed && !found.held.has(pathKey(`${dir}${SESSION_EXT}`)),
  );
  const runs = await readRuns(reading.map(sessionStem));
  const sessionlessRuns = await readRuns(sessionless);

  return {
    runs: new Map(reading.map((file, index) => [file, runs[index]] as const)),
    orphanRuns: await readRuns(orphans.map(({ dir }) => dir)),
    sessionlessRuns: sessionless.map((dir, index) => ({ id: basename(dir), runs: sessionlessRuns[index] })),
  };
};

export const staleRuns = (found: readonly Run[], cutoff: number): Aged[] => {
  const runs = new Map(found.map((run) => [run.id, run]));

  return Array.from(runs.values())
    .filter((run) => expired(runs, run, cutoff))
    .map(({ dir, bytes, touched }) => ({ dir, bytes, touched }));
};

const ignore = () => undefined;

const unmoved = (dir: string) => {
  try {
    return unlinked(dirname(dir));
  } catch {
    return false;
  }
};

export const removeRun = async ({ dir }: Sized) => {
  if (!unmoved(dir)) {
    return false;
  }

  const removed = await rm(dir, { recursive: true }).then(
    () => true,
    () => false,
  );

  if (removed) {
    await rmdir(dirname(dir)).catch(ignore);
    await rmdir(dirname(dirname(dir))).catch(ignore);
  }

  return removed;
};
