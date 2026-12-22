import { errorMessage, isPlainObject } from "../../../../../shared/helpers/index.ts";
import type { AgentRuntime, CodemodeShortfall } from "../../../../platform/pi-adapter/index.ts";
import {
  type ObjectParse,
  readSettingsFile,
  readSettingsFiles,
  readText,
  type SettingsLocation,
  type SettingsSchema,
  settingsPath,
} from "../../../../platform/shared/index.ts";
import {
  OVERRIDE_FIELDS,
  type OverrideField,
  overrideModel,
  overrideSkills,
  overrideThinking,
} from "./agent-override.ts";
import type { AgentOverride, AgentOverrides } from "./agent-schema.ts";
import { NAMESPACE } from "./paths.ts";

export type Settings = {
  maxConcurrent: number;
  maxDepth: number;
  softContextRatio: number;
  hardContextRatio: number;
  reserveTokens: number;
  inlineResultChars: number;
  failedLingerMs: number;
  doneLingerMs: number;
  renderThrottleMs: number;
  stopGraceSeconds: number;
  maxChainLength: number;
  disabledPlugins: string[];
  maxChildrenPerAgent: number;
  fetchTimeoutSeconds: number;
  fetchMaxBytes: number;
  fetchMaxChars: number;
  agents: AgentOverrides;
  knowledgeTool: string | undefined;
  customKnowledge: string | undefined;
};

export const SETTINGS_FILE = `${NAMESPACE}.json`;

export const DEFAULTS_FILE = `${NAMESPACE}-defaults.json`;

export const KNOWLEDGE_FILE = `${NAMESPACE}-knowledge.md`;

export const defaultSettings = (): Settings => ({
  maxConcurrent: 12,
  maxDepth: 3,
  softContextRatio: 0.8,
  hardContextRatio: 1.15,
  reserveTokens: 16_384,
  inlineResultChars: 8_000,
  failedLingerMs: 30_000,
  doneLingerMs: 10_000,
  renderThrottleMs: 250,
  stopGraceSeconds: 60,
  maxChainLength: 3,
  disabledPlugins: [],
  maxChildrenPerAgent: 6,
  fetchTimeoutSeconds: 20,
  fetchMaxBytes: 5_000_000,
  fetchMaxChars: 40_000,
  agents: {},
  knowledgeTool: undefined,
  customKnowledge: undefined,
});

const range = (min: number, max: number) => ({ type: "number", min, max }) as const;

const OVERRIDE_PARSERS: Record<string, (value: unknown) => OverrideField> = {
  model: overrideModel,
  thinking: overrideThinking,
  skills: overrideSkills,
};

const DEFAULT_FIELDS = ["model", "thinking"] as const;

const parseOverride = (name: string, raw: unknown, allowed: readonly string[]) => {
  if (!isPlainObject(raw)) {
    return { errors: [`${name} must be an object with ${allowed.join(", ")}`] };
  }

  const unknownKeys = Object.keys(raw).filter((key) => !allowed.includes(key));
  const errors = unknownKeys.map(
    (key) =>
      `${name}.${key} cannot be overridden (only ${allowed.join(", ")}); write your own agent file instead`,
  );
  const fields = allowed
    .filter((key) => raw[key] !== undefined)
    .map((key) => OVERRIDE_PARSERS[key](raw[key]));

  errors.push(
    ...fields.flatMap((field) =>
      [field.error, field.notice].flatMap((text) => (text ? [`${name}.${text}`] : [])),
    ),
  );

  const override: AgentOverride = Object.assign({}, ...fields.map((field) => field.patch));

  return { override, errors };
};

const parseOverrides = (
  value: Record<string, unknown>,
  allowed: readonly string[] = OVERRIDE_FIELDS,
): ObjectParse => {
  const parsed = Object.entries(value).map(([name, raw]) => ({ name, ...parseOverride(name, raw, allowed) }));
  const overrides: AgentOverrides = Object.fromEntries(
    parsed.flatMap(({ name, override }) => (override ? [[name, override]] : [])),
  );

  return { value: overrides, errors: parsed.flatMap((entry) => entry.errors) };
};

const mergeOverrides = (lower: AgentOverrides = {}, higher: AgentOverrides = {}): AgentOverrides =>
  Object.fromEntries(
    Array.from(new Set([...Object.keys(lower), ...Object.keys(higher)])).map((name) => [
      name,
      { ...lower[name], ...higher[name] },
    ]),
  );

const settingsSchema: SettingsSchema<Settings> = {
  maxConcurrent: range(1, 64),
  maxDepth: range(2, 4),
  softContextRatio: range(0.1, 1),
  hardContextRatio: range(1, 2),
  reserveTokens: range(0, 200_000),
  inlineResultChars: range(0, 1_000_000),
  failedLingerMs: range(0, 3_600_000),
  doneLingerMs: range(0, 3_600_000),
  renderThrottleMs: range(0, 10_000),
  stopGraceSeconds: range(0, 3_600),
  maxChainLength: range(1, 20),
  disabledPlugins: { type: "list", of: "plugin ids" },
  maxChildrenPerAgent: range(0, 50),
  fetchTimeoutSeconds: range(1, 300),
  fetchMaxBytes: range(10_000, 100_000_000),
  fetchMaxChars: range(1_000, 1_000_000),
  agents: { type: "object", of: "agent overrides", parse: parseOverrides },
  knowledgeTool: {
    type: "pattern",
    pattern: /^[A-Za-z0-9_-]{1,40}$/,
    of: "an MCP server name of up to 40 letters, digits, _ and -",
  },
};

const defaultsSchema: SettingsSchema<Pick<Settings, "agents">> = {
  agents: { type: "object", of: "agent defaults", parse: (value) => parseOverrides(value, DEFAULT_FIELDS) },
};

export const settingsPaths = (info: { agentDir: string; cwd: string }) => ({
  project: settingsPath(info, "project", SETTINGS_FILE),
  user: settingsPath(info, "user", SETTINGS_FILE),
});

export const disabledPlugins = (agentDir: string) =>
  readSettingsFile(settingsSchema, settingsPath({ agentDir, cwd: "" }, "user", SETTINGS_FILE)).patch
    .disabledPlugins ?? [];

const readCustomKnowledge = (location: SettingsLocation, errors: string[]) => {
  const path = settingsPath(location, "user", KNOWLEDGE_FILE);

  try {
    return readText(path)?.trim() || undefined;
  } catch (error) {
    errors.push(`${path}: ${errorMessage(error)}; the shipped knowledge text is used`);

    return undefined;
  }
};

export const loadSettings = (location: SettingsLocation) => {
  const { user, project, errors } = readSettingsFiles(settingsSchema, SETTINGS_FILE, location);
  const { disabledPlugins: ignoredPlugins, knowledgeTool: ignoredKnowledge, ...projectPatch } = project;
  const userOnly = { disabledPlugins: ignoredPlugins, knowledgeTool: ignoredKnowledge };

  errors.push(
    ...Object.entries(userOnly)
      .filter(([, value]) => value !== undefined)
      .map(
        ([key]) =>
          `${settingsPath(location, "project", SETTINGS_FILE)}: ${key} is read from the user settings file only`,
      ),
  );

  const defaults = readSettingsFiles(defaultsSchema, DEFAULTS_FILE, location, "user");

  errors.push(...defaults.errors);

  const agents = mergeOverrides(mergeOverrides(defaults.user.agents, user.agents), projectPatch.agents);
  const customKnowledge =
    user.knowledgeTool === undefined ? undefined : readCustomKnowledge(location, errors);

  return { settings: { ...defaultSettings(), ...user, ...projectPatch, agents, customKnowledge }, errors };
};

const shortfallMessage = ({ setting, workers, wanted }: CodemodeShortfall) =>
  `${setting}=${workers} is below the ${wanted} codemode workers the agents may need; agents' codemode scripts may wait or fail`;

export const reloadSettings = (
  settings: Settings,
  location: SettingsLocation,
  runtime: Pick<AgentRuntime, "reserveCodemodeWorkers">,
  report: (errors: readonly string[]) => void,
) => {
  const loaded = loadSettings(location);

  Object.assign(settings, loaded.settings);

  const shortfall = runtime.reserveCodemodeWorkers(settings.maxConcurrent);

  report(shortfall ? [...loaded.errors, shortfallMessage(shortfall)] : loaded.errors);
};
