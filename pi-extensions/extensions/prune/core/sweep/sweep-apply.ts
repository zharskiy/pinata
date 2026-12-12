import { lstat, rm, rmdir, unlink } from "node:fs/promises";
import { dirname } from "node:path";
import { hasErrorCode } from "../../../../../shared/helpers/index.ts";
import { removeRun, SESSION_EXT } from "./agent-runs.ts";
import { heldOf, isHeld, type Own } from "./own-session.ts";
import { pooled } from "./pool.ts";
import { type Aged, measure, type Sized } from "./real-dirs.ts";
import type { Candidate, Plan, Removed } from "./sweep-plan.ts";

const NOTHING: Removed = { sessions: 0, runs: 0, handoffs: 0, bytes: 0 };

const done = (work: Promise<unknown>) =>
  work.then(
    () => 1,
    () => 0,
  );

const added = (all: readonly Removed[]): Removed => ({
  sessions: all.reduce((total, removed) => total + removed.sessions, 0),
  runs: all.reduce((total, removed) => total + removed.runs, 0),
  handoffs: all.reduce((total, removed) => total + removed.handoffs, 0),
  bytes: all.reduce((total, removed) => total + removed.bytes, 0),
});

const removeRuns = async (runs: readonly Sized[], limit?: number) => {
  const removed = await pooled(runs, async (run) => ((await removeRun(run)) ? run.bytes : undefined), limit);
  const sizes = removed.flatMap((bytes) => bytes ?? []);

  return { ...NOTHING, runs: sizes.length, bytes: sizes.reduce((total, bytes) => total + bytes, 0) };
};

const removeHandoff = async ({ dir, bytes }: Sized): Promise<Removed> =>
  (await done(rm(dir, { recursive: true }))) === 1 ? { ...NOTHING, handoffs: 1, bytes } : NOTHING;

const changed = async ({ file, mtime }: Candidate) => {
  const stat = await lstat(file).catch(() => undefined);

  return stat !== undefined && stat.mtimeMs !== mtime;
};

type Owner = () => Own;

const untouched = async (chain: readonly Candidate[], own: Owner) => {
  const held = heldOf(own());

  if (chain.some((candidate) => isHeld(held, candidate.id, candidate.file))) {
    return false;
  }

  const changes = await Promise.all(chain.map(changed));

  return !changes.includes(true);
};

const removeChain = async (chain: readonly Candidate[], own: Owner): Promise<Removed[]> => {
  if (!(await untouched(chain, own).catch(() => false))) {
    return [];
  }

  let stopped = false;

  const step = async (candidate: Candidate): Promise<Removed> => {
    if (stopped || (await done(unlink(candidate.file))) === 0) {
      stopped = true;
      return NOTHING;
    }

    const runs = await removeRuns(candidate.runs, 1);
    const handoff = candidate.handoff ? await removeHandoff(candidate.handoff) : NOTHING;

    return added([{ ...NOTHING, sessions: 1, bytes: candidate.bytes }, runs, handoff]);
  };

  return pooled(chain, step, 1);
};

export const clearEmpties = async (empties: readonly string[]) => {
  const cleared = await pooled(empties, (dir) => done(rmdir(dir)));

  return cleared.reduce((total, count) => total + count, 0);
};

const absent = (file: string) =>
  lstat(file).then(
    () => false,
    (error: unknown) => hasErrorCode(error, "ENOENT"),
  );

const unheld = async (runs: readonly Aged[], own: Owner) => {
  const held = heldOf(own());
  const files = runs.map(({ dir }) => `${dirname(dirname(dir))}${SESSION_EXT}`);
  const gone = await pooled(files, absent);

  return runs.filter((_, index) => gone[index] && !isHeld(held, undefined, files[index]));
};

const unaged = async ({ dir, touched }: Aged) =>
  measure(dir).then(
    (measured) => measured.touched === touched,
    () => false,
  );

const stillOld = async (orphans: readonly Aged[]) => {
  const old = await pooled(orphans, unaged);

  return orphans.filter((_, index) => old[index]);
};

export const apply = async (plan: Plan, own: Owner): Promise<Removed> => {
  const chains = await pooled(plan.chains, (chain) => removeChain(chain, own));
  const runs = await removeRuns(await stillOld(await unheld(plan.orphans.runs, own)));
  const handoffs = await pooled(await stillOld(plan.orphans.handoffs), removeHandoff);

  return added([...chains.flat(), runs, ...handoffs]);
};
