import { readFile } from "node:fs/promises";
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
