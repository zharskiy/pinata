import { constants, realpathSync } from "node:fs";
import { open } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import { errorMessage } from "../../helpers/index.ts";
import { rootState } from "./handoff-scan.ts";
import type { Own } from "./own-session.ts";
import { fallbackStemsRoot, runsDir, sessionStem } from "./paths.ts";
import { pooled } from "./pool.ts";
import { subdirsIn } from "./real-dirs.ts";
import { inSweptFolder } from "./swept-folders.ts";

export const FRESH_MS = 86_400_000;

export const HANDOFF_FRESH_MS = 21_600_000;

export type Fresh = { agentDir: string; sessionDir?: string; handoffRoot: string; own: Own };

type Kind = "file" | "dir";

const PASSED = new Set(["ENOENT", "ELOOP", "ENOTDIR", "EMLINK", "ENXIO"]);

const FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

const named = (id: string | undefined): id is string =>
  id !== undefined && id !== "" && id !== "." && id !== ".." && basename(id) === id;

const refresh = async (path: string, kind: Kind, floor: number) => {
  try {
    const handle = await open(path, kind === "dir" ? FLAGS | constants.O_DIRECTORY : FLAGS);

    try {
      const stat = await handle.stat();
      const right = kind === "file" ? stat.isFile() : stat.isDirectory();

      if (right && stat.mtimeMs < floor) {
        await handle.utimes(stat.atime, new Date(floor));
      }
    } finally {
      await handle.close();
    }

    return undefined;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code ?? "";

    return PASSED.has(code) ? undefined : `${path}: ${errorMessage(error)}`;
  }
};

const real = (path: string) => {
  try {
    return realpathSync(path);
  } catch {
    return undefined;
  }
};

const exactly = (base: string, path: string) => {
  const found = real(path);
  const root = real(base);

  return found !== undefined && root !== undefined && found === join(root, relative(base, path));
};

const runsRoot = ({ agentDir, own }: Fresh, sessions: readonly string[]) => {
  if (own.file !== undefined) {
    return sessions.includes(own.file) ? runsDir(sessionStem(own.file)) : undefined;
  }

  const id = own.id;

  return named(id) ? runsDir(join(fallbackStemsRoot(agentDir), id)) : undefined;
};

const runFolders = async (fresh: Fresh, sessions: readonly string[]) => {
  const root = runsRoot(fresh, sessions);
  const base = fresh.own.file === undefined ? fresh.agentDir : dirname(fresh.own.file);

  return root !== undefined && exactly(base, root) ? subdirsIn(root) : [];
};

const handoffFolder = async ({ handoffRoot, own }: Fresh) => {
  const id = own.id;

  return named(id) && (await rootState(handoffRoot)) === "safe" ? [join(handoffRoot, id)] : [];
};

export const keepFresh = async (fresh: Fresh, now: number) => {
  const sessions = [fresh.own.file, fresh.own.parentSession].filter(
    (file): file is string => file !== undefined && inSweptFolder(file, fresh.agentDir, fresh.sessionDir),
  );
  const floor = now - FRESH_MS;
  const failures = await pooled(
    [
      ...sessions.map((path) => ({ path, kind: "file" as const, floor })),
      ...(await runFolders(fresh, sessions)).map((path) => ({ path, kind: "dir" as const, floor })),
      ...(await handoffFolder(fresh)).map((path) => ({
        path,
        kind: "dir" as const,
        floor: now - HANDOFF_FRESH_MS,
      })),
    ],
    ({ path, kind, floor }) => refresh(path, kind, floor),
  );

  return failures.find((failure) => failure !== undefined);
};
