import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { flushMicrotasks, hiddenMessageTexts } from "../../../../../test/framework/index.ts";
import { agentDefinitionsPlugin } from "../../../api/plugins/agent-definitions.ts";
import { agentRegistryPlugin } from "../../../api/plugins/agent-registry.ts";
import { agentStatusPlugin } from "../../../api/plugins/agent-status.ts";
import { runAgentPlugin } from "../../../api/plugins/run-agent.ts";
import { SETUP_CALLER } from "../../../core/model/agent-record.ts";
import type { Runner } from "../../../core/run-agent/runner.ts";
import type { RunAgentDetails, RunAgentParams } from "../../../core/run-agent/tools.ts";
import { agentFile, createHarness, PACKAGE_ROOT, writeAgent } from "../../support/subagents-harness.ts";

const setup = (overrides = {}) => {
  const harness = createHarness([agentRegistryPlugin, agentDefinitionsPlugin, runAgentPlugin], { overrides });
  const runAgent = harness.host.tool<RunAgentParams, RunAgentDetails>("run_agent");
  const registry = harness.services.require("registry");

  const run = async (agents: RunAgentParams["agents"]) => {
    harness.host.idle = false;

    const result = await runAgent.execute({ agents }, {});

    await flushMicrotasks();

    return result;
  };

  return { ...harness, run, registry };
};

const tasks = (count: number) =>
  Array.from({ length: count }, (_, index) => ({ agent: "scout", task: `task ${index}` }));

describe("run_agent batches", () => {
  it("starts agents in the background and wakes the caller once when all three are done", async () => {
    const { run, runtime, host, registry } = setup();
    const result = await run(tasks(3));

    expect(result.text).toContain("Started batch");
    expect(result.details?.agents).toHaveLength(3);
    expect(runtime.children).toHaveLength(3);

    host.settle();

    runtime.children[0].finish("first result");
    runtime.children[1].finish("second result");

    expect(hiddenMessageTexts(host)).toEqual([]);

    runtime.children[2].finish("third result");
    await flushMicrotasks();

    expect(hiddenMessageTexts(host)).toHaveLength(1);
    expect(hiddenMessageTexts(host)[0]).toContain("finished: 3 done");
    expect(hiddenMessageTexts(host)[0]).toContain("first result");
    expect(hiddenMessageTexts(host)[0]).toContain("third result");
    expect(host.hidden[0].message.customType).toBe("pi-subagents:wake");
    expect(registry.list().every((record) => record.state === "done")).toBe(true);

    await flushMicrotasks();

    expect(runtime.children.every((child) => child.disposed)).toBe(true);
  });

  it("still wakes once when one agent fails, with the failure marked", async () => {
    const { run, runtime, host } = setup();

    await run(tasks(3));
    host.settle();

    runtime.children[0].finish("ok one");
    runtime.children[1].finish("", { stopReason: "error", error: "rate limited" });
    runtime.children[2].finish("ok three");
    await flushMicrotasks();

    expect(hiddenMessageTexts(host)).toHaveLength(1);
    expect(hiddenMessageTexts(host)[0]).toContain("2 done, 1 failed");
    expect(hiddenMessageTexts(host)[0]).toMatch(
      /scout-\w+ \(scout\) - failed\nTask: task 1\nFailed · rate limited · /,
    );
  });

  it("starts an agent for /agents suggest uncapped with the session's skills and wakes nobody when it ends", async () => {
    const { runtime, host, services } = setup({ maxChildrenPerAgent: 0 });
    const runner = services.require("runner") as Runner;

    runtime.sessionSkills = ["docs", "search"];
    runner.startBatch([{ agent: "general", task: "suggest" }], { callerId: SETUP_CALLER });
    await flushMicrotasks();
    host.settle();

    expect(runtime.children[0].spec.skills).toEqual(["docs", "search"]);

    runtime.children[0].finish("A TypeScript library");
    await flushMicrotasks();

    expect(hiddenMessageTexts(host)).toEqual([]);
  });

  it("treats an empty final answer and an aborted run as failures", async () => {
    const { run, runtime, host, registry } = setup();

    await run(tasks(2));
    host.settle();

    runtime.children[0].finish("   ");
    runtime.children[1].finish("partial", { aborted: true });
    await flushMicrotasks();

    const states = registry.list().map((record) => [record.state, record.error]);

    expect(states).toEqual([
      ["failed", "agent finished with an empty result"],
      ["failed", "aborted"],
    ]);
    expect(hiddenMessageTexts(host)).toHaveLength(1);
  });

  it("passes small results inline and large ones as their head up to a newline and a file marker", async () => {
    const { run, runtime, host, registry } = setup({ inlineResultChars: 50 });
    const large = `Status: done\n${"a".repeat(30)}\n${"x".repeat(500)}`;

    await run(tasks(2));
    host.settle();

    runtime.children[0].finish("Status: done\nsmall");
    runtime.children[1].finish(large);
    await flushMicrotasks();

    const [small, big] = registry.list();
    const wake = hiddenMessageTexts(host)[0];

    expect(wake).toContain("\n\nStatus: done\nsmall");
    expect(wake).not.toContain("x".repeat(500));
    expect(wake).not.toContain("Preview:");
    expect(
      wake.endsWith(`\n\nStatus: done\n${"a".repeat(30)}\nResult file: ${big.resultPath} (501 more chars)`),
    ).toBe(true);
    expect(readFileSync(big.resultPath ?? "", "utf8")).toBe(`${large}\n`);
    expect(existsSync(small.resultPath ?? "")).toBe(true);
  });

  it("takes the last text of the final run that carries a Status line, without spending a turn", async () => {
    const { run, runtime, host, registry } = setup();

    await run(tasks(1));
    host.settle();

    const child = runtime.children[0];

    child.texts = ["thinking aloud", "**Status:** done\nthe report", "Done, see above."];
    child.finish("Done, see above.");
    await flushMicrotasks();

    expect(registry.list()[0].resultText).toBe("**Status:** done\nthe report");
    expect(hiddenMessageTexts(host)[0]).not.toContain("(shape: no Status line)");
    expect(child.hidden).toEqual([]);
  });

  it("shows a failed agent's last text as unverified partial output and stores its result file", async () => {
    const { run, runtime, host, registry } = setup();

    await run(tasks(1));
    host.settle();
    runtime.children[0].finish("half a report", { stopReason: "error", error: "rate limited" });
    await flushMicrotasks();

    const [record] = registry.list();

    expect(record.state).toBe("failed");
    expect(record.error).toBe("rate limited");
    expect(readFileSync(record.resultPath ?? "", "utf8")).toBe("half a report\n");
    expect(hiddenMessageTexts(host)[0]).toMatch(
      /Failed · rate limited · [^\n]*\n\(unverified partial output: rate limited\)\n\nhalf a report$/,
    );
  });

  it("sends each batch that settles in its own tick as its own wake", async () => {
    const { run, runtime, host } = setup();

    await run(tasks(1));
    await run(tasks(1));

    runtime.children[0].finish("batch one");
    await flushMicrotasks();
    runtime.children[1].finish("batch two");
    await flushMicrotasks();

    expect(hiddenMessageTexts(host)).toHaveLength(2);
    expect(hiddenMessageTexts(host)[0]).toContain("batch one");
    expect(hiddenMessageTexts(host)[1]).toContain("batch two");
    expect(hiddenMessageTexts(host).map((text) => text.split("\n\n---\n\n").length)).toEqual([1, 1]);
  });

  it("merges batches that settle in the same tick while idle into one wake", async () => {
    const { run, runtime, host } = setup();

    await run(tasks(1));
    await run(tasks(1));
    host.settle();

    runtime.children[0].finish("batch one");
    runtime.children[1].finish("batch two");

    expect(host.hidden).toEqual([]);

    await flushMicrotasks();

    expect(host.hidden).toHaveLength(1);
    expect(host.hidden[0].message.text).toContain("batch one");
    expect(host.hidden[0].message.text).toContain("batch two");
    expect(host.hidden[0].message.text.split("\n\n---\n\n")).toHaveLength(2);
  });

  it("caps concurrency with the semaphore and starts queued agents as slots free up", async () => {
    const { run, runtime, host, registry } = setup({ maxConcurrent: 2 });

    await run(tasks(4));

    expect(runtime.children).toHaveLength(2);
    expect(registry.list().map((record) => record.state)).toEqual(["running", "running", "queued", "queued"]);

    host.settle();
    runtime.children[0].finish("a");
    await flushMicrotasks();

    expect(runtime.children).toHaveLength(3);

    runtime.children[1].finish("b");
    runtime.children[2].finish("c");
    await flushMicrotasks();
    runtime.children[3].finish("d");
    await flushMicrotasks();

    expect(hiddenMessageTexts(host)).toHaveLength(1);
    expect(hiddenMessageTexts(host)[0]).toContain("4 done");
  });

  it("starts nothing when the call is already aborted", async () => {
    const { host, runtime, registry } = setup();
    const controller = new AbortController();

    controller.abort();

    await expect(
      host
        .tool<RunAgentParams, RunAgentDetails>("run_agent")
        .execute({ agents: tasks(1) }, { signal: controller.signal }),
    ).rejects.toThrow("Operation aborted");
    expect(runtime.children).toEqual([]);
    expect(registry.list()).toEqual([]);
  });

  it("rejects unknown agents before starting anything", async () => {
    const { host, runtime } = setup();
    const runAgent = host.tool<RunAgentParams, RunAgentDetails>("run_agent");

    await expect(runAgent.execute({ agents: [{ agent: "nope", task: "x" }] }, {})).rejects.toThrow(
      /unknown agent\(s\): nope. Available: fetch, general, image, implementer, planner, reviewer, scout, shell, verifier/,
    );
    expect(runtime.children).toEqual([]);
  });

  it("marks a spawn failure as failed and still wakes", async () => {
    const { run, runtime, host, registry } = setup();

    runtime.failNextSpawn = "no auth";
    await run(tasks(1));
    host.settle();

    expect(registry.list()[0]).toMatchObject({ state: "failed", error: "spawn failed: no auth" });
    expect(hiddenMessageTexts(host)).toHaveLength(1);
  });

  it("fails an agent whose settle throws, frees its slot and still wakes with a failed section", async () => {
    const { run, runtime, host, registry } = setup({ maxConcurrent: 1 });

    await run(tasks(2));

    const [first, second] = registry.list();

    expect(second.state).toBe("queued");

    runtime.child(first.id).ownUsage = () => {
      throw new Error("usage entry without cost");
    };
    runtime.child(first.id).finish("Status: done");
    await flushMicrotasks();

    expect(registry.get(first.id)).toMatchObject({
      state: "failed",
      error: "settle failed: usage entry without cost",
    });
    expect(registry.get(second.id)?.state).toBe("running");
    expect(runtime.child(first.id).disposed).toBe(true);

    runtime.child(second.id).finish("Status: done");
    await flushMicrotasks();
    host.settle();

    expect(hiddenMessageTexts(host)).toHaveLength(1);
    expect(hiddenMessageTexts(host)[0]).toContain(`## ${first.id} (scout) - failed`);
    expect(hiddenMessageTexts(host)[0]).toContain("settle failed: usage entry without cost");
  });

  it("fails an agent whose launch throws before the spawn, wakes with a failed section and frees the slot", async () => {
    const { run, host, registry, services } = setup({ maxConcurrent: 1 });
    const definitions = services.require("definitions");
    const promptAppend = definitions.promptAppend;

    definitions.promptAppend = () => {
      throw new Error("prompt file missing");
    };
    await run(tasks(1));
    definitions.promptAppend = promptAppend;
    host.settle();

    expect(registry.list()[0]).toMatchObject({
      state: "failed",
      error: "launch failed: prompt file missing",
    });
    expect(hiddenMessageTexts(host)).toHaveLength(1);
    expect(hiddenMessageTexts(host)[0]).toContain(`## ${registry.list()[0].id} (scout) - failed`);

    await run(tasks(1));

    expect(registry.list()[1].state).toBe("running");
  });

  it("gives each agent its own directory under the parent session, a manifest and the composed task", async () => {
    const { run, runtime, registry, host, root } = setup();

    await run([{ agent: "scout", task: "find auth", files: ["src/a.ts"] }]);

    const record = registry.list()[0];
    const child = runtime.children[0];

    expect(record.dir).toBe(join(String(host.info.file).replace(/\.jsonl$/, ""), "agents", record.id));
    expect(child.spec.sessionDir).toBe(record.dir);
    expect(child.spec.parentSessionFile).toBe(host.info.file);
    expect(child.spec.tools).toEqual(["read", "grep", "find", "ls"]);
    expect(child.spec.promptAppend[1]).toContain("# Agent: scout");
    expect(child.task).toBe(
      `Task from main (agent id ${record.id}):\nAgent folder: ${record.dir}\nfind auth\n\nReply with your result; never call \`handoff\` unless the harness asks.\n\nInput files:\n- ${join(root, "project", "src", "a.ts")}`,
    );
    expect(JSON.parse(readFileSync(join(record.dir, "manifest.json"), "utf8"))).toMatchObject({
      id: record.id,
      state: "running",
      depth: 2,
      callerId: "main",
    });
  });

  it("starts an agent in the cwd it names, resolved against the main session's cwd, and the others in the main session's", async () => {
    const { run, runtime, root } = setup();

    mkdirSync(join(root, "other"));

    await run([
      { agent: "scout", task: "a", cwd: "../other" },
      { agent: "scout", task: "b" },
    ]);

    expect(runtime.children.map((child) => child.spec.cwd)).toEqual([
      join(root, "other"),
      join(root, "project"),
    ]);
  });

  it("starts nothing when an agent's cwd is not a directory", async () => {
    const { host, runtime, registry, root } = setup();
    const runAgent = host.tool<RunAgentParams, RunAgentDetails>("run_agent");
    const file = join(root, "notes.txt");

    writeFileSync(file, "x");

    await expect(
      runAgent.execute(
        {
          agents: [
            { agent: "scout", task: "a" },
            { agent: "scout", task: "b", cwd: file },
          ],
        },
        {},
      ),
    ).rejects.toThrow(`scout: cwd ${file} is not a directory. Nothing was started.`);
    expect(runtime.children).toEqual([]);
    expect(registry.list()).toEqual([]);
  });

  it("passes no tool allowlist for all and empty lists for [] at spawn", async () => {
    const harness = setup();

    writeAgent(harness.root, "open");
    writeAgent(harness.root, "closed", agentFile("closed", { tools: "[]" }));
    harness.host.start();

    await harness.run([
      { agent: "open", task: "a" },
      { agent: "closed", task: "b" },
    ]);

    const [open, closed] = harness.runtime.children.map((child) => child.spec);

    expect(open.tools).toBeUndefined();
    expect(closed.tools).toEqual([]);
  });

  it("puts the delegation guide in the main session's description", () => {
    const { host } = setup();
    const guide = readFileSync(join(PACKAGE_ROOT, "prompts", "delegating.md"), "utf8").trim();

    expect(host.tool<RunAgentParams, RunAgentDetails>("run_agent").description).toContain(guide);
  });

  it("marks running agents failed on shutdown and never wakes for them", async () => {
    const { run, runtime, host, registry } = setup();

    await run(tasks(2));
    host.settle();
    await host.shutdown("reload");

    expect(registry.list().map((record) => record.error)).toEqual([
      "interrupted: session reload",
      "interrupted: session reload",
    ]);
    expect(runtime.children.every((child) => child.aborted && child.disposed)).toBe(true);
    expect(hiddenMessageTexts(host)).toEqual([]);
  });

  it("disposes a child whose spawn was still running at shutdown", async () => {
    const { run, runtime, host, registry } = setup();
    const spawn = runtime.spawn;
    let finishSpawn = () => {};

    runtime.spawn = async (spec) => {
      await new Promise<void>((resolve) => {
        finishSpawn = resolve;
      });

      return spawn(spec);
    };

    await run(tasks(1));

    const shutdown = host.shutdown("quit");

    finishSpawn();
    await shutdown;

    expect(runtime.child(registry.list()[0].id).disposed).toBe(true);
  });
});

describe("allowed subagents", () => {
  const LEAD_AGENT = [
    "---",
    "name: lead",
    "description: Test agent that may only spawn the scout.",
    "limit: 50000",
    "tools: all",
    "skills: all",
    "subagents: [scout]",
    "---",
    "Lead the work.",
  ].join("\n");

  const setupLead = async () => {
    const harness = setup({ maxDepth: 3 });

    writeAgent(harness.root, "lead", LEAD_AGENT);
    harness.host.start();

    await harness.run([{ agent: "lead", task: "coordinate" }]);

    const lead = harness.registry.list()[0];
    const runner = harness.services.require("runner") as Runner;

    return { ...harness, lead, runner };
  };

  it("rejects an agent outside the caller's subagents list before starting anything", async () => {
    const { lead, runner, runtime } = await setupLead();
    const spawn = (agent: string) => runner.startBatch([{ agent, task: "x" }], { callerId: lead.id });

    expect(() => spawn("reviewer")).toThrow("agent(s) not allowed for this caller: reviewer. Allowed: scout");
    expect(runtime.children).toHaveLength(1);

    const started = spawn("scout");

    await flushMicrotasks();

    expect(started.records.map((record) => record.callerId)).toEqual([lead.id]);
    expect(runtime.children).toHaveLength(2);
  });

  it("rejects every agent for a caller with an empty subagents list", async () => {
    const { run, registry, services } = setup({ maxDepth: 3 });

    await run([{ agent: "scout", task: "look" }]);

    const scout = registry.list()[0];
    const runner = services.require("runner") as Runner;

    expect(() =>
      runner.startBatch([{ agent: "reviewer", task: "x" }], {
        callerId: scout.id,
      }),
    ).toThrow("agent(s) not allowed for this caller: reviewer. Allowed: none");
  });

  it("lets a caller with subagents: all start every other agent but not itself", async () => {
    const harness = setup({ maxDepth: 3 });

    writeAgent(
      harness.root,
      "lead",
      LEAD_AGENT.replace("subagents: [scout]", "subagents: all").replace(
        "description: Test agent that may only spawn the scout.",
        "description: Lead.",
      ),
    );
    harness.host.start();

    await harness.run([{ agent: "lead", task: "coordinate" }]);

    const lead = harness.registry.list()[0];
    const runner = harness.services.require("runner") as Runner;
    const spawn = (agent: string) => runner.startBatch([{ agent, task: "x" }], { callerId: lead.id });

    expect(() => spawn("lead")).toThrow(
      "agent(s) not allowed for this caller: lead. Allowed: fetch, general, image, implementer, planner, reviewer, scout, shell, verifier",
    );

    spawn("implementer");
    await flushMicrotasks();

    expect(harness.runtime.children).toHaveLength(2);

    const description = (harness.runtime.children[0].spec.customTools ?? []).find(
      (tool) => tool.name === "run_agent",
    )?.description;

    expect(description).toContain("- scout:");
    expect(description).toContain("- general:");
    expect(description).not.toContain("- lead:");
  });
});

describe("main session prompt", () => {
  const prompt = (file: string) => readFileSync(join(PACKAGE_ROOT, "prompts", file), "utf8").trim();

  it("adds the agent_status section only when that plugin is on", () => {
    const withStatus = createHarness([
      agentRegistryPlugin,
      agentDefinitionsPlugin,
      runAgentPlugin,
      agentStatusPlugin,
    ]);
    const without = createHarness([agentRegistryPlugin, agentDefinitionsPlugin, runAgentPlugin]);

    expect(withStatus.host.mainPrompt).toBe(
      `${prompt("main-session.md")}\n\n${prompt("main-session-agent-status.md")}`,
    );
    expect(without.host.mainPrompt).toBe(prompt("main-session.md"));
  });

  it("appends the company knowledge section last when knowledgeTool is set", () => {
    const harness = createHarness(
      [agentRegistryPlugin, agentDefinitionsPlugin, runAgentPlugin, agentStatusPlugin],
      {
        overrides: { knowledgeTool: "company-kb" },
      },
    );
    const knowledge = prompt("knowledge.md").replace("{{server}}", "mcp__company_kb");

    expect(harness.host.mainPrompt).toBe(
      `${prompt("main-session.md")}\n\n${prompt("main-session-agent-status.md")}\n\n${knowledge}`,
    );
  });

  it("uses the custom knowledge text in place of the shipped one", () => {
    const harness = createHarness([agentRegistryPlugin, agentDefinitionsPlugin, runAgentPlugin], {
      overrides: { knowledgeTool: "company-kb", customKnowledge: "Ask {{server}}." },
    });

    expect(harness.host.mainPrompt).toBe(`${prompt("main-session.md")}\n\nAsk mcp__company_kb.`);
  });
});
