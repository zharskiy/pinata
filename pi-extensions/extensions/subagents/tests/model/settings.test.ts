import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { createFakeAgentRuntime } from "../../../../test/framework/index.ts";
import {
  defaultSettings,
  disabledPlugins,
  KNOWLEDGE_FILE,
  loadSettings,
  reloadSettings,
} from "../../core/model/settings.ts";
import { tempDir } from "../support/subagents-harness.ts";

const writeJson = (path: string, value: unknown) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value));
};

const dirs = () => {
  const root = tempDir();
  const agentDir = join(root, "agent");
  const cwd = join(root, "project");

  return {
    agentDir,
    cwd,
    userFile: join(agentDir, "pi-subagents.json"),
    projectFile: join(cwd, ".pi", "pi-subagents.json"),
    defaultsFile: join(agentDir, "pi-subagents-defaults.json"),
  };
};

describe("subagents settings", () => {
  it("validates ranges and types, keeps valid values and ignores unknown keys", () => {
    const { agentDir, cwd, userFile } = dirs();

    writeJson(userFile, {
      maxConcurrent: 8,
      maxDepth: 5,
      softContextRatio: "big",
      stopGraceSeconds: "soon",
      somethingElse: 50_000,
    });

    const loaded = loadSettings({ agentDir, cwd, projectTrusted: false });

    expect(loaded.settings).toMatchObject({ maxConcurrent: 8, maxDepth: 3, softContextRatio: 0.8 });
    expect(loaded.errors).toEqual([
      `${userFile}: maxDepth must be a number between 2 and 4`,
      `${userFile}: softContextRatio must be a number between 0.1 and 1`,
      `${userFile}: stopGraceSeconds must be a number between 0 and 3600`,
    ]);
  });

  it("accepts valid delegation and fetch settings", () => {
    const { agentDir, cwd, userFile } = dirs();
    const values = {
      maxChildrenPerAgent: 0,
      fetchTimeoutSeconds: 300,
      fetchMaxBytes: 10_000,
      fetchMaxChars: 1_000_000,
    };

    writeJson(userFile, values);

    const loaded = loadSettings({ agentDir, cwd, projectTrusted: false });

    expect(loaded.settings).toMatchObject(values);
    expect(loaded.errors).toEqual([]);
  });

  it("merges defaults, the user file and a trusted project file, project last", () => {
    const { agentDir, cwd, userFile, projectFile } = dirs();

    writeJson(userFile, { maxConcurrent: 2, maxDepth: 4 });
    writeJson(projectFile, { maxConcurrent: 6 });

    expect(loadSettings({ agentDir, cwd, projectTrusted: true }).settings).toMatchObject({
      maxConcurrent: 6,
      maxDepth: 4,
    });
  });

  it("parses agent overrides, splitting a model's thinking suffix, an explicit thinking winning", () => {
    const { agentDir, cwd, userFile } = dirs();

    writeJson(userFile, {
      agents: {
        scout: { model: "acme/x:high" },
        planner: { model: "acme/y:high", thinking: "low", skills: ["docs", "docs"] },
        general: { model: "inherit", skills: "all" },
      },
    });

    const loaded = loadSettings({ agentDir, cwd, projectTrusted: false });

    expect(loaded.errors).toEqual([`${userFile}: agents.planner.skills lists entries more than once: docs`]);
    expect(loaded.settings.agents).toEqual({
      scout: { model: "acme/x", thinking: "high" },
      planner: { model: "acme/y", thinking: "low", skills: ["docs"] },
      general: { model: "inherit", skills: "all" },
    });
  });

  it("reports invalid override fields and keeps the valid ones", () => {
    const { agentDir, cwd, userFile } = dirs();

    writeJson(userFile, {
      agents: {
        scout: { model: "a b", thinking: "loud", skills: ["bad name!"], tools: ["read"] },
        planner: "fast",
        reviewer: { model: "acme/x:extreme", thinking: "max" },
      },
    });

    const loaded = loadSettings({ agentDir, cwd, projectTrusted: false });

    expect(loaded.settings.agents).toEqual({ scout: { skills: [] }, reviewer: { thinking: "max" } });
    expect(loaded.errors).toEqual([
      `${userFile}: agents.scout.tools cannot be overridden (only model, thinking, skills)`,
      `${userFile}: agents.scout.model must be [provider/]id[:thinking] or inherit[:thinking], without spaces`,
      `${userFile}: agents.scout.thinking must be one of off, minimal, low, medium, high, xhigh, max`,
      `${userFile}: agents.scout.skills entries must be names without commas, whitespace or control characters, got: bad name!`,
      `${userFile}: agents.planner must be an object with model, thinking, skills`,
      `${userFile}: agents.reviewer.model: invalid thinking level "extreme" in "acme/x:extreme"; use one of off, minimal, low, medium, high, xhigh, max`,
    ]);
  });

  it("keeps only the valid part of a skills grant it reports, never falling back to the agent file's", () => {
    const { agentDir, cwd, userFile } = dirs();

    writeJson(userFile, {
      agents: {
        scout: { skills: ["docs", "bad name!", "lint"] },
        planner: { skills: ["bad name!"] },
        reviewer: { skills: 5 },
        general: { skills: ["all", "docs"] },
        worker: { skills: ["ALL"] },
      },
    });

    const loaded = loadSettings({ agentDir, cwd, projectTrusted: false });

    expect(loaded.settings.agents).toEqual({
      scout: { skills: ["docs", "lint"] },
      planner: { skills: [] },
      reviewer: { skills: [] },
      general: { skills: ["docs"] },
      worker: { skills: [] },
    });
    expect(loaded.errors).toEqual([
      `${userFile}: agents.scout.skills entries must be names without commas, whitespace or control characters, got: bad name!`,
      `${userFile}: agents.planner.skills entries must be names without commas, whitespace or control characters, got: bad name!`,
      `${userFile}: agents.reviewer.skills must be all or a list of names, as a list or a comma-separated string`,
      `${userFile}: agents.general.skills must be all on its own or a list of names, got: all, docs`,
      `${userFile}: agents.worker.skills takes all in lowercase, got: ALL`,
    ]);
  });

  it("merges agent defaults and overrides per agent and field, the trusted project last and an untrusted one never", () => {
    const { agentDir, cwd, userFile, projectFile, defaultsFile } = dirs();

    writeJson(defaultsFile, {
      agents: { scout: { model: "acme/d", thinking: "minimal" }, planner: { model: "acme/d" } },
    });
    writeJson(userFile, {
      agents: { scout: { model: "acme/u", skills: ["docs"] }, planner: { thinking: "low" } },
    });
    writeJson(projectFile, { agents: { scout: { model: "acme/p:high" }, reviewer: { skills: [] } } });

    expect(loadSettings({ agentDir, cwd, projectTrusted: true }).settings.agents).toEqual({
      scout: { model: "acme/p", thinking: "high", skills: ["docs"] },
      planner: { model: "acme/d", thinking: "low" },
      reviewer: { skills: [] },
    });
    expect(loadSettings({ agentDir, cwd, projectTrusted: false }).settings.agents).toEqual({
      scout: { model: "acme/u", thinking: "minimal", skills: ["docs"] },
      planner: { model: "acme/d", thinking: "low" },
    });
  });

  it("reads agent defaults from the user dir only and refuses skills", () => {
    const { agentDir, cwd, defaultsFile } = dirs();
    const projectDefaults = join(cwd, ".pi", "pi-subagents-defaults.json");

    writeJson(defaultsFile, { agents: { scout: { model: "acme/d", skills: ["docs"] } } });
    writeJson(projectDefaults, { agents: { planner: { model: "acme/p" } } });

    const loaded = loadSettings({ agentDir, cwd, projectTrusted: true });

    expect(loaded.settings.agents).toEqual({ scout: { model: "acme/d" } });
    expect(loaded.errors).toEqual([
      `${defaultsFile}: agents.scout.skills cannot be overridden (only model, thinking)`,
      `${projectDefaults}: ignored, pi-subagents-defaults.json is read only from ${defaultsFile}`,
    ]);
  });

  it("reads disabledPlugins from the user file only and warns when the project file sets it", () => {
    const { agentDir, cwd, userFile, projectFile } = dirs();

    writeJson(userFile, { disabledPlugins: ["agent-view"] });
    writeJson(projectFile, { disabledPlugins: ["run-agent"] });

    const loaded = loadSettings({ agentDir, cwd, projectTrusted: true });

    expect(disabledPlugins(agentDir)).toEqual(["agent-view"]);
    expect(loaded.settings.disabledPlugins).toEqual(["agent-view"]);
    expect(loaded.errors).toEqual([
      `${projectFile}: disabledPlugins is read from the user settings file only`,
    ]);
  });
});

describe("knowledgeTool setting", () => {
  it("ignores knowledgeTool in a trusted project file and reports it", () => {
    const { agentDir, cwd, userFile, projectFile } = dirs();

    writeJson(userFile, { knowledgeTool: "company-kb" });
    writeJson(projectFile, { knowledgeTool: "project-kb" });

    expect(loadSettings({ agentDir, cwd, projectTrusted: true })).toMatchObject({
      settings: { knowledgeTool: "company-kb" },
      errors: [`${projectFile}: knowledgeTool is read from the user settings file only`],
    });
  });

  it("clears knowledgeTool on reload once the file drops it", () => {
    const { agentDir, cwd, userFile } = dirs();
    const settings = defaultSettings();
    const location = { agentDir, cwd, projectTrusted: false };

    writeJson(userFile, { knowledgeTool: "company-kb" });
    reloadSettings(settings, location, createFakeAgentRuntime(), () => undefined);

    expect(settings.knowledgeTool).toBe("company-kb");

    writeJson(userFile, {});
    reloadSettings(settings, location, createFakeAgentRuntime(), () => undefined);

    expect(settings.knowledgeTool).toBeUndefined();
  });
});

describe("custom knowledge text", () => {
  const knowledgeDirs = () => {
    const paths = dirs();

    return {
      ...paths,
      location: { ...paths, projectTrusted: true },
      file: join(paths.agentDir, KNOWLEDGE_FILE),
    };
  };

  it("reads pi-subagents-knowledge.md from the agent dir, trimmed, while knowledgeTool is set", () => {
    const { userFile, location, file } = knowledgeDirs();

    writeJson(userFile, { knowledgeTool: "company-kb" });
    writeFileSync(file, "\n## Ours\n\nAsk {{server}}.\n\n");

    expect(loadSettings(location)).toMatchObject({
      settings: { customKnowledge: "## Ours\n\nAsk {{server}}." },
      errors: [],
    });
  });
});

describe("codemode workers on settings reload", () => {
  it("asks for maxConcurrent agent sessions, whatever maxDepth, and stays quiet without a shortfall", () => {
    const { agentDir, cwd, userFile } = dirs();
    const runtime = createFakeAgentRuntime();
    const warnings: string[] = [];

    writeJson(userFile, { maxConcurrent: 5, maxDepth: 4 });
    reloadSettings(defaultSettings(), { agentDir, cwd, projectTrusted: false }, runtime, (errors) =>
      warnings.push(...errors),
    );

    expect(runtime.workerRequests).toEqual([5]);
    expect(warnings).toEqual([]);
  });

  it("reports a shortfall, applying the request on every reload", () => {
    const { agentDir, cwd } = dirs();
    const runtime = createFakeAgentRuntime();
    const settings = defaultSettings();
    const location = { agentDir, cwd, projectTrusted: false };
    const warnings: string[] = [];

    runtime.codemodeShortfall = { setting: "FAKE_WORKERS", workers: 3, wanted: 14 };
    reloadSettings(settings, location, runtime, (errors) => warnings.push(...errors));
    reloadSettings(settings, location, runtime, () => undefined);

    expect(runtime.workerRequests).toEqual([12, 12]);
    expect(warnings).toEqual([
      "FAKE_WORKERS=3 is below the 14 codemode workers the agents may need; agents' codemode scripts may wait or fail",
    ]);
  });
});
