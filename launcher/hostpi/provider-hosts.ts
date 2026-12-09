import { readdir, rm, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { errorMessage, isPlainObject } from "../../shared/helpers/index.ts";
import {
  type CommandRunner,
  isSafeVersion,
  launcherRoot,
  parseJsonObject,
  readJsonObject,
  stateLayout,
  writeJsonFile,
} from "../shared/index.ts";
import type { HostPi, ProviderHosts } from "./types.ts";

export interface ProviderHostsInput {
  stateDir: string;
  runner: CommandRunner;
  pi: HostPi;
}

export interface ProviderHostsResult {
  hosts: ProviderHosts;
  notices: string[];
}

const SCRIPT = "provider-hosts.mjs";

const SCRIPT_TIMEOUT_MS = 30_000;

const TABLE_SUFFIX = ".json";

const OTHER_TABLE_KEPT_MS = 4 * 7 * 24 * 60 * 60 * 1000;

const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

const isTable = (value: unknown): value is ProviderHosts =>
  isPlainObject(value) &&
  Object.values(value).every(
    (entry) =>
      isPlainObject(entry) &&
      isStringList(entry.hosts) &&
      (entry.envVars === undefined || isStringList(entry.envVars)),
  );

const parseTable = (text: string) => {
  const value = parseJsonObject(text);

  return isTable(value) ? value : undefined;
};

const unavailable = (reason: string): ProviderHostsResult => ({
  hosts: {},
  notices: [`provider host table unavailable (${reason}); built-in providers get no credential rules`],
});

const cachedTable = async (path: string | undefined) => {
  const value = path === undefined ? undefined : await readJsonObject(path);

  return isTable(value) ? value : undefined;
};

const isUnusedTable = async (path: string) => {
  const info = await stat(path).catch(() => undefined);

  return info !== undefined && Date.now() - info.mtimeMs > OTHER_TABLE_KEPT_MS;
};

const removeOldTable = async (path: string) => {
  if (await isUnusedTable(path)) {
    await rm(path, { force: true }).catch(() => undefined);
  }
};

const removeOldTables = async (cache: string) => {
  const dir = dirname(cache);
  const names = await readdir(dir).catch(() => []);
  const others = names.filter((name) => name.endsWith(TABLE_SUFFIX) && name !== basename(cache));

  await Promise.all(others.map((name) => removeOldTable(join(dir, name))));
};

const runScript = async (
  input: ProviderHostsInput,
  cache: string | undefined,
): Promise<ProviderHostsResult> => {
  const script = join(launcherRoot(), "hostpi", SCRIPT);
  const result = await input.runner
    .run(process.execPath, [script, input.pi.packageDir], { timeoutMs: SCRIPT_TIMEOUT_MS })
    .catch((error: unknown) => ({ code: 1, stdout: "", stderr: errorMessage(error) }));

  if ("timedOut" in result && result.timedOut === true) {
    return unavailable(`no answer within ${SCRIPT_TIMEOUT_MS / 1000} s`);
  }

  const table = result.code === 0 ? parseTable(result.stdout) : undefined;

  if (table === undefined) {
    return unavailable(
      result.code === 0 ? "unreadable output" : result.stderr.trim() || `exit ${result.code}`,
    );
  }

  if (cache !== undefined) {
    await writeJsonFile(cache, table);

    await removeOldTables(cache);
  }

  return { hosts: table, notices: [] };
};

export const readProviderHosts = async (input: ProviderHostsInput): Promise<ProviderHostsResult> => {
  const cache = isSafeVersion(input.pi.version)
    ? stateLayout(input.stateDir).providerHosts(input.pi.version)
    : undefined;
  const cached = await cachedTable(cache);

  return cached === undefined ? runScript(input, cache) : { hosts: cached, notices: [] };
};
