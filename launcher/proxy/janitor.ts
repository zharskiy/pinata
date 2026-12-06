import { type ChildProcess, type SpawnOptions, spawn as spawnProcess } from "node:child_process";
import { isPlainObject } from "../../helpers/index.ts";

export interface JanitorCommand {
  command: string;
  args: string[];
  env: Record<string, string>;
}

type SpawnProcess = (command: string, args: string[], options: SpawnOptions) => ChildProcess;

const isTextList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === "string");

const isTextRecord = (value: unknown): value is Record<string, string> =>
  isPlainObject(value) && Object.values(value).every((entry) => typeof entry === "string");

export const janitorOf = (value: unknown): JanitorCommand | undefined => {
  if (!isPlainObject(value) || typeof value.command !== "string") {
    return undefined;
  }

  return isTextList(value.args) && isTextRecord(value.env)
    ? { command: value.command, args: value.args, env: value.env }
    : undefined;
};

export const startJanitor = (janitor: JanitorCommand | undefined, spawn: SpawnProcess = spawnProcess) => {
  if (janitor === undefined) {
    return;
  }

  const child = spawn(janitor.command, janitor.args, {
    detached: true,
    stdio: ["ignore", 2, 2],
    env: { ...process.env, ...janitor.env },
  });

  child.once("error", () => undefined);

  child.unref();
};
