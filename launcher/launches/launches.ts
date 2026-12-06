import { randomBytes } from "node:crypto";
import { readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import {
  hasErrorCode,
  isPlainObject,
  isProcessAlive,
  PRIVATE_FILE_MODE,
  readTextIfExists,
} from "../../helpers/index.ts";
import {
  isLive,
  LauncherError,
  parseJsonObject,
  stateLayout,
  withFileLock,
  writeJsonFile,
} from "../shared/index.ts";
import type { Launch } from "./types.ts";

const LAUNCH_ID = /^[0-9a-f]{16}$/;

const ENTRY_SUFFIX = ".json";

const LOCK_TIMEOUT_MS = 120_000;

const UNPARSED_KEPT_MS = 60 * 60 * 1000;

export const newLaunchId = (): string => randomBytes(8).toString("hex");

const checkedLaunchId = (launchId: string) => {
  if (!LAUNCH_ID.test(launchId)) {
    throw new LauncherError(`invalid launch id ${launchId}`);
  }

  return launchId;
};

const entryFile = (stateDir: string, launchId: string) =>
  join(stateLayout(stateDir).launches, `${checkedLaunchId(launchId)}${ENTRY_SUFFIX}`);

interface StoredEntry {
  path: string;
  entry?: Launch;
  live: boolean;
  unparsed?: boolean;
}

const isEntry = (value: unknown): value is Launch =>
  isPlainObject(value) &&
  typeof value.pid === "number" &&
  typeof value.boot === "number" &&
  typeof value.start === "string" &&
  typeof value.launchId === "string" &&
  typeof value.repoHash === "string";

const UNREADABLE = Symbol("unreadable");

const readEntry = async (path: string): Promise<StoredEntry> => {
  const text = await readTextIfExists(path).catch(() => UNREADABLE);
  const value = typeof text === "string" ? parseJsonObject(text) : undefined;

  if (!isEntry(value)) {
    return { path, live: false, unparsed: typeof text === "string" && value === undefined };
  }

  return { path, entry: value, live: await isLive(value) };
};

const storedEntries = async (stateDir: string) => {
  const directory = stateLayout(stateDir).launches;
  const names = await readdir(directory).catch(() => []);

  return Promise.all(
    names.filter((name) => name.endsWith(ENTRY_SUFFIX)).map((name) => readEntry(join(directory, name))),
  );
};

const liveEntries = (stored: StoredEntry[]) =>
  stored.flatMap((item) => (item.live && item.entry !== undefined ? [item.entry] : []));

const deadEntries = (stored: StoredEntry[]) =>
  stored.flatMap((item) => (!item.live && item.entry !== undefined ? [item] : []));

const isAbandoned = async (path: string) => {
  const info = await stat(path).catch(() => undefined);

  return info !== undefined && Date.now() - info.mtimeMs > UNPARSED_KEPT_MS;
};

const removeAbandoned = (stored: StoredEntry[]) =>
  Promise.all(
    stored
      .filter((item) => item.unparsed === true)
      .map(async (item) => {
        if (await isAbandoned(item.path)) {
          await rm(item.path, { force: true }).catch(() => undefined);
        }
      }),
  );

export const pruneLaunches = async (stateDir: string): Promise<Launch[]> => {
  const stored = await storedEntries(stateDir);

  await removeAbandoned(stored);

  return liveEntries(stored);
};

export const liveLaunches = async (stateDir: string): Promise<Launch[]> =>
  liveEntries(await storedEntries(stateDir));

export const launchState = async (stateDir: string) => {
  const stored = await storedEntries(stateDir);

  return {
    live: liveEntries(stored),
    dead: deadEntries(stored).flatMap((item) => (item.entry === undefined ? [] : [item.entry])),
  };
};

const mayRun = async (path: string) => {
  const text = await readTextIfExists(path).catch(() => UNREADABLE);

  if (text === undefined) {
    return false;
  }

  const value = typeof text === "string" ? parseJsonObject(text) : undefined;

  return !isEntry(value) || isProcessAlive(value.pid);
};

export const anyLaunchMayRun = async (stateDir: string) => {
  const directory = stateLayout(stateDir).launches;
  const names = await readdir(directory).catch((error: unknown) =>
    hasErrorCode(error, "ENOENT") ? [] : undefined,
  );

  if (names === undefined) {
    return true;
  }

  const found = await Promise.all(
    names.filter((name) => name.endsWith(ENTRY_SUFFIX)).map((name) => mayRun(join(directory, name))),
  );

  return found.some(Boolean);
};

export const othersLive = async (stateDir: string, repoHash: string, launchId?: string) =>
  (await liveLaunches(stateDir)).some((entry) => entry.repoHash === repoHash && entry.launchId !== launchId);

export const withLaunchLock = <T>(stateDir: string, action: () => Promise<T>) =>
  withFileLock(stateLayout(stateDir).launchesLock, action, { timeoutMs: LOCK_TIMEOUT_MS });

export const dropDeadLaunch = (stateDir: string, launchId: string) =>
  withLaunchLock(stateDir, async () => {
    const dead = deadEntries(await storedEntries(stateDir)).filter(
      (item) => item.entry?.launchId === launchId,
    );

    await Promise.all(dead.map((item) => rm(item.path, { force: true })));
  });

export const registerLaunch = (stateDir: string, entry: Launch) =>
  withLaunchLock(stateDir, async () => {
    await writeJsonFile(entryFile(stateDir, entry.launchId), entry, { mode: PRIVATE_FILE_MODE });

    await pruneLaunches(stateDir);
  });

export const endLaunch = (stateDir: string, launchId: string): Promise<Launch[]> =>
  withLaunchLock(stateDir, async () => {
    await rm(entryFile(stateDir, launchId), { force: true });

    return pruneLaunches(stateDir);
  });
