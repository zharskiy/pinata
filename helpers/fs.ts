import { readFile } from "node:fs/promises";

export const readTextOrUndefined = (path: string) => readFile(path, "utf8").catch(() => undefined);

export const readTextIfExists = async (path: string) => {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return undefined;
    }

    throw error;
  }
};
