import { statSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { hasErrorCode } from "./errors.ts";

export const readTextOrUndefined = (path: string) => readFile(path, "utf8").catch(() => undefined);

export const readTextIfExists = async (path: string) => {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) {
      return undefined;
    }

    throw error;
  }
};

export const fileSizeOrZero = (path: string) => {
  try {
    return statSync(path).size;
  } catch {
    return 0;
  }
};

export const isDirectory = async (path: string) =>
  (await stat(path).catch(() => undefined))?.isDirectory() === true;

export const isDirectorySync = (path: string) =>
  statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;

export const PERMISSION_BITS = 0o777;

export const MODE_BITS = 0o7777;

export const OWNER_ACCESS_BITS = 0o700;

export const PRIVATE_FILE_MODE = 0o600;

export const PRIVATE_DIR_MODE = 0o700;
