import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { flushMicrotasks, key, waitUntil } from "../../../../test/framework/index.ts";
import { initPiRenderTheme, openLastOverlay } from "../../../../test/framework/pi/index.ts";
import { describeLive, LIVE_TIMEOUT_MS } from "../../../../test/framework/pi/live/index.ts";
import { createLiveHarness, type LiveHarness } from "../support/live-harness.ts";

const LEADS = ["general", "implementer", "planner", "reviewer"];

const SKILLS: Record<string, string> = {
  "vitest-testing": "Use when writing or fixing vitest unit tests in a TypeScript project.",
  "typescript-api-design": "Use when designing the exported API and types of a TypeScript library.",
  "react-components": "Use when building React components and hooks for a web frontend.",
  "terraform-modules": "Use when writing Terraform modules for cloud infrastructure.",
};

const PROJECT_FILES: Record<string, string> = {
  "package.json": `${JSON.stringify(
    {
      name: "tiny-units",
      version: "1.0.0",
      type: "module",
      exports: "./src/index.ts",
      scripts: { test: "vitest run" },
      devDependencies: { typescript: "^5.0.0", vitest: "^3.0.0" },
    },
    null,
    2,
  )}\n`,
  "tsconfig.json": `${JSON.stringify({ compilerOptions: { strict: true, module: "nodenext" } }, null, 2)}\n`,
  "src/index.ts": "export const toMeters = (feet: number): number => feet * 0.3048;\n",
  "src/index.test.ts":
    'import { expect, it } from "vitest";\nimport { toMeters } from "./index.ts";\n\nit("converts feet", () => {\n  expect(toMeters(10)).toBeCloseTo(3.048);\n});\n',
  "README.md": "# tiny-units\n\nA small TypeScript library that converts units.\n",
};

const skill = (name: string, description: string) =>
  `---\nname: ${name}\ndescription: ${description}\n---\nFollow the usual practice for ${name}.\n`;

const snapshot = (root: string): Record<string, string> =>
  Object.fromEntries(
    readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const path = join(entry.parentPath, entry.name);

        return [path.slice(root.length + 1), readFileSync(path, "utf8")];
      }),
  );

const suggestedLines = (lines: string[]) =>
  lines.flatMap((line) => {
    const match = /^\s*(\S+): skills (.*?) \(suggested\)/.exec(line);

    return match ? [{ lead: match[1], skills: match[2] === "none" ? [] : match[2].split(", ") }] : [];
  });

describeLive("live /agents suggest", () => {
  let live: LiveHarness;

  beforeAll(() => {
    initPiRenderTheme();
    live = createLiveHarness("suggest", {
      agents: { general: { from: "general" } },
      skills: Object.fromEntries(Object.entries(SKILLS).map(([name, text]) => [name, skill(name, text)])),
    });

    Object.entries(PROJECT_FILES).forEach(([path, text]) => {
      mkdirSync(join(live.project, path, ".."), { recursive: true });
      writeFileSync(join(live.project, path), text);
    });

    live.host.info.mode = "tui";
  });

  afterAll(async () => {
    await live?.close();
  });

  it("has the general agent read the project and record a proposal that opens the pre-filled form, changing no file and waking nobody", async () => {
    const before = snapshot(live.project);
    const run = live.host.runCommand("agents", "suggest");

    await flushMicrotasks();
    live.host.settle();

    const view = openLastOverlay(live.host);

    await waitUntil(
      () => live.host.forms.length > 0 || view.state.closed,
      2 * LIVE_TIMEOUT_MS,
      "the suggestion to settle",
    );
    await flushMicrotasks();

    expect(live.registry.list().map((record) => [record.agent, record.state])).toEqual([["general", "done"]]);

    const form = live.host.form();

    Array.from({ length: 20 }).forEach(() => {
      if (!form.render(400).some((line) => line.includes("Save to:"))) {
        form.press(key("tab"));
      }
    });

    const suggested = suggestedLines(form.render(400));

    form.press(key("escape"));
    await run;

    expect(suggested.length).toBeGreaterThan(0);
    expect(suggested.every(({ lead }) => LEADS.includes(lead))).toBe(true);
    expect(suggested.flatMap(({ skills }) => skills).every((name) => name in SKILLS)).toBe(true);
    expect(snapshot(live.project)).toEqual(before);
    expect(live.host.hidden).toEqual([]);
  });
});
