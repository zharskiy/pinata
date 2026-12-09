import {
  errorMessage,
  isPlainObject,
  parseJsonOrUndefined,
  readTextIfExists,
  readTextOrUndefined,
} from "../../shared/helpers/index.ts";
import { writeLauncherFile } from "./atomic-write.ts";
import { LauncherError } from "./errors.ts";

export type JsonObject = Record<string, unknown>;

interface WriteJsonOptions {
  mode?: number;
}

export const parseJsonObject = (text: string): JsonObject | undefined => {
  const parsed = parseJsonOrUndefined(text);

  return isPlainObject(parsed) ? parsed : undefined;
};

export const readJsonObject = async (path: string): Promise<JsonObject | undefined> => {
  const text = await readTextOrUndefined(path);

  return text === undefined ? undefined : parseJsonObject(text);
};

export const readText = (path: string) =>
  readTextIfExists(path).catch((error: unknown) => {
    throw new LauncherError(`${path}: ${errorMessage(error)}`);
  });

export const readJsonFile = async <T>(path: string): Promise<T | undefined> => {
  const text = await readText(path);

  if (text === undefined) {
    return undefined;
  }

  try {
    return JSON.parse(text) as T;
  } catch (error) {
    throw new LauncherError(`${path}: invalid JSON (${errorMessage(error)})`, "fix or remove the file");
  }
};

export const jsonText = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

export const writeJsonFile = (path: string, value: unknown, options: WriteJsonOptions = {}) =>
  writeLauncherFile(path, jsonText(value), options);
