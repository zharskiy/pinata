import { dirname } from "node:path";
import { hasErrorCode, isDirectorySync } from "../../../../shared/helpers/index.ts";
import { globalRecord } from "./global-record.ts";

const reportedFolders = () => globalRecord("unreachable-session-folders", () => new Set<string>());

const unreachableFolderNotice = (folder: string) =>
  `The session folder ${folder} is no longer reachable, so nothing in this session is being saved from now on. Exit and start pi again.`;

const isFolderGone = (folder: string) => {
  try {
    return !isDirectorySync(folder);
  } catch {
    return true;
  }
};

const isUnreachableFolder = (error: unknown, folder: string | undefined): folder is string =>
  folder !== undefined && hasErrorCode(error, "ENOENT") && isFolderGone(folder);

export const writeToSession = (write: () => void, file: string | undefined, warn: (text: string) => void) => {
  try {
    write();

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
