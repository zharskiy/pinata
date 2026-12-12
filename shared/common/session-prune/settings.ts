import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { hasErrorCode, isPlainObject, parseJsonOrUndefined } from "../../helpers/index.ts";

export const NAMESPACE = "pi-prune";

export const SETTINGS_FILE = `${NAMESPACE}.json`;

const MIN_DAYS = 30;

export const INTERVALS = [MIN_DAYS, 60, 90, 180, 365];

export const DEFAULT_DAYS = 180;

export const sweptDays = (days: number) => Math.max(days, MIN_DAYS);

export const DAYS = { type: "number", min: 0, max: 36_500, integer: true } as const;

export const validDays = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= DAYS.min && value <= DAYS.max;

const textOf = (path: string) =>
  readFile(path, "utf8").then(
    (text) => ({ text }),
    (error: unknown) => ({ missing: hasErrorCode(error, "ENOENT") }),
  );

export const readDays = async (agentDir: string): Promise<number | undefined> => {
  const read = await textOf(join(agentDir, SETTINGS_FILE));

  if (!("text" in read)) {
    return read.missing ? DEFAULT_DAYS : undefined;
  }

  const settings = parseJsonOrUndefined(read.text);

  if (!isPlainObject(settings)) {
    return undefined;
  }

  if (settings.days === undefined) {
    return DEFAULT_DAYS;
  }

  return validDays(settings.days) ? settings.days : undefined;
};
