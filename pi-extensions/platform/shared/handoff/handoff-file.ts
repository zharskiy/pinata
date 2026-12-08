import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { hasErrorCode } from "../../../../shared/helpers/index.ts";

const write = (path: string, text: string) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

export const writeHandoffFile = (path: string, text: string) => {
  try {
    write(path, text);
  } catch (error) {
    if (!hasErrorCode(error, "ENOENT")) {
      throw error;
    }

    write(path, text);
  }
};
