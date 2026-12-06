import { randomBytes } from "node:crypto";
import { link, mkdir, open, readdir, readFile, rename, rm, rmdir, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
  errorMessage,
  hasErrorCode,
  isProcessAlive,
  PRIVATE_DIR_MODE,
  PRIVATE_FILE_MODE,
} from "../../helpers/index.ts";
import { LauncherError } from "./errors.ts";
import { isLive, processMark } from "./liveness.ts";

export interface FileLockOptions {
  timeoutMs?: number;
  retryMs?: number;
  onWait?: () => void;
  signal?: AbortSignal;
}

interface LockSettings {
  retryMs: number;
  deadline: number;
  held?: string;
  onWait?: () => void;
  signal?: AbortSignal;
}

interface LockSnapshot {
  owner: number;
  boot: number;
  start: string;
  mark: string;
}

const DEFAULT_TIMEOUT_MS = 10_000;

const DEFAULT_RETRY_MS = 25;

const WAITING_RETRY_MS = 250;

const settingsOf = (options: FileLockOptions): LockSettings => ({
  retryMs: options.retryMs ?? DEFAULT_RETRY_MS,
  deadline: Date.now() + (options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
  onWait: options.onWait,
  signal: options.signal,
});

const sibling = (path: string, kind: string) =>
  `${path}.${kind}.${process.pid}.${randomBytes(4).toString("hex")}`;

const SIBLING_NAME = /\.(?:draft|stale)\.(?<pid>\d+)\.[0-9a-f]{8}$/;

export const lockSiblingOwnerOf = (name: string) => {
  const pid = SIBLING_NAME.exec(name)?.groups?.pid;

  return pid === undefined ? undefined : Number(pid);
};

const ownerRuns = async (directory: string, name: string) => {
  const text = await readFile(join(directory, name), "utf8").catch((error: unknown) =>
    hasErrorCode(error, "ENOENT") || hasErrorCode(error, "EISDIR") ? "" : undefined,
  );

  if (text === undefined) {
    return true;
  }

  const owner = Number.parseInt(text.split(" ")[0] ?? "", 10);

  return [owner, lockSiblingOwnerOf(name)].some(
    (pid) => pid !== undefined && Number.isInteger(pid) && pid > 0 && isProcessAlive(pid),
  );
};

export const anyLockOwnerRuns = async (directory: string) => {
  const names = await readdir(directory).catch((error: unknown) =>
    hasErrorCode(error, "ENOENT") ? [] : undefined,
  );

  if (names === undefined) {
    return true;
  }

  const found = await Promise.all(names.map((name) => ownerRuns(directory, name)));

  return found.some(Boolean);
};

const snapshotOf = async (path: string): Promise<LockSnapshot | undefined> => {
  const info = await stat(path).catch(() => undefined);

  if (info === undefined || !info.isFile()) {
    return undefined;
  }

  const handle = await open(path, "r").catch(() => undefined);
  const text = await handle?.readFile("utf8").catch(() => undefined);

  await handle?.close();

  if (text === undefined) {
    return undefined;
  }

  const [owner = "", boot = "", start = ""] = text.split(" ");

  return { owner: Number.parseInt(owner, 10), boot: Number(boot), start, mark: `${info.ino}:${text}` };
};

const isHeld = (snapshot: LockSnapshot) =>
  isLive({ pid: snapshot.owner, boot: snapshot.boot, start: snapshot.start });

const stillHeld = async (snapshot: LockSnapshot, settings: LockSettings) =>
  (snapshot.mark === settings.held && isProcessAlive(snapshot.owner)) || isHeld(snapshot);

const sameLock = (left: LockSnapshot | undefined, right: LockSnapshot) =>
  left !== undefined && left.mark === right.mark;

const restore = async (moved: string, path: string) => {
  await link(moved, path).catch(async () => {
    const taken = await stat(path).then(
      () => true,
      () => false,
    );

    if (!taken) {
      await rename(moved, path).catch(() => undefined);
    }
  });
};

const moveAside = async (path: string, stale: LockSnapshot) => {
  const moved = sibling(path, "stale");
  const renamed = await rename(path, moved).then(
    () => true,
    () => false,
  );

  if (!renamed) {
    return false;
  }

  const found = await snapshotOf(moved);

  if (found === undefined || (!sameLock(found, stale) && (await isHeld(found)))) {
    await restore(moved, path);
  }

  await rm(moved, { force: true }).catch(() => rmdir(moved).catch(() => undefined));

  return true;
};

class LockBusy extends LauncherError {}

const heldError = (
  path: string,
  snapshot: LockSnapshot | undefined,
  failedTakeover?: string,
  Kind: typeof LauncherError = LockBusy,
) => {
  const owner = snapshot !== undefined && Number.isInteger(snapshot.owner) ? ` (pid ${snapshot.owner})` : "";
  const held = `${path}: lock is held by another process${owner}`;

  if (snapshot !== undefined && failedTakeover === undefined) {
    return new Kind(held, "wait for it to finish and run the command again");
  }

  const message = failedTakeover === undefined ? held : `${held}, which has exited, and ${failedTakeover}`;

  return new Kind(message, `delete ${path} if no other pinata command is running, and run the command again`);
};

const takeOver = async (path: string, stale: LockSnapshot): Promise<boolean> => {
  const guard = `${path}.takeover`;

  const mark = await createPidLock(guard).catch((error: unknown) => {
    throw heldError(path, stale, `cannot be taken over: ${errorMessage(error)}`, LauncherError);
  });

  if (mark === undefined) {
    const holder = await snapshotOf(guard);

    const dead = holder !== undefined && !(await isHeld(holder));

    return dead && (await takeOver(guard, holder)) && takeOver(path, stale);
  }

  try {
    const current = await snapshotOf(path);

    if (current === undefined || !sameLock(current, stale)) {
      return true;
    }

    return !(await isHeld(current)) && (await moveAside(path, stale));
  } finally {
    await release(guard, mark);
  }
};

const removedEmptyDirectory = (path: string) =>
  rmdir(path).then(
    () => true,
    () => false,
  );

const acquire = async (path: string, settings: LockSettings): Promise<string> => {
  const mark = await createPidLock(path);

  if (mark !== undefined) {
    return mark;
  }

  if (await removedEmptyDirectory(path)) {
    return acquire(path, settings);
  }

  const snapshot = await snapshotOf(path);

  const dead = snapshot !== undefined && !(await stillHeld(snapshot, settings));

  if (dead && (await takeOver(path, snapshot))) {
    return acquire(path, settings);
  }

  if (Date.now() >= settings.deadline) {
    throw heldError(path, snapshot, dead ? "could not be taken over" : undefined);
  }

  settings.onWait?.();

  await sleep(settings.retryMs, undefined, { signal: settings.signal });

  return acquire(path, { ...settings, held: snapshot?.mark, onWait: undefined });
};

const failure = (path: string, error: unknown) => new LauncherError(`${path}: ${errorMessage(error)}`);

const createPidLock = async (path: string): Promise<string | undefined> => {
  const draft = sibling(path, "draft");

  const self = await processMark();
  const text = `${self.pid} ${self.boot} ${self.start} ${randomBytes(8).toString("hex")}`;

  await writeFile(draft, text, { mode: PRIVATE_FILE_MODE, flag: "wx" });

  try {
    const { ino } = await stat(draft);

    await link(draft, path);

    return `${ino}:${text}`;
  } catch (error) {
    if (hasErrorCode(error, "EEXIST")) {
      return undefined;
    }

    throw failure(path, error);
  } finally {
    await rm(draft, { force: true });
  }
};

const release = async (path: string, mark: string) => {
  if ((await snapshotOf(path))?.mark === mark) {
    await rm(path, { force: true });
  }
};

export const withFileLock = async <T>(
  path: string,
  action: () => Promise<T>,
  options: FileLockOptions = {},
) => {
  await mkdir(dirname(path), { recursive: true, mode: PRIVATE_DIR_MODE });

  const mark = await acquire(path, settingsOf(options));

  try {
    return await action();
  } finally {
    await release(path, mark);
  }
};

interface Waiting {
  signal?: AbortSignal;
  onWait?: () => void;
}

export const withWaitingLock = <T>(path: string, action: () => Promise<T>, waiting: Waiting) =>
  withFileLock(path, action, { timeoutMs: Number.POSITIVE_INFINITY, retryMs: WAITING_RETRY_MS, ...waiting });

export type LockOutcome<T> = { busy: true } | { busy: false; value: T };

export const withFileLockIfFree = async <T>(
  path: string,
  action: () => Promise<T>,
): Promise<LockOutcome<T>> => {
  const entered = { now: false };

  try {
    const value = await withFileLock(
      path,
      () => {
        entered.now = true;

        return action();
      },
      { timeoutMs: 0 },
    );

    return { busy: false, value };
  } catch (error) {
    if (!entered.now && error instanceof LockBusy) {
      return { busy: true };
    }

    throw error;
  }
};

interface Unless {
  skip: () => Promise<boolean>;
  signal?: AbortSignal;
  onWait?: () => void;
}

export const withFileLockUnless = async <T>(
  path: string,
  action: () => Promise<T>,
  unless: Unless,
): Promise<LockOutcome<T>> => {
  if (await unless.skip()) {
    return { busy: true };
  }

  const outcome = await withFileLockIfFree(path, action);

  if (!outcome.busy || unless.signal?.aborted === true) {
    return outcome;
  }

  unless.onWait?.();

  await sleep(WAITING_RETRY_MS, undefined, { signal: unless.signal }).catch(() => undefined);

  return withFileLockUnless(path, action, { ...unless, onWait: undefined });
};
