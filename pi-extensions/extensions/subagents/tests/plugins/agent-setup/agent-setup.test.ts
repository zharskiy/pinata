import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ToolSpec } from "../../../../../platform/pi-adapter/index.ts";
import { AWAITING_INPUT_CHANNEL, USAGE_CHANNEL } from "../../../../../platform/shared/index.ts";
import { type FakeForm, flushMicrotasks, key, usageTotals } from "../../../../../test/framework/index.ts";
import { agentDefinitionsPlugin } from "../../../api/plugins/agent-definitions.ts";
import { agentRegistryPlugin } from "../../../api/plugins/agent-registry.ts";
import { agentSetupPlugin } from "../../../api/plugins/agent-setup.ts";
import { agentViewPlugin } from "../../../api/plugins/agent-view.ts";
import { runAgentPlugin } from "../../../api/plugins/run-agent.ts";
import { usageReportPlugin } from "../../../api/plugins/usage-report.ts";
import type { ProposalParams } from "../../../core/agent-setup/proposal.ts";
import { createHarness, tempDir } from "../../support/subagents-harness.ts";

const APPLIES = "agents started from now on use it";

const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8"));

const writeJson = (path: string, value: unknown) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof value === "string" ? value : JSON.stringify(value));
};

const setup = ({ trusted = false } = {}) => {
  const harness = createHarness([
    agentRegistryPlugin,
    agentDefinitionsPlugin,
    runAgentPlugin,
    usageReportPlugin,
    agentSetupPlugin(false),
    agentViewPlugin,
  ]);
  const { host, runtime, services } = harness;

  host.info.projectTrusted = trusted;
  runtime.skills = ["docs", "search", "pinata-code-style"];

  const projectFile = join(host.info.cwd, ".pi", "pi-subagents.json");
  const userFile = join(host.info.agentDir, "pi-subagents.json");
  const noticesOf = (level: string) =>
    host.notices.filter((notice) => notice.level === level).map((notice) => notice.message);
  const definition = (name: string) => services.require("definitions").get(name);

  const openForm = async () => {
    const run = host.runCommand("agents", "setup");

    await flushMicrotasks();

    return { run, form: host.form() };
  };

  return { ...harness, projectFile, userFile, noticesOf, definition, openForm };
};

const showsAgent = (form: FakeForm, name: string) => form.render(400).includes(` ${name}`);

const goToAgent = (form: FakeForm, name: string) => {
  Array.from({ length: 20 }).forEach(() => {
    if (!showsAgent(form, name)) {
      form.press(key("tab"));
    }
  });

  expect(showsAgent(form, name)).toBe(true);
};

const goToSubmit = (form: FakeForm) => {
  Array.from({ length: 20 }).forEach(() => {
    if (!form.render(400).some((line) => line.includes("Save to:"))) {
      form.press(key("tab"));
    }
  });

  expect(form.render(400).some((line) => line.includes("Save to:"))).toBe(true);
};

describe("/agents setup form", () => {
  it("writes changed fields into the trusted project's file, keeps other keys and applies them", async () => {
    const { projectFile, openForm, definition, noticesOf } = setup({ trusted: true });

    writeJson(projectFile, { maxConcurrent: 2, agents: { scout: { thinking: "low" } } });

    const { run, form } = await openForm();

    goToAgent(form, "general");
    form.press(key("enter"), key("home"), key("enter"));
    form.press(key("down"), key("enter"), key("home"), key("enter"));
    form.press(key("down"), key("enter"), key("down"), key("space"), key("enter"));
    goToSubmit(form);
    form.press(key("enter"));
    await run;

    expect(form.closed).toBe(true);
    expect(readJson(projectFile)).toEqual({
      maxConcurrent: 2,
      agents: {
        scout: { thinking: "low" },
        general: { model: "inherit", thinking: "off", skills: ["docs"] },
      },
    });
    expect(definition("general")).toMatchObject({ model: undefined, thinking: "off", skills: ["docs"] });
    expect(definition("scout")?.thinking).toBe("low");
    expect(noticesOf("info")).toEqual([
      `pi-subagents: saved general (model, thinking, skills) to ${projectFile}; ${APPLIES}`,
    ]);
  });

  it("offers only the user file in an untrusted project and writes it", async () => {
    const { projectFile, userFile, openForm, definition } = setup();
    const { run, form } = await openForm();

    goToAgent(form, "scout");
    form.press(key("down"), key("enter"), key("end"), key("enter"));
    goToSubmit(form);
    form.press(key("up"));

    expect(form.render(400).some((line) => line.includes("This project  "))).toBe(false);

    form.press(key("enter"));
    await run;

    expect(existsSync(projectFile)).toBe(false);
    expect(readJson(userFile)).toEqual({ agents: { scout: { thinking: "max" } } });
    expect(definition("scout")?.thinking).toBe("max");
  });

  it("warns when the trusted project's file sets a field written to the user file", async () => {
    const { projectFile, userFile, openForm, noticesOf } = setup({ trusted: true });

    writeJson(projectFile, { agents: { scout: { thinking: "low" } } });

    const { run, form } = await openForm();

    goToAgent(form, "scout");
    form.press(key("down"), key("enter"), key("end"), key("enter"));
    goToSubmit(form);
    form.press(key("down"), key("enter"));
    await run;

    expect(readJson(userFile)).toEqual({ agents: { scout: { thinking: "max" } } });
    expect(noticesOf("warning")).toContain(
      `pi-subagents: ${projectFile} also sets agents.scout.thinking and wins`,
    );
  });

  it("closes without writing when nothing changed or on Escape", async () => {
    const { projectFile, userFile, openForm, noticesOf } = setup({ trusted: true });
    const first = await openForm();

    first.form.press(key("backTab"), key("enter"));
    await first.run;

    const second = await openForm();

    second.form.press(key("escape"));
    await second.run;

    expect(noticesOf("info")).toEqual(["pi-subagents: nothing changed"]);
    expect(existsSync(projectFile) || existsSync(userFile)).toBe(false);
  });

  it("does not overwrite a settings file that is not valid JSON", async () => {
    const { projectFile, openForm, noticesOf } = setup({ trusted: true });

    writeJson(projectFile, "{ not json");

    const { run, form } = await openForm();

    form.press(key("down"), key("enter"), key("home"), key("enter"), key("backTab"), key("enter"));
    await run;

    expect(readFileSync(projectFile, "utf8")).toBe("{ not json");
    expect(noticesOf("error")).toHaveLength(1);
    expect(noticesOf("error")[0]).toContain(`cannot save ${projectFile}`);
  });
});

const suggesting = (options: { trusted?: boolean } = {}) => {
  const harness = setup(options);
  const { host, runtime } = harness;
  const skillsDir = tempDir();
  const asker = join(skillsDir, "asker", "SKILL.md");

  writeJson(asker, "---\nname: asker\ndescription: Plans\n---\nUse AskUserQuestion before planning.\n");
  runtime.skills = ["docs", "search", "asker"];
  runtime.skillPaths = { asker };

  const start = async () => {
    await host.runCommand("agents", "suggest");

    const child = runtime.children[0];

    if (!child) {
      throw new Error("no suggestion agent started");
    }

    const propose = (params: ProposalParams) =>
      (child.spec.customTools[0] as unknown as ToolSpec<ProposalParams>).execute(params, {});

    return { child, propose };
  };

  const awaiting = () =>
    host.published
      .filter((entry) => entry.channel === AWAITING_INPUT_CHANNEL)
      .map((entry) => (entry.data as { waiting: boolean }).waiting);

  const spent = () =>
    host.published
      .filter((entry) => entry.channel === USAGE_CHANNEL)
      .map((entry) => {
        const { source, usage, model } = entry.data as {
          source: string;
          usage: { cost: { total: number } };
          model: string;
        };

        return [source, usage.cost.total, model];
      });

  return { ...harness, start, awaiting, spent };
};

const STARTED =
  "pi-subagents: suggesting skills for the lead agents in the background; the setup form opens when the proposal is ready";

const REVIEWER_PROPOSAL: ProposalParams = {
  project: "A TypeScript library",
  assignments: [{ lead: "reviewer", skills: ["search", "docs", "search"] }],
  reasons: [{ skill: "search", why: "finds prior art" }],
};

describe("/agents suggest", () => {
  it("starts an agent with the leads and skills brief on the main session's model and sends nothing to the main session", async () => {
    const { host, start } = suggesting();
    const { child } = await start();

    expect(child.spec).toMatchObject({
      model: "fake/model",
      thinking: "medium",
      tools: [],
      mcp: false,
      skills: [],
    });
    expect(child.spec.sessionDir).toBeUndefined();
    expect(child.spec.customTools.map((tool) => tool.name)).toEqual(["agent_skills_proposal"]);

    const brief = child.task ?? "";

    expect(brief).toContain("- reviewer: ");
    expect(brief).toContain("- general: ");
    expect(brief).not.toContain("- scout: ");
    expect(brief).not.toContain("asker");
    expect(brief).not.toContain("{{");
    expect(host.hidden).toEqual([]);
    expect(host.forms).toEqual([]);
    expect(host.notices.map((notice) => notice.message)).toEqual([STARTED]);
  });

  it("returns a bad proposal to the agent to fix and ends its turn on a valid one", async () => {
    const { host, start } = suggesting({ trusted: true });
    const { propose } = await start();

    const refused = await propose({
      project: "x",
      assignments: [
        { lead: "general", skills: ["docs"] },
        { lead: "scout", skills: ["docs"] },
        { lead: "planner", skills: ["asker", "ghost"] },
      ],
      reasons: [],
    });

    expect(refused.isError).toBe(true);
    expect(refused.text).not.toContain("general is not set up here");
    expect(refused.text).toContain("scout is not set up here");
    expect(refused.text).toContain('"asker" asks the user; agents cannot use it');
    expect(refused.text).toContain('no skill named "ghost" here');
    expect(await propose(REVIEWER_PROPOSAL)).toMatchObject({ terminate: true });
    expect(host.forms).toEqual([]);
  });

  it("ends the agent's turn on its third bad proposal", async () => {
    const { start } = suggesting();
    const { propose } = await start();
    const bad: ProposalParams = {
      project: "x",
      assignments: [{ lead: "scout", skills: ["docs"] }],
      reasons: [],
    };

    expect((await propose(bad)).terminate).toBeFalsy();
    expect((await propose(bad)).terminate).toBeFalsy();
    expect(await propose(bad)).toMatchObject({ isError: true, terminate: true });
  });

  it("opens the form with the proposal and saves the leads' lists in the proposed order", async () => {
    const { host, start, projectFile, definition, awaiting, noticesOf, spent } = suggesting({
      trusted: true,
    });
    const { child, propose } = await start();

    await propose(REVIEWER_PROPOSAL);
    child.usage = usageTotals(0.25);
    child.finish("");
    await flushMicrotasks();

    const form = host.form();

    expect(awaiting()).toEqual([true]);
    expect(spent()).toEqual([["agents", 0.25, "fake/model"]]);

    goToSubmit(form);
    expect(form.render(400)).toContain(" reviewer: skills search, docs (suggested) (was none)");
    form.press(key("enter"));
    await flushMicrotasks();

    expect(readJson(projectFile)).toEqual({ agents: { reviewer: { skills: ["search", "docs"] } } });
    expect(definition("reviewer")?.skills).toEqual(["search", "docs"]);
    expect(awaiting()).toEqual([true, false]);
    expect(noticesOf("info")).toEqual([
      STARTED,
      `pi-subagents: saved reviewer (skills) to ${projectFile}; ${APPLIES}`,
    ]);
  });

  it("reports an agent that ends without a proposal, with pi's error", async () => {
    const { host, start, noticesOf, spent } = suggesting();
    const { child } = await start();

    child.usage = usageTotals(0.1);
    child.finish("", { stopReason: "error", error: "rate limited" });
    await flushMicrotasks();

    expect(host.forms).toEqual([]);
    expect(noticesOf("error")).toEqual(["pi-subagents: the suggestion agent gave no proposal: rate limited"]);
    expect(spent()).toEqual([["agents", 0.1, "fake/model"]]);
  });

  it("stops the running suggestion when the plugin is disabled at session shutdown", async () => {
    const { host, manager, start, spent } = suggesting();
    const { child } = await start();

    child.usage = usageTotals(0.3);
    await manager.disableAll();

    expect(child).toMatchObject({ aborted: true, disposed: true });
    expect(spent()).toEqual([["agents", 0.3, "fake/model"]]);
    expect(host.forms).toEqual([]);
    expect(host.notices.map((notice) => notice.message)).toEqual([STARTED]);
  });

  it("starts no agent outside the terminal", async () => {
    const { host, runtime, noticesOf } = suggesting();

    host.info.mode = "rpc";
    await host.runCommand("agents", "suggest");

    expect(runtime.children).toEqual([]);
    expect(noticesOf("error")).toHaveLength(1);
    expect(noticesOf("error")[0]).toContain("/agents suggest needs the interactive terminal");
  });
});

const resetting = ({ trusted = true } = {}) => {
  const harness = setup({ trusted });
  const defaultsFile = join(harness.host.info.agentDir, "pi-subagents-defaults.json");

  return { ...harness, defaultsFile };
};

describe("/agents reset", () => {
  it("reset-models removes model and thinking from the user and trusted project files after confirming, keeping skills, other settings and the defaults file", async () => {
    const { host, userFile, projectFile, defaultsFile, definition, noticesOf } = resetting();

    writeJson(userFile, {
      maxConcurrent: 3,
      agents: {
        scout: { model: "acme/lyra-5-5", thinking: "max" },
        planner: { thinking: "low", skills: ["docs"] },
      },
    });
    writeJson(projectFile, { agents: { general: { model: "inherit" } } });
    writeJson(defaultsFile, { agents: { scout: { thinking: "high" } } });

    const defaults = readFileSync(defaultsFile, "utf8");

    await host.runCommand("agents", "reset-models");

    expect(host.confirmations).toEqual([
      {
        title: "Reset agent models?",
        message:
          `Removes model and thinking from every agent in:\n${userFile}\n${projectFile}\n` +
          "Other settings and the agent files (agents/*.md) are not changed; agents started from now on use the models and thinking of their agent files and of pi-subagents-defaults.json.",
      },
    ]);
    expect(readJson(userFile)).toEqual({ maxConcurrent: 3, agents: { planner: { skills: ["docs"] } } });
    expect(readJson(projectFile)).toEqual({ agents: {} });
    expect(readFileSync(defaultsFile, "utf8")).toBe(defaults);
    expect(definition("scout")?.thinking).toBe("high");
    expect(noticesOf("info")).toEqual([
      `pi-subagents: reset model and thinking in ${userFile} and ${projectFile}; agents started from now on use the defaults`,
    ]);
  });

  it("reset-skills removes only skills", async () => {
    const { host, userFile } = resetting();

    writeJson(userFile, { agents: { planner: { model: "acme/lyra-5-5", skills: ["docs"] } } });
    await host.runCommand("agents", "reset-skills");

    expect(host.confirmations[0]?.title).toBe("Reset agent skills?");
    expect(readJson(userFile)).toEqual({ agents: { planner: { model: "acme/lyra-5-5" } } });
  });

  it("writes nothing when the user declines", async () => {
    const { host, userFile, projectFile, noticesOf } = resetting();
    const user = JSON.stringify({ agents: { scout: { thinking: "max" } } });
    const project = JSON.stringify({ agents: { general: { model: "inherit" } } });

    writeJson(userFile, user);
    writeJson(projectFile, project);
    host.confirmAnswer = false;
    await host.runCommand("agents", "reset-models");

    expect(readFileSync(userFile, "utf8")).toBe(user);
    expect(readFileSync(projectFile, "utf8")).toBe(project);
    expect(noticesOf("info")).toEqual(["pi-subagents: nothing reset"]);
  });

  it("leaves an untrusted project's file alone and says so", async () => {
    const { host, userFile, projectFile } = resetting({ trusted: false });
    const project = JSON.stringify({ agents: { general: { model: "inherit" } } });

    writeJson(userFile, { agents: { scout: { thinking: "max" } } });
    writeJson(projectFile, project);
    await host.runCommand("agents", "reset-models");

    expect(host.confirmations[0]?.message).toContain(`in:\n${userFile}\nOther settings`);
    expect(host.confirmations[0]?.message).toContain(
      `\n${projectFile} also sets them and stays as it is: this project is not trusted.`,
    );
    expect(readJson(userFile)).toEqual({ agents: {} });
    expect(readFileSync(projectFile, "utf8")).toBe(project);
  });

  it("names the user file already reset and applies it when writing the project file fails", async () => {
    const { host, services, userFile, projectFile, definition, noticesOf } = resetting();
    const project = JSON.stringify({ agents: { general: { model: "inherit" } } });

    writeJson(userFile, { agents: { scout: { thinking: "max" } } });
    writeJson(projectFile, project);
    services.require("definitions").reload();
    expect(definition("scout")?.thinking).toBe("max");
    chmodSync(projectFile, 0o444);

    try {
      await host.runCommand("agents", "reset-models");
    } finally {
      chmodSync(projectFile, 0o644);
    }

    const [notice = ""] = noticesOf("error");

    expect(readJson(userFile)).toEqual({ agents: {} });
    expect(readFileSync(projectFile, "utf8")).toBe(project);
    expect(definition("scout")?.thinking).not.toBe("max");
    expect(noticesOf("error")).toHaveLength(1);
    expect(notice.startsWith(`pi-subagents: cannot reset ${projectFile}: `)).toBe(true);
    expect(notice.endsWith(`; already reset in ${userFile}`)).toBe(true);
  });

  it("does not write either file when one is not valid JSON", async () => {
    const { host, userFile, projectFile, noticesOf } = resetting();
    const user = JSON.stringify({ agents: { scout: { thinking: "max" } } });

    writeJson(userFile, user);
    writeJson(projectFile, "{ not json");
    await host.runCommand("agents", "reset-models");

    expect(host.confirmations).toEqual([]);
    expect(readFileSync(userFile, "utf8")).toBe(user);
    expect(readFileSync(projectFile, "utf8")).toBe("{ not json");
    expect(noticesOf("error")).toHaveLength(1);
    expect(noticesOf("error")[0]).toContain(`cannot reset ${projectFile}`);
  });
});
