import { dirname } from "node:path";
import {
  createOutageBudget,
  hasErrorCode,
  isDirectorySync,
  type OutageClock,
  withFileOutageRetry,
} from "../../../../shared/helpers/index.ts";
import { globalRecord } from "./global-record.ts";

const reportedFolders = () => globalRecord("unreachable-session-folders", () => new Set<string>());

const unreachableFolderNotice = (folder: string) =>
  `The session folder ${folder} could not be reached, so entries written while it is unreachable are lost. If this keeps happening, exit and start pi again.`;

const markReachable = (file: string | undefined) => {
  if (file !== undefined) {
    reportedFolders().delete(dirname(file));
  }
};

const isFolderGone = (folder: string) => {
  try {
    return !isDirectorySync(folder);
  } catch {
    return true;
  }
};

const isUnreachableFolder = (error: unknown, folder: string | undefined): folder is string =>
  folder !== undefined &&
  (hasErrorCode(error, "EMFILE") || (hasErrorCode(error, "ENOENT") && isFolderGone(folder)));

export const writeToSession = (write: () => void, file: string | undefined, warn: (text: string) => void) => {
  try {
    write();

    markReachable(file);

    return true;
  } catch (error) {
    const folder = file === undefined ? undefined : dirname(file);

    if (!isUnreachableFolder(error, folder)) {
      throw error;
    }

    const reported = reportedFolders();

    if (!reported.has(folder)) {
      reported.add(folder);

      warn(unreachableFolderNotice(folder));
    }

    return false;
  }
};

type Persist = (entry: unknown) => void;

interface PersistingManager {
  _persist?: Persist;
  getSessionFile?: () => string | undefined;
}

const keptManagers = () => globalRecord("kept-session-managers", () => new WeakSet<object>());

const sharedOutage = () => globalRecord("session-folder-outage", createOutageBudget);

export const withSessionFolderRetry = <A extends unknown[], T>(
  action: (...args: A) => T,
  clock?: OutageClock,
) => withFileOutageRetry(action, { budget: sharedOutage(), clock });

export const keepSessionWrites = (sessionManager: object, clock?: OutageClock) => {
  const manager = sessionManager as PersistingManager;
  const kept = keptManagers();

  if (typeof manager._persist !== "function" || kept.has(manager)) {
    return;
  }

  kept.add(manager);

  const persist = manager._persist.bind(manager);

  manager._persist = withSessionFolderRetry((entry: unknown) => {
    persist(entry);

    markReachable(manager.getSessionFile?.());
  }, clock);
};
