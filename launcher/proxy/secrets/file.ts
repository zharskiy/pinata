import { readTextOrUndefined } from "../../../shared/helpers/index.ts";
import type { FileSecret } from "../../config/index.ts";
import { expandHome, toolConfigValue } from "../../shared/index.ts";
import type { CachedSecret } from "./cache.ts";
import { unavailable } from "./errors.ts";

export const fileSecret = async (key: string, ref: FileSecret, home: string): Promise<CachedSecret> => {
  const path = expandHome(ref.file, home);
  const text = await readTextOrUndefined(path);

  if (text === undefined) {
    throw unavailable(`file secret for ${key}: ${path} is not readable`);
  }

  const value = toolConfigValue(text, ref)?.replace(/[\r\n]+$/, "") ?? "";

  if (value === "") {
    throw unavailable(`file secret for ${key}: ${path} has no ${ref.format ?? "json"} value at ${ref.key}`);
  }

  return { value };
};
