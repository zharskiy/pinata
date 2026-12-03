import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { noticeSettings } from "../common/sandbox-contract/index.ts";
import { INTERVALS, SETTINGS_FILE as PRUNE_FILE } from "../common/session-prune/index.ts";
import { SETTINGS_FILE as STYLE_FILE, styleSchema } from "../extensions/style/index.ts";
import {
  KNOWLEDGE_FILE,
  SETTINGS_FILE as SUBAGENTS_FILE,
  userAgentsDir,
} from "../extensions/subagents/index.ts";
import updateNotice from "../extensions/update-notice/index.ts";
import {
  BUILT_IN_EXTENSION_FILES,
  BUILT_IN_WRITE_BACK,
  CHANGELOG_SEEN,
  NEVER_WRITTEN_KEYS,
  SUBAGENTS_AGENTS_DIR,
  SUBAGENTS_KNOWLEDGE_FILE,
} from "../launcher/config/index.ts";
import { createFakeAgentRuntime, createFakeHost, startExtension, useTempDirs } from "./framework/index.ts";

type Settings = {
  file?: string;
  schema?: Record<string, unknown>;
  defaults(paths: { root: string; agentDir: string }): Record<string, unknown>;
};

type Options = { namespace: string; settings?: Settings };

const ROOT = join(import.meta.dirname, "..");
const BY_SETTINGS = ["notifications", "session-limits", "prune"];
const NOT_SHARED: Readonly<Record<string, readonly string[]>> = { [SUBAGENTS_FILE]: ["customKnowledge"] };

const temp = useTempDirs();

afterEach(() => {
  vi.unstubAllEnvs();
});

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

const seenFileWritten = () => {
  const host = createFakeHost({ mode: "tui", agentDir: temp.make() });

  Object.entries(
    noticeSettings(JSON.stringify({ status: "current", changelog: { id: "seen", markdown: "-" } })),
  ).forEach(([name, value]) => {
    vi.stubEnv(name, value);
  });
  startExtension({ extension: updateNotice, runtime: createFakeAgentRuntime(), host });

  return JSON.parse(readFileSync(join(host.info.agentDir, CHANGELOG_SEEN.file), "utf8"));
};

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

  it("names subagents' settings file and every key of its exported defaults", async () => {
    expect(BUILT_IN_EXTENSION_FILES).toContain(SUBAGENTS_FILE);
    expect(tableKeys(SUBAGENTS_FILE)).toEqual(
      sharedKeys(SUBAGENTS_FILE, keysOf(await settingsOf("subagents"))),
    );
  });

  it("names subagents' knowledge file and user agents folder", () => {
    expect(SUBAGENTS_KNOWLEDGE_FILE).toBe(KNOWLEDGE_FILE);
    expect(userAgentsDir({ agentDir: "/x" })).toBe(join("/x", SUBAGENTS_AGENTS_DIR));
  });

  it("names style's settings file and every key of its settings schema", () => {
    expect(BUILT_IN_EXTENSION_FILES).toContain(STYLE_FILE);
    expect(tableKeys(STYLE_FILE)).toEqual(Object.keys(styleSchema([])).sort());
  });

  it("names exactly the keys update-notice writes to its seen-changelog file", () => {
    expect(tableKeys(CHANGELOG_SEEN.file)).toEqual(Object.keys(seenFileWritten()).sort());
  });

  it("caps prune's days at the session-prune intervals and off", () => {
    expect(BUILT_IN_WRITE_BACK[PRUNE_FILE]?.days).toEqual({ type: "enum", values: [0, ...INTERVALS] });
  });

  it("holds no extension file that these tests do not compare", async () => {
    const settingsFiles = await Promise.all(
      BY_SETTINGS.map(async (folder) => (await settingsOf(folder)).file),
    );

    expect([...BUILT_IN_EXTENSION_FILES].sort()).toEqual(
      [...settingsFiles, SUBAGENTS_FILE, STYLE_FILE, CHANGELOG_SEEN.file].sort(),
    );
  });
});
