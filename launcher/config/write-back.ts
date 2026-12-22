import type { WriteBackConfig } from "./types.ts";
import {
  BUILT_IN_WRITE_BACK,
  SETTINGS_FILE_NAME,
  type WriteBackTable,
  writeBackFileProblem,
} from "./write-back-table.ts";

export const writeBackTableOf = (config: WriteBackConfig): WriteBackTable =>
  config.enabled ? { ...BUILT_IN_WRITE_BACK, ...config.add } : {};

export const copiedFilesOf = (config: WriteBackConfig) =>
  Object.keys(config.add).filter(
    (file) => file !== SETTINGS_FILE_NAME && writeBackFileProblem(file) === undefined,
  );
