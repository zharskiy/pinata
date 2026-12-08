import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { reportSettingsErrors } from "../../../../platform/extension-manager/index.ts";
import { createFakeAgentRuntime, createFakeHost } from "../../../../test/framework/index.ts";
import { NAMESPACE } from "../../core/model/paths.ts";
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

  it("rejects a disabled plugin list that is not a list of ids", () => {
    const { agentDir, cwd, userFile } = dirs();

    writeJson(userFile, { disabledPlugins: "agent-view" });

    expect(loadSettings({ agentDir, cwd, projectTrusted: false }).errors).toEqual([
      `${userFile}: disabledPlugins must be a list of plugin ids`,
    ]);
    expect(disabledPlugins(agentDir)).toEqual([]);
  });

  it("has a chain length of 3 by default", () => {
    expect(defaultSettings()).toMatchObject({ maxChainLength: 3 });
  });

  it("defaults the panel lingers", () => {
    expect(defaultSettings()).toMatchObject({
      doneLingerMs: 10_000,
      failedLingerMs: 30_000,
    });
  });

  it("rejects doneLingerMs outside 0–3600000", () => {
    const { agentDir, cwd, userFile } = dirs();

    writeJson(userFile, { doneLingerMs: -1 });

    const loaded = loadSettings({ agentDir, cwd, projectTrusted: false });

    expect(loaded.settings).toMatchObject({ doneLingerMs: 10_000 });
    expect(loaded.errors).toEqual([`${userFile}: doneLingerMs must be a number between 0 and 3600000`]);
  });

  it("defaults the delegation and fetch settings", () => {
    expect(defaultSettings()).toMatchObject({
      maxChildrenPerAgent: 6,
      fetchTimeoutSeconds: 20,
      fetchMaxBytes: 5_000_000,
      fetchMaxChars: 40_000,
    });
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

  it("drops out-of-range and wrong-type delegation and fetch settings with a warning", () => {
    const { agentDir, cwd, userFile } = dirs();

    writeJson(userFile, {
      maxChildrenPerAgent: 51,
      fetchTimeoutSeconds: 0,
      fetchMaxBytes: 9_999,
      fetchMaxChars: "lots",
    });

    const loaded = loadSettings({ agentDir, cwd, projectTrusted: false });

    expect(loaded.settings).toMatchObject({
      maxChildrenPerAgent: 6,
      fetchTimeoutSeconds: 20,
      fetchMaxBytes: 5_000_000,
      fetchMaxChars: 40_000,
    });
    expect(loaded.errors).toEqual([
      `${userFile}: maxChildrenPerAgent must be a number between 0 and 50`,
      `${userFile}: fetchTimeoutSeconds must be a number between 1 and 300`,
      `${userFile}: fetchMaxBytes must be a number between 10000 and 100000000`,
      `${userFile}: fetchMaxChars must be a number between 1000 and 1000000`,
    ]);
  });

  it("merges defaults, the user file and a trusted project file, project last", () => {
    const { agentDir, cwd, userFile, projectFile } = dirs();

    writeJson(userFile, { maxConcurrent: 2, maxDepth: 4 });
    writeJson(projectFile, { maxConcurrent: 6 });

    expect(loadSettings({ agentDir, cwd, projectTrusted: true }).settings).toMatchObject({
      maxConcurrent: 6,
      maxDepth: 4,
    });
    expect(loadSettings({ agentDir, cwd, projectTrusted: false }).settings).toMatchObject({
      maxConcurrent: 2,
      maxDepth: 4,
    });
  });

  it("has no agent overrides by default", () => {
    expect(defaultSettings().agents).toEqual({});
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
      `${userFile}: agents.scout.tools cannot be overridden (only model, thinking, skills); create an own agent instead`,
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

  it("takes skill names pi loads and refuses those a list cannot carry", () => {
    const { agentDir, cwd, userFile } = dirs();

    writeJson(userFile, {
      agents: {
        scout: { skills: ["foo.bar", "ns:skill", "./style", "-lint"] },
        planner: { skills: ["docs", "", "a b", "a,b", "a\u0007b"] },
      },
    });

    const loaded = loadSettings({ agentDir, cwd, projectTrusted: false });

    expect(loaded.settings.agents).toEqual({
      scout: { skills: ["foo.bar", "ns:skill", "./style", "-lint"] },
      planner: { skills: ["docs"] },
    });
    expect(loaded.errors).toEqual([
      `${userFile}: agents.planner.skills entries must be names without commas, whitespace or control characters, got: , a b, a,b, a\u0007b`,
    ]);
  });

  it("rejects agents that is not an object", () => {
    const { agentDir, cwd, userFile } = dirs();

    writeJson(userFile, { agents: ["scout"] });

    expect(loadSettings({ agentDir, cwd, projectTrusted: false }).errors).toEqual([
      `${userFile}: agents must be an object of agent overrides`,
    ]);
  });

  it("merges agent overrides per agent and field, the trusted project last", () => {
    const { agentDir, cwd, userFile, projectFile } = dirs();

    writeJson(userFile, {
      agents: { scout: { model: "acme/u", skills: ["docs"] }, planner: { thinking: "low" } },
    });
    writeJson(projectFile, { agents: { scout: { model: "acme/p:high" }, reviewer: { skills: [] } } });

    expect(loadSettings({ agentDir, cwd, projectTrusted: true }).settings.agents).toEqual({
      scout: { model: "acme/p", thinking: "high", skills: ["docs"] },
      planner: { thinking: "low" },
      reviewer: { skills: [] },
    });
    expect(loadSettings({ agentDir, cwd, projectTrusted: false }).settings.agents).toEqual({
      scout: { model: "acme/u", skills: ["docs"] },
      planner: { thinking: "low" },
    });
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
  it("is unset by default and keeps a server name from the user file", () => {
    const { agentDir, cwd, userFile } = dirs();

    expect(defaultSettings()).toHaveProperty("knowledgeTool", undefined);

    writeJson(userFile, { knowledgeTool: "company-kb" });

    expect(loadSettings({ agentDir, cwd, projectTrusted: false })).toMatchObject({
      settings: { knowledgeTool: "company-kb" },
      errors: [],
    });
  });

  it("ignores knowledgeTool in a trusted project file and reports it", () => {
    const { agentDir, cwd, userFile, projectFile } = dirs();

    writeJson(userFile, { knowledgeTool: "company-kb" });
    writeJson(projectFile, { knowledgeTool: "project-kb" });

    expect(loadSettings({ agentDir, cwd, projectTrusted: true })).toMatchObject({
      settings: { knowledgeTool: "company-kb" },
      errors: [`${projectFile}: knowledgeTool is read from the user settings file only`],
    });
  });

  it("rejects a value that is not an MCP server name", () => {
    const { agentDir, cwd, userFile } = dirs();

    writeJson(userFile, { knowledgeTool: "a b" });

    expect(loadSettings({ agentDir, cwd, projectTrusted: false })).toMatchObject({
      settings: { knowledgeTool: undefined },
      errors: [`${userFile}: knowledgeTool must be an MCP server name of up to 40 letters, digits, _ and -`],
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

  it("is unset without the file, and ignored without knowledgeTool", () => {
    const { userFile, location, file } = knowledgeDirs();

    writeJson(userFile, { knowledgeTool: "company-kb" });

    expect(loadSettings(location)).toMatchObject({ settings: { customKnowledge: undefined }, errors: [] });

    writeJson(userFile, {});
    mkdirSync(file);

    expect(loadSettings(location)).toMatchObject({ settings: { customKnowledge: undefined }, errors: [] });
  });

  it("falls back silently on an empty file and reports a directory in its place", () => {
    const empty = knowledgeDirs();
    const folder = knowledgeDirs();

    writeJson(empty.userFile, { knowledgeTool: "company-kb" });
    writeFileSync(empty.file, " \n\t\n");
    writeJson(folder.userFile, { knowledgeTool: "company-kb" });
    mkdirSync(folder.file);

    const loads = [loadSettings(empty.location), loadSettings(folder.location)];

    expect(loads.map((loaded) => loaded.settings.customKnowledge)).toEqual([undefined, undefined]);
    expect(loads[0]?.errors).toEqual([]);
    expect(loads[1]?.errors).toEqual([
      expect.stringMatching(new RegExp(`^${folder.file}: .+; the shipped knowledge text is used$`)),
    ]);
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

  it("warns about a shortfall once per host, applying the request on every reload", () => {
    const { agentDir, cwd } = dirs();
    const runtime = createFakeAgentRuntime();
    const settings = defaultSettings();
    const host = createFakeHost({ agentDir, cwd, projectTrusted: false });

    runtime.codemodeShortfall = { setting: "FAKE_WORKERS", workers: 3, wanted: 14 };
    reloadSettings(settings, host.info, runtime, reportSettingsErrors(host, NAMESPACE));
    reloadSettings(settings, host.info, runtime, reportSettingsErrors(host, NAMESPACE));

    expect(runtime.workerRequests).toEqual([12, 12]);
    expect(host.notices.map((notice) => notice.message)).toEqual([
      "pi-subagents settings: FAKE_WORKERS=3 is below the 14 codemode workers the agents may need; agents' codemode scripts may wait or fail",
    ]);
  });
});
