import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { copiedFilesOf, validateConfig, writeBackTableOf } from "../launcher/config/index.ts";
import { INTERVALS, SETTINGS_FILE as PRUNE_FILE } from "../pi-extensions/extensions/prune/index.ts";
import { SETTINGS_FILE as STYLE_FILE, styleSchema } from "../pi-extensions/extensions/style/index.ts";
import {
  DEFAULTS_FILE,
  KNOWLEDGE_FILE,
  SETTINGS_FILE as SUBAGENTS_FILE,
  userAgentsDir,
} from "../pi-extensions/extensions/subagents/index.ts";
import updateNotice from "../pi-extensions/extensions/update-notice/index.ts";
import {
  createFakeAgentRuntime,
  createFakeHost,
  startExtension,
  useTempDirs,
} from "../pi-extensions/test/framework/index.ts";

type Settings = {
  file?: string;
  schema?: Record<string, unknown>;
  defaults(paths: { root: string; agentDir: string }): Record<string, unknown>;
};

type Options = { namespace: string; settings?: Settings };

const ROOT = join(import.meta.dirname, "..");
const BY_SETTINGS = ["notifications", "session-limits", "prune"];
const NOT_SHARED: Readonly<Record<string, readonly string[]>> = {
  [SUBAGENTS_FILE]: ["customKnowledge", "disabledPlugins", "knowledgeTool"],
};

const fragment = validateConfig(
  JSON.parse(readFileSync(join(ROOT, "examples", "company", "config.fragment.json"), "utf8")),
);
const writeBack = { enabled: true, add: fragment.writeBack?.add ?? {}, exclude: {} };
const table = writeBackTableOf(writeBack);
const copied = copiedFilesOf(writeBack);

const temp = useTempDirs();

afterEach(() => {
  vi.unstubAllEnvs();
});

const optionsOf = async (folder: string): Promise<Options> =>
  (await import(join(ROOT, "pi-extensions", "extensions", folder, "index.ts"))).default.options;

const settingsOf = async (folder: string) => {
  const { settings } = await optionsOf(folder);

  if (settings === undefined) {
    throw new Error(`pi-extensions/extensions/${folder} exposes no settings`);
  }

  return settings;
};

const keysOf = (settings: Settings) =>
  Object.keys(settings.schema ?? settings.defaults({ root: "", agentDir: temp.make() }));

const sharedKeys = (file: string, keys: string[]) =>
  keys.filter((key) => !NOT_SHARED[file]?.includes(key)).sort();

const tableKeys = (file: string) => Object.keys(table[file] ?? {}).sort();

const seenFileWritten = () => {
  const host = createFakeHost({ mode: "tui", agentDir: temp.make() });

  vi.stubEnv(
    "PI_UPDATE_NOTICE_JSON",
    JSON.stringify({ status: "current", changelog: { id: "seen", markdown: "-" } }),
  );
  startExtension({ extension: updateNotice, runtime: createFakeAgentRuntime(), host });

  const [file = ""] = readdirSync(host.info.agentDir);

  return { file, keys: Object.keys(JSON.parse(readFileSync(join(host.info.agentDir, file), "utf8"))).sort() };
};

describe("the rollout example's write-back rows against the extensions", () => {
  it.each(BY_SETTINGS)(
    "names the settings file and every key that %s exports in its settings",
    async (folder) => {
      const settings = await settingsOf(folder);
      const file = settings.file ?? "";

      expect(copied).toContain(file);
      expect(tableKeys(file)).toEqual(sharedKeys(file, keysOf(settings)));
    },
  );

  it("names subagents' settings file and every key of its exported defaults but those kept per machine", async () => {
    expect(copied).toContain(SUBAGENTS_FILE);
    expect(tableKeys(SUBAGENTS_FILE)).toEqual(
      sharedKeys(SUBAGENTS_FILE, keysOf(await settingsOf("subagents"))),
    );
  });

  it("carries in subagents' knowledge file and user agents folder, writing no defaults back", () => {
    expect(tableKeys(DEFAULTS_FILE)).toEqual([]);
    expect(fragment.agentFiles).toEqual(expect.arrayContaining([KNOWLEDGE_FILE]));
    expect(fragment.agentFiles?.map((name) => join("/x", name))).toContain(userAgentsDir({ agentDir: "/x" }));
  });

  it("runs prune's sweep on the host once a day through pinata's host pi, without a session", () => {
    const source = readFileSync(
      join(ROOT, "pi-extensions", "extensions", "prune", "api", "prune-command.ts"),
      "utf8",
    );
    const command = source.match(/registerCommand\("([a-z-]+)"/)?.[1];
    const sweepArg = source.match(/const SWEEP_ARG = "([a-z]+)";/)?.[1];

    expect([command, sweepArg]).toEqual([expect.any(String), expect.any(String)]);
    expect(fragment.daily).toContainEqual(["$PINATA_PI", "--no-session", "-p", `/${command} ${sweepArg}`]);
  });

  it("names style's settings file and every key of its settings schema", () => {
    expect(copied).toContain(STYLE_FILE);
    expect(tableKeys(STYLE_FILE)).toEqual(Object.keys(styleSchema([])).sort());
  });

  it("names exactly the keys update-notice writes to its seen-changelog file", () => {
    const { file, keys } = seenFileWritten();

    expect(tableKeys(file)).toEqual(keys);
  });

  it("caps prune's days at prune's intervals and off", () => {
    expect(table[PRUNE_FILE]?.days).toEqual({ type: "enum", values: [0, ...INTERVALS] });
  });

  it("holds no extension file that these tests do not compare", async () => {
    const settingsFiles = await Promise.all(
      BY_SETTINGS.map(async (folder) => (await settingsOf(folder)).file),
    );

    expect([...copied].sort()).toEqual(
      [...settingsFiles, SUBAGENTS_FILE, DEFAULTS_FILE, STYLE_FILE, seenFileWritten().file].sort(),
    );
  });
});
