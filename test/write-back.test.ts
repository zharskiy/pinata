import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CHANGELOG_SEEN } from "../common/sandbox-contract/index.ts";
import { INTERVALS, SETTINGS_FILE as PRUNE_FILE } from "../common/session-prune/index.ts";
import {
  BUILT_IN_EXTENSION_FILES,
  BUILT_IN_WRITE_BACK,
  NEVER_WRITTEN_KEYS,
  SUBAGENTS_AGENTS_DIR,
  SUBAGENTS_KNOWLEDGE_FILE,
} from "../launcher/config/index.ts";
import { useTempDirs } from "./framework/index.ts";

type Settings = {
  file?: string;
  schema?: Record<string, unknown>;
  defaults(paths: { root: string; agentDir: string }): Record<string, unknown>;
};

type Options = { namespace: string; settings?: Settings };

const ROOT = join(import.meta.dirname, "..");
const BY_SETTINGS = ["notifications", "session-limits", "prune"];
const BY_DEFAULTS = "subagents";
const BY_TEXT = "style";
const NOT_SHARED: Readonly<Record<string, readonly string[]>> = { "pi-subagents.json": ["customKnowledge"] };
const NAMESPACE_FILE = `export const SETTINGS_FILE = \`\${NAMESPACE}.json\`;`;

const temp = useTempDirs();

const optionsOf = async (folder: string): Promise<Options> =>
  (await import(join(ROOT, "extensions", folder, "index.ts"))).default.options;

const settingsOf = async (folder: string) => {
  const { settings } = await optionsOf(folder);

  if (settings === undefined) {
    throw new Error(`extensions/${folder} exposes no settings`);
  }

  return settings;
};

const keysOf = (settings: Settings) =>
  Object.keys(settings.schema ?? settings.defaults({ root: "", agentDir: temp.make() }));

const sharedKeys = (file: string, keys: string[]) =>
  keys.filter((key) => !NOT_SHARED[file]?.includes(key)).sort();

const tableKeys = (file: string) =>
  [...Object.keys(BUILT_IN_WRITE_BACK[file] ?? {}), ...(NEVER_WRITTEN_KEYS[file] ?? [])].sort();

const sourceLines = (path: string) => readFileSync(join(ROOT, path), "utf8").split("\n");

const namespaceFile = async (folder: string) => `${(await optionsOf(folder)).namespace}.json`;

describe("write-back table against the extensions", () => {
  it.each(BY_SETTINGS)(
    "names the settings file and every key that %s exports in its settings",
    async (folder) => {
      const settings = await settingsOf(folder);
      const file = settings.file ?? "";

      expect(BUILT_IN_EXTENSION_FILES).toContain(file);
      expect(tableKeys(file)).toEqual(sharedKeys(file, keysOf(settings)));
    },
  );

  it(`names every key of ${BY_DEFAULTS}' exported defaults, and its file by the source line that builds it`, async () => {
    const file = await namespaceFile(BY_DEFAULTS);

    expect(sourceLines(`extensions/${BY_DEFAULTS}/core/model/settings.ts`)).toContain(NAMESPACE_FILE);
    expect(BUILT_IN_EXTENSION_FILES).toContain(file);
    expect(tableKeys(file)).toEqual(sharedKeys(file, keysOf(await settingsOf(BY_DEFAULTS))));
  });

  it(`names ${BY_DEFAULTS}' knowledge file and user agents folder by the source lines that build them`, async () => {
    const { namespace } = await optionsOf(BY_DEFAULTS);

    expect(sourceLines(`extensions/${BY_DEFAULTS}/core/model/settings.ts`)).toContain(
      `export const KNOWLEDGE_FILE = \`\${NAMESPACE}-knowledge.md\`;`,
    );
    expect(SUBAGENTS_KNOWLEDGE_FILE).toBe(`${namespace}-knowledge.md`);
    expect(sourceLines(`extensions/${BY_DEFAULTS}/core/model/paths.ts`)).toContain(
      `export const userAgentsDir = (info: Pick<SessionInfo, "agentDir">) => join(info.agentDir, "${SUBAGENTS_AGENTS_DIR}");`,
    );
  });

  it(`names ${BY_TEXT}'s file and key by the source lines that define them`, async () => {
    const file = await namespaceFile(BY_TEXT);
    const lines = sourceLines(`extensions/${BY_TEXT}/core/settings.ts`);

    expect(lines).toContain(NAMESPACE_FILE);
    expect(lines).toContain('  style: { type: "choice", values: names },');
    expect(tableKeys(file)).toEqual(["style"]);
  });

  it("names update-notice's file and key as the sandbox contract does", () => {
    expect(tableKeys(CHANGELOG_SEEN.file)).toEqual([CHANGELOG_SEEN.key]);
  });

  it("caps prune's days at the session-prune intervals and off", () => {
    expect(BUILT_IN_WRITE_BACK[PRUNE_FILE]?.days).toEqual({ type: "enum", values: [0, ...INTERVALS] });
  });

  it("holds no extension file that these tests do not compare", async () => {
    const settingsFiles = await Promise.all(
      BY_SETTINGS.map(async (folder) => (await settingsOf(folder)).file),
    );
    const namedFiles = await Promise.all([BY_DEFAULTS, BY_TEXT].map(namespaceFile));

    expect([...BUILT_IN_EXTENSION_FILES].sort()).toEqual(
      [...settingsFiles, ...namedFiles, CHANGELOG_SEEN.file].sort(),
    );
  });
});
