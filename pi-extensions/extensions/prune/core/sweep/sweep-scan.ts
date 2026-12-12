import { lstat } from "node:fs/promises";
import { join, sep } from "node:path";
import { SESSION_EXT, scanRuns, trustedRoots } from "./agent-runs.ts";
import { rootState, scanHandoffs } from "./handoff-scan.ts";
import { type Held, heldOf, isHeld, type Own } from "./own-session.ts";
import { pathKey } from "./path-key.ts";
import { pooled } from "./pool.ts";
import { entriesIn, subdirsIn } from "./real-dirs.ts";
import { chainsOf } from "./session-chains.ts";
import { readHeader, type SessionHeader } from "./session-header.ts";
import { keptIdsOf, removableAt, type Scan } from "./sweep-plan.ts";

const DAY_MS = 86_400_000;

const sessionsRoot = (agentDir: string) => join(agentDir, "sessions");

const sessionFolders = async (agentDir: string, sessionDir: string | undefined) => {
  const root = sessionsRoot(agentDir);
  const folders = await subdirsIn(root);

  if (sessionDir === undefined) {
    return folders;
  }

  const key = pathKey(sessionDir);
  const inside = key === pathKey(root) || key.startsWith(pathKey(root) + sep);

  return inside ? folders : [...folders, sessionDir];
};

export type Sources = {
  agentDir: string;
  sessionlessRoots: readonly string[];
  sessionDir?: string;
  handoffRoot: string;
  own: () => Own;
};

type Session = { file: string; mtime: number; bytes: number; header?: SessionHeader };

const readSession = async (file: string): Promise<{ session?: Session; error?: string }> => {
  const stat = await lstat(file).catch(() => undefined);

  if (!stat) {
    return {};
  }

  const read = await readHeader(file);

  if ("error" in read) {
    return { error: `${file}: ${read.error}` };
  }

  return "gone" in read
    ? {}
    : { session: { file, mtime: stat.mtimeMs, bytes: stat.size, header: read.header } };
};

const listSlug = async (slug: string) => {
  const entries = (await entriesIn(slug)) ?? [];
  const names = new Set(entries.map((entry) => entry.name));

  return {
    dir: slug,
    files: entries
      .filter((entry) => entry.isFile() && entry.name.endsWith(SESSION_EXT))
      .map((entry) => join(slug, entry.name)),
    stems: entries
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
      .map((entry) => ({ dir: join(slug, entry.name), listed: names.has(`${entry.name}${SESSION_EXT}`) })),
  };
};

const memberOf = (session: Session, held: Held) => ({
  file: session.file,
  mtime: session.mtime,
  id: session.header?.id,
  bytes: session.bytes,
  parent: session.header?.parentSession,
  kept: session.header === undefined || isHeld(held, session.header.id, session.file),
});

export const scan = async (sources: Sources, latestCutoff: number, now: number): Promise<string | Scan> => {
  const folders = await sessionFolders(sources.agentDir, sources.sessionDir);
  const slugs = await pooled(folders, listSlug);
  const reads = await pooled(
    slugs.flatMap((slug) => slug.files),
    readSession,
  );
  const error = reads.flatMap((read) => read.error ?? [])[0];

  if (error) {
    return error;
  }

  const held = heldOf(sources.own());
  const sessions = reads.flatMap((read) => read.session ?? []);
  const ids = new Set(sessions.flatMap((session) => session.header?.id ?? []));
  const chains = chainsOf(sessions.map((session) => memberOf(session, held)));
  const removable = chains.filter((chain) => removableAt(chain, latestCutoff));
  const alwaysKept = keptIdsOf(chains, latestCutoff, held);

  const handoffState = await rootState(sources.handoffRoot);
  const measured = new Set(
    removable.flatMap((chain) => chain.members.flatMap(({ id }) => (id && !alwaysKept.has(id) ? [id] : []))),
  );

  const handoffs =
    handoffState === "safe"
      ? await scanHandoffs(
          sources.handoffRoot,
          { latestCutoff, emptyBefore: now - DAY_MS },
          { measured, claimed: new Set([...ids, ...held.ids]), held: held.ids },
        )
      : { owned: new Map(), orphans: [], empties: [] };

  const runs = await scanRuns(trustedRoots(sources.agentDir, sources.sessionlessRoots), {
    files: removable.flatMap((chain) => chain.members.map(({ file }) => file)),
    stems: slugs.flatMap((slug) => slug.stems),
    held: held.files,
    kept: alwaysKept,
  });

  return {
    held,
    chains,
    ...runs,
    latestCutoff,
    skipped: handoffState === "unsafe" ? sources.handoffRoot : undefined,
    owned: handoffs.owned,
    orphanHandoffs: handoffs.orphans,
    empties: handoffs.empties,
  };
};
