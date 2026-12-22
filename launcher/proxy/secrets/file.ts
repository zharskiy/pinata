import { readTextOrUndefined } from "../../../shared/helpers/index.ts";
import type { FileSecret } from "../../config/index.ts";
import { jsonPointerValue } from "../../shared/index.ts";
import type { CachedSecret } from "./cache.ts";
import { unavailable } from "./errors.ts";

export const fileSecret = async (key: string, ref: FileSecret): Promise<CachedSecret> => {
  const path = ref.file;
  const text = await readTextOrUndefined(path);

  if (text === undefined) {
    throw unavailable(`file secret for ${key}: ${path} is not readable`);
  }

  const value = jsonPointerValue(text, ref.key)?.replace(/[\r\n]+$/, "") ?? "";

  if (value === "") {
    throw unavailable(`file secret for ${key}: ${path} has no value at ${ref.key}`);
  }

  return { value };
};
