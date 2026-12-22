export type ValueSpec =
  | { type: "string" }
  | { type: "boolean" }
  | { type: "enum"; values: ReadonlyArray<string | number | boolean> }
  | { type: "stringList" }
  | { type: "fileName" }
  | { type: "version" }
  | { type: "anyOf"; of: readonly ValueSpec[] }
  | { type: "json" };

export type UserValueSpec = Extract<ValueSpec, { type: "string" | "enum" | "json" }>;

export type FileKeys = Readonly<Record<string, ValueSpec>>;

export type WriteBackTable = Readonly<Record<string, FileKeys>>;

export const SETTINGS_FILE_NAME = "settings.json";

export const MAX_WRITE_BACK_CHARS = 512;

const EXTENSION_FILE = /^pi-[a-z0-9-]+\.json$/;

const NEVER_WRITTEN_FILES = ["auth.json", "models.json", "mcp.json", "mcp-auth.json", "trust.json"];

export const HOST_ONLY_SETTINGS = [
  "npmCommand",
  "selfUpdateCommand",
  "shellPath",
  "shellCommandPrefix",
  "externalEditor",
  "httpProxy",
  "sessionDir",
];

const text: ValueSpec = { type: "string" };

const flag: ValueSpec = { type: "boolean" };

const oneOf = (values: readonly string[]): ValueSpec => ({ type: "enum", values });

const QUEUE_MODES = oneOf(["all", "one-at-a-time"]);

export const BUILT_IN_WRITE_BACK: WriteBackTable = {
  [SETTINGS_FILE_NAME]: {
    defaultProvider: text,
    defaultModel: text,
    defaultThinkingLevel: oneOf(["off", "minimal", "low", "medium", "high", "xhigh", "max"]),
    enabledModels: { type: "stringList" },
    theme: { type: "fileName" },
    hideThinkingBlock: flag,
    quietStartup: { type: "anyOf", of: [flag, oneOf(["header"])] },
    collapseChangelog: flag,
    lastChangelogVersion: { type: "version" },
    doubleEscapeAction: oneOf(["fork", "tree", "none"]),
    treeFilterMode: oneOf(["default", "no-tools", "user-only", "labeled-only", "all"]),
    steeringMode: QUEUE_MODES,
    followUpMode: QUEUE_MODES,
  },
};

export const isNeverWrittenFile = (name: string) => NEVER_WRITTEN_FILES.includes(name);

export const writeBackFileProblem = (name: string) => {
  if (isNeverWrittenFile(name)) {
    return "is never written back to the host";
  }

  return name === SETTINGS_FILE_NAME || EXTENSION_FILE.test(name)
    ? undefined
    : "must be a pi-<name>.json file of lowercase letters, digits and dashes";
};

const BUILT_IN_SETTINGS = BUILT_IN_WRITE_BACK[SETTINGS_FILE_NAME];

const ceilingKeys = (file: string, keys: FileKeys): FileKeys =>
  file === SETTINGS_FILE_NAME
    ? Object.fromEntries(
        Object.keys(keys)
          .filter((key) => Object.hasOwn(BUILT_IN_SETTINGS, key))
          .map((key) => [key, BUILT_IN_SETTINGS[key]]),
      )
    : keys;

export const withinCeiling = (table: WriteBackTable): WriteBackTable =>
  Object.fromEntries(
    Object.entries(table)
      .filter(([file]) => writeBackFileProblem(file) === undefined)
      .map(([file, keys]) => [file, ceilingKeys(file, keys)]),
  );
