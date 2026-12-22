import { errorMessage, isPlainObject } from "../../../../../shared/helpers/index.ts";
import {
  readText,
  type SettingsScope,
  settingsPath,
  writeSettingsFile,
} from "../../../../platform/shared/index.ts";
import { SETTINGS_FILE } from "../model/settings.ts";
import type { SetupChange } from "./scope.ts";

const NOT_AN_OBJECT = '"agents" is not an object; fix it by hand first';

const readObject = (path: string): Record<string, unknown> => {
  const text = readText(path) ?? "";
  const parsed: unknown = text.trim() ? JSON.parse(text) : {};

  if (!isPlainObject(parsed)) {
    throw new Error("the file is not a JSON object; fix it by hand first");
  }

  return parsed;
};

const writeObject = (
  location: { agentDir: string; cwd: string },
  scope: SettingsScope,
  next: Record<string, unknown>,
) => writeSettingsFile(location, scope, SETTINGS_FILE, `${JSON.stringify(next, null, 2)}\n`);

export const mergeChanges = (current: Record<string, unknown>, changes: SetupChange[]) => {
  const agents = current.agents ?? {};

  if (!isPlainObject(agents)) {
    throw new Error(NOT_AN_OBJECT);
  }

  const merged: Record<string, unknown> = { ...agents };

  changes.forEach(({ name, patch }) => {
    const existing = merged[name];

    merged[name] = { ...(isPlainObject(existing) ? existing : {}), ...patch };
  });

  return { ...current, agents: merged };
};

export const writeChanges = (
  location: { agentDir: string; cwd: string },
  scope: SettingsScope,
  changes: SetupChange[],
): string | undefined => {
  const path = settingsPath(location, scope, SETTINGS_FILE);

  try {
    const next = mergeChanges(readObject(path), changes);

    writeObject(location, scope, next);

    return undefined;
  } catch (error) {
    return `cannot save ${path}: ${errorMessage(error)}`;
  }
};

export type ResetField = "model" | "thinking" | "skills";

const withoutKeys = (entry: Record<string, unknown>, fields: readonly ResetField[]) =>
  Object.fromEntries(Object.entries(entry).filter(([field]) => !fields.some((reset) => reset === field)));

export const withoutFields = (current: Record<string, unknown>, fields: readonly ResetField[]) => {
  const agents = current.agents ?? {};

  if (!isPlainObject(agents)) {
    throw new Error(NOT_AN_OBJECT);
  }

  const holds = (entry: unknown): entry is Record<string, unknown> =>
    isPlainObject(entry) && fields.some((field) => entry[field] !== undefined);

  if (!Object.values(agents).some(holds)) {
    return undefined;
  }

  const kept = Object.entries(agents).flatMap(([name, entry]) => {
    if (!holds(entry)) {
      return [[name, entry]];
    }

    const rest = withoutKeys(entry, fields);

    return Object.keys(rest).length > 0 ? [[name, rest]] : [];
  });

  return { ...current, agents: Object.fromEntries(kept) };
};

/** Paths among `scopes` whose files hold `fields`; with `write`, rewrites them without. Reads every file first, so an invalid one stops all writes; creates no file. A failed write keeps the files written before it, listed in `written`. */
export const resetFields = (
  location: { agentDir: string; cwd: string },
  scopes: readonly SettingsScope[],
  fields: readonly ResetField[],
  write: boolean,
): { paths: string[] } | { error: string; written: string[] } => {
  const planned = scopes.map((scope) => {
    const path = settingsPath(location, scope, SETTINGS_FILE);

    try {
      return { scope, path, next: withoutFields(readObject(path), fields) };
    } catch (error) {
      return { scope, path, error: `cannot reset ${path}: ${errorMessage(error)}` };
    }
  });
  const failed = planned.find((entry) => entry.error !== undefined)?.error;

  if (failed) {
    return { error: failed, written: [] };
  }

  const changed = planned.flatMap(({ scope, path, next }) => (next ? [{ scope, path, next }] : []));
  const writeFailure = (entry: (typeof changed)[number]) => {
    try {
      writeObject(location, entry.scope, entry.next);

      return undefined;
    } catch (error) {
      return `cannot reset ${entry.path}: ${errorMessage(error)}`;
    }
  };
  let failure = undefined as string | undefined;
  const written = write
    ? changed
        .filter((entry) => {
          failure ??= writeFailure(entry);

          return failure === undefined;
        })
        .map((entry) => entry.path)
    : [];

  return failure ? { error: failure, written } : { paths: changed.map((entry) => entry.path) };
};

export const overriddenFields = (path: string, changes: SetupChange[]) => {
  try {
    const agents = readObject(path).agents;

    if (!isPlainObject(agents)) {
      return [];
    }

    return changes.flatMap(({ name, patch }) => {
      const set = agents[name];

      return isPlainObject(set)
        ? Object.keys(patch)
            .filter((field) => set[field] !== undefined)
            .map((field) => `agents.${name}.${field}`)
        : [];
    });
  } catch {
    return [];
  }
};
