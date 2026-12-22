import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createFakeHost, useTempDirs } from "../../../test/framework/index.ts";
import { createStyle } from "../api/plugin.ts";
import { SETTINGS_FILE } from "../core/settings.ts";
import { SECTION } from "../core/style.ts";
import { loadStyles, type Style } from "../core/styles.ts";

const TERSE = "Answer tersely.";

const STYLES: ReadonlyMap<string, Style> = new Map([
  ["concise", { prompt: TERSE, description: "short, result-first replies" }],
]);

const tempDirs = useTempDirs();

const temp = () => tempDirs.make("pi-style-");

type Files = { user?: unknown; project?: unknown; projectTrusted?: boolean };

const setup = ({ user, project, projectTrusted = true }: Files = {}) => {
  const root = temp();
  const agentDir = join(root, "agent");
  const cwd = join(root, "project");

  mkdirSync(agentDir, { recursive: true });
  mkdirSync(join(cwd, ".pi"), { recursive: true });

  if (user !== undefined) {
    writeFileSync(join(agentDir, SETTINGS_FILE), JSON.stringify(user));
  }

  if (project !== undefined) {
    writeFileSync(join(cwd, ".pi", SETTINGS_FILE), JSON.stringify(project));
  }

  const host = createFakeHost({ agentDir, cwd, projectTrusted });

  createStyle(host, STYLES);
  host.start();

  return { host, userFile: join(agentDir, SETTINGS_FILE) };
};

const readUser = (path: string) => JSON.parse(readFileSync(path, "utf8"));

describe("style files", () => {
  it("loads every markdown file of a folder as a style except normal, its description taken from the front matter", () => {
    const dir = temp();

    writeFileSync(join(dir, "terse.md"), "---\ndescription: few words\n---\n\nBe terse.\n");
    writeFileSync(join(dir, "plain.md"), "Be plain.\n");
    writeFileSync(join(dir, "normal.md"), "Ignored.\n");
    writeFileSync(join(dir, "notes.txt"), "Ignored.\n");

    expect(Array.from(loadStyles(dir))).toEqual([
      ["plain", { prompt: "Be plain.", description: undefined }],
      ["terse", { prompt: "Be terse.", description: "few words" }],
    ]);
  });

  it("loads every file of the shipped prompts folder", () => {
    const dir = join(import.meta.dirname, "..", "prompts");
    const shipped = readdirSync(dir)
      .filter((file) => file.endsWith(".md") && file !== "normal.md")
      .map((file) => file.slice(0, -".md".length));

    expect(shipped.length).toBeGreaterThan(0);
    expect(Array.from(loadStyles(dir).keys())).toEqual(shipped.sort());
  });
});

describe("style", () => {
  it("applies concise without a settings file", () => {
    const { host } = setup();

    expect(host.promptSections.get(SECTION)).toBe(TERSE);
  });

  it("lets a trusted project's normal win over the user file", () => {
    const { host } = setup({ user: { style: "concise" }, project: { style: "normal" } });

    expect(host.promptSections.size).toBe(0);
  });

  it("ignores the project file of an untrusted project", () => {
    const { host } = setup({
      user: { style: "normal" },
      project: { style: "concise" },
      projectTrusted: false,
    });

    expect(host.promptSections.size).toBe(0);
  });

  it("warns about an unknown stored style and applies the default", () => {
    const { host } = setup({ user: { style: "verbose" } });

    expect(host.promptSections.get(SECTION)).toBe(TERSE);
    expect(host.notices).toEqual([
      {
        message: expect.stringMatching(/^pi-style settings: .*style must be one of "concise", "normal"$/),
        level: "warning",
      },
    ]);
  });

  it("sets, persists and clears the style through the command", async () => {
    const { host, userFile } = setup();

    await host.runCommand("style", "concise");

    expect(host.promptSections.get(SECTION)).toBe(TERSE);
    expect(readUser(userFile)).toEqual({ style: "concise" });
    expect(host.notices.at(-1)).toEqual({ message: "Style: concise from the next run.", level: "info" });

    await host.runCommand("style", "normal");

    expect(host.promptSections.size).toBe(0);
    expect(readUser(userFile)).toEqual({ style: "normal" });
  });

  it("applies and saves the style picked in the list", async () => {
    const { host, userFile } = setup();

    const running = host.runCommand("style");
    host.form().press({ name: "down" }, { name: "enter" });
    await running;

    expect(host.promptSections.size).toBe(0);
    expect(readUser(userFile)).toEqual({ style: "normal" });
    expect(host.notices).toEqual([{ message: "Style: normal from the next run.", level: "info" }]);
  });

  it("completes the available styles plus normal", () => {
    const { host } = setup();
    const complete = host.commands.get("style")?.complete;

    expect(complete?.("")).toEqual([
      { value: "concise", label: "concise" },
      { value: "normal", label: "normal" },
    ]);
  });
});
