import { describe, expect, it, vi } from "vitest";
import { flushMicrotasks, usageTotals } from "../../../../../test/framework/index.ts";
import { agentDefinitionsPlugin } from "../../../api/plugins/agent-definitions.ts";
import { agentRegistryPlugin } from "../../../api/plugins/agent-registry.ts";
import { agentStatusPlugin } from "../../../api/plugins/agent-status.ts";
import { runAgentPlugin } from "../../../api/plugins/run-agent.ts";
import type {
  AgentSnapshot,
  AgentStatusDetails,
  AgentStatusParams,
} from "../../../core/agent-status/snapshot.ts";
import { SETUP_CALLER } from "../../../core/model/agent-record.ts";
import type { RunAgentParams } from "../../../core/run-agent/tools.ts";
import { createHarness } from "../../support/subagents-harness.ts";

const setup = () => {
  const harness = createHarness([
    agentRegistryPlugin,
    agentDefinitionsPlugin,
    runAgentPlugin,
    agentStatusPlugin,
  ]);
  const status = harness.host.tool<AgentStatusParams, AgentStatusDetails>("agent_status");
  const runAgent = harness.host.tool<RunAgentParams, unknown>("run_agent");

  return { ...harness, status, runAgent };
};

describe("agent_status", () => {
  it("returns a snapshot for one or several agents in one call", async () => {
    const harness = setup();

    await harness.runAgent.execute(
      {
        agents: [
          { agent: "scout", task: "one" },
          { agent: "reviewer", task: "two" },
        ],
      },
      {},
    );
    await flushMicrotasks();

    const [first, second] = harness.services.require("registry").list();
    const child = harness.runtime.child(first.id);

    child.emit({ type: "tool_start", toolName: "grep" });
    child.emit({
      type: "assistant_message",
      text: "Looking at src/auth.ts\nfound the handler",
      stopReason: "toolUse",
      toolCalls: 1,
    });
    child.usage = usageTotals(0.01, 1_000);
    child.turn({ tokens: 30_000, window: 400_000, percent: 7.5 });

    const result = await harness.status.execute({ ids: [first.id, second.id, "ghost-0000"] }, {});
    const snapshot = result.details?.agents[0];

    expect(snapshot).toMatchObject({
      id: first.id,
      agent: "scout",
      model: first.model,
      state: "running",
      tokens: 2_000,
      toolCalls: 1,
      context: { tokens: 30_000, limit: 150_000 },
      lastLine: "found the handler",
    });
    expect(result.details?.agents).toHaveLength(2);
    expect(result.details?.unknown).toEqual(["ghost-0000"]);
    expect(result.text).toContain(`${first.id} (scout, ${first.model}) running`);
    expect(result.text).toContain(" · 1 call · 2.0k tokens · working context 30.0k of 150k");
    expect(result.text).toContain(" · 0 calls · 0 tokens · context n/a");
    expect(result.text).toContain("ghost-0000: unknown agent");

    harness.host.settle();
    child.finish("final answer");

    const after = await harness.status.execute({ ids: [first.id] }, {});

    expect(after.text).toContain(`result: ${harness.services.require("registry").get(first.id)?.resultPath}`);
  });

  it("shows the grace state with the seconds left after a stop", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });

    const harness = setup();

    await harness.runAgent.execute({ agents: [{ agent: "scout", task: "x" }] }, {});
    await flushMicrotasks();

    const [record] = harness.services.require("registry").list();

    await harness.services.require("runner").stop(record.id);
    vi.advanceTimersByTime(15_000);

    const result = await harness.status.execute({ ids: [record.id] }, {});

    expect(result.details?.agents[0]).toMatchObject({ state: "grace", graceSecondsLeft: 45 });
    expect(result.text).toContain(
      `${record.id} (scout, ${record.model}) grace (closes in 45s unless messaged)`,
    );

    await harness.host.shutdown("quit");
    vi.useRealTimers();
  });

  it("hides the /agents suggest agent, the agents it started and agents whose caller is unknown from the main session, listed or by id", async () => {
    const harness = setup();
    const runner = harness.services.require("runner");

    await harness.runAgent.execute({ agents: [{ agent: "scout", task: "main's" }] }, {});

    const suggestion = runner.startBatch([{ agent: "general", task: "suggest" }], { callerId: SETUP_CALLER })
      .records[0];

    await flushMicrotasks();

    const helper = runner.startBatch([{ agent: "scout", task: "look" }], { callerId: suggestion.id })
      .records[0];
    const registry = harness.services.require("registry");
    const [mine] = registry.list();
    const orphan = registry.create({ ...mine, callerId: "lost-0000", batchId: "batch-lost" });

    const listed = await harness.status.execute({}, {});
    const asked = await harness.status.execute({ ids: [suggestion.id, helper.id, orphan.id] }, {});

    expect(listed.details?.agents.map((agent) => agent.id)).toEqual([mine.id]);
    expect(asked.details).toEqual({ agents: [], unknown: [suggestion.id, helper.id, orphan.id] });

    await harness.host.shutdown("quit");
  });

  it("tells every caller it is woken and must not poll", () => {
    const harness = setup();
    const child = harness.services.require("agentStatus").toolFor("caller");
    const rule = "You are woken when a batch you started is done; do not call this in a loop.";

    expect(harness.status.description).toContain(rule);
    expect(child.description).toContain(rule);
  });
});

describe("agent_status rows", () => {
  const snapshot = (patch: Partial<AgentSnapshot>): AgentSnapshot => ({
    id: "scout-1",
    agent: "scout",
    model: "prov/model-a:low",
    state: "done",
    description: "Map the auth module",
    elapsedMs: 65_000,
    tokens: 12_300,
    toolCalls: 4,
    cost: 0.04,
    context: { tokens: 20_000, limit: 100_000 },
    lastLine: "",
    chainIndex: 1,
    ...patch,
  });

  it("draws one agent row per agent at column 4 when expanded", () => {
    const { host } = setup();
    const agents = [
      snapshot({}),
      snapshot({
        id: "worker-2",
        agent: "worker",
        state: "running",
        description: "Fix the login redirect",
        elapsedMs: 42_000,
        toolCalls: 9,
        tokens: 6_100,
        cost: 0.01,
      }),
    ];
    const result = { text: "model text", details: { agents, unknown: ["gone-1"] } };
    const rendered = (width: number) =>
      host.renderTool("agent_status", { result, state: { expanded: true }, width }).result?.split("\n");

    expect(rendered(80)).toEqual([
      "    ✓ scout   Map the auth module   1m 5s · 4 calls · 12.3k tokens · $0.04",
      "    ◌ worker  Fix the login red...  Elapsed 42s · 9 calls · 6.1k tokens · $0.01",
      "    gone-1: unknown agent",
    ]);
  });
});
