import {
  type Found,
  findServers,
  MIGRATORS,
  type Migrator,
  type Plan,
  planImport,
  type Skipped,
} from "../../../../shared/common/mcp-migrate/index.ts";
import { errorMessage, homeRelative } from "../../../../shared/helpers/index.ts";
import {
  readText,
  type SettingsScope,
  settingsPath,
  writeSettingsFile,
} from "../../../platform/shared/index.ts";

export const MCP_FILE = "mcp.json";

const NOT_SELECTED = "not selected";

export type Pair = {
  migrator: Migrator;
  scope: SettingsScope;
  found: Found;
  plan: Plan;
  path: string;
  target: string;
  text?: string;
};

type Scan =
  | { kind: "pairs"; pairs: Pair[] }
  | { kind: "untrusted" }
  | { kind: "empty"; files: string[]; targets: string[]; skipped: Skipped[]; present: boolean };

type Prepared = { found: Found; pair?: Pair; problem?: string };

type Places = { home: string; cwd: string; agentDir: string; env: NodeJS.ProcessEnv };

const hasServers = (found: Found) => found.origins.some((origin) => Object.keys(origin.servers).length > 0);

const fixFirst = (error: string) => `${error}; fix it first, nothing written`;

export const prepareImport = (migrator: Migrator, scope: SettingsScope, places: Places): Prepared => {
  const found = findServers(migrator, scope, places);

  if (!hasServers(found)) {
    return { found };
  }

  const path = settingsPath(places, scope, MCP_FILE);
  const target = scope === "project" ? `.pi/${MCP_FILE}` : homeRelative(path, places.home);
  let text: string | undefined;

  try {
    text = readText(path);
  } catch (error) {
    return { found, problem: `cannot read ${path}: ${errorMessage(error)}` };
  }

  const plan = planImport(found.origins, { label: target, text }, places);

  if (plan.error) {
    return { found, problem: fixFirst(plan.error) };
  }

  return { found, pair: { migrator, scope, found, plan, path, target, text } };
};

export const writeImport = (
  pair: Pair,
  text: string | undefined,
  places: Pick<Places, "cwd" | "agentDir">,
) => {
  if (text === undefined) {
    return undefined;
  }

  try {
    writeSettingsFile(places, pair.scope, MCP_FILE, text);

    return undefined;
  } catch (error) {
    return `cannot write ${pair.path}: ${errorMessage(error)}`;
  }
};

export const selectedPlan = (pair: Pair, names: readonly string[], places: Places) => {
  const chosen = new Set(names);
  const origins = pair.found.origins.map((origin) => ({
    ...origin,
    servers: Object.fromEntries(Object.entries(origin.servers).filter(([name]) => chosen.has(name))),
  }));
  const plan = planImport(origins, { label: pair.target, text: pair.text }, places);
  const unchecked = pair.plan.added
    .filter((entry) => !chosen.has(entry.name))
    .map((entry) => ({ name: entry.name, origin: entry.origin, reason: NOT_SELECTED }));

  return {
    plan: { ...plan, skipped: [...pair.plan.skipped, ...unchecked] },
    problem: plan.error ? fixFirst(plan.error) : undefined,
  };
};

const foundNames = (pair: Pair) => [
  ...new Set(pair.found.origins.flatMap((origin) => Object.keys(origin.servers))),
];

const allPresent = (pair: Pair) => {
  const present = new Set(pair.plan.skipped.filter((skip) => skip.present).map((skip) => skip.name));

  return foundNames(pair).every((name) => present.has(name));
};

const visibleScope = (scope: SettingsScope, trusted: boolean) => trusted || scope === "user";

const scanPairs = (candidates: readonly Pair[], trusted: boolean): Scan => {
  const addable = candidates.filter((pair) => pair.plan.added.length > 0);
  const pairs = addable.filter((pair) => visibleScope(pair.scope, trusted));

  if (pairs.length > 0) {
    return { kind: "pairs", pairs };
  }

  if (addable.length > 0) {
    return { kind: "untrusted" };
  }

  const withServers = candidates.filter(
    (pair) => visibleScope(pair.scope, trusted) && foundNames(pair).length > 0,
  );
  const files = withServers.flatMap((pair) =>
    pair.found.origins
      .filter((origin) => Object.keys(origin.servers).length > 0)
      .map((origin) => origin.label),
  );

  return {
    kind: "empty",
    files,
    targets: [...new Set(withServers.map((pair) => pair.target))],
    skipped: withServers.flatMap((pair) => pair.plan.skipped),
    present: withServers.length > 0 && withServers.every(allPresent),
  };
};

export const surveyImports = (places: Places, trusted: boolean, scopes: readonly SettingsScope[]) => {
  const pairs = MIGRATORS.flatMap((migrator) => scopes.map((scope) => ({ migrator, scope })));
  const prepared = pairs.map(({ migrator, scope }) => ({ scope, ...prepareImport(migrator, scope, places) }));
  const visible = prepared.filter((item) => visibleScope(item.scope, trusted));
  const candidates = prepared.flatMap((item) => (item.pair ? [item.pair] : []));

  return {
    warnings: [...new Set(visible.flatMap((item) => item.found.problems))],
    problems: [...new Set(visible.flatMap((item) => (item.problem ? [item.problem] : [])))],
    checked: [...new Set(visible.flatMap((item) => item.found.checked))],
    scan: scanPairs(candidates, trusted),
  };
};
