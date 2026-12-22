import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ThemeLike, ToolRender, ToolResult } from "../../../../../platform/pi-adapter/index.ts";
import { flushMicrotasks, plainTheme } from "../../../../../test/framework/index.ts";
import { agentDefinitionsPlugin } from "../../../api/plugins/agent-definitions.ts";
import { agentRegistryPlugin } from "../../../api/plugins/agent-registry.ts";
import { agentViewPlugin } from "../../../api/plugins/agent-view.ts";
import { runAgentPlugin } from "../../../api/plugins/run-agent.ts";
import { createRegistry } from "../../../core/agent-registry/registry.ts";
import type { AgentRecord, AgentRegistry, AgentState } from "../../../core/model/agent-record.ts";
import type { Runner } from "../../../core/run-agent/runner.ts";
import { type RunAgentDetails, type RunAgentParams, runAgentTool } from "../../../core/run-agent/tools.ts";
import { pendingRows } from "../../../ui/run-agent/pending-rows.ts";
import { newAgentInput } from "../../support/agent-records.ts";
import { createHarness, tempDir, writeUserAgent } from "../../support/subagents-harness.ts";

type Agent = RunAgentParams["agents"][number];

const item = (agent: string, description: string): Agent => ({ agent, task: description, description });

const THREE = [
  item("scout", "Map the auth module"),
  item("worker", "Fix the login redirect"),
  item("reviewer", "Review the diff of PR 5"),
];

const WORKER = [
  "---",
  "name: worker",
  "description: Test worker.",
  "limit: 50000",
  "tools: all",
  "skills: all",
  "subagents: []",
  "---",
  "Work.",
].join("\n");

const NOW = 1_000_000;

const WIDE = 79;

const toolDeps = (runner: Runner, registry: AgentRegistry) => ({
  runner,
  registry,
  rows: pendingRows({ registry, hints: { manage: () => true, list: () => true, expandKey: () => "ctrl+o" } }),
});

const setup = (overrides = {}) => {
  const harness = createHarness(
    [agentRegistryPlugin, agentDefinitionsPlugin, runAgentPlugin, agentViewPlugin],
    {
      overrides,
    },
  );
  const registry = harness.services.require("registry");
  const runner = harness.services.require("runner") as Runner;
  const tool = runAgentTool(toolDeps(runner, registry), "run agents");

  return { ...harness, registry, runner, tool };
};

const withWorker = (overrides = {}) => {
  const harness = setup(overrides);

  writeUserAgent(harness.host, "worker", WORKER);
  harness.host.start();

  return harness;
};

type Harness = ReturnType<typeof setup>;

const launched = async (harness: Harness, agents: Agent[]) => {
  harness.host.idle = false;

  const pending = harness.tool.execute({ agents }, {});

  await flushMicrotasks();

  return pending;
};

const resolve = (render: ToolRender | undefined, width = WIDE) =>
  typeof render === "function" ? render(width) : (render ?? "");

type RenderState = {
  expanded?: boolean;
  isError?: boolean;
  aborted?: boolean;
  invalidate?: () => void;
};

const renderWith = (
  tool: Harness["tool"],
  result: ToolResult<RunAgentDetails>,
  params: RunAgentParams,
  state: RenderState = {},
  theme: ThemeLike = plainTheme,
  width = WIDE,
) =>
  resolve(
    tool.renderResult?.(
      result,
      {
        expanded: false,
        isPartial: false,
        isError: result.isError ?? false,
        args: params,
        aborted: false,
        invalidate: () => {},
        ...state,
      },
      theme,
    ),
    width,
  );

const renderResult = (
  harness: Harness,
  result: ToolResult<RunAgentDetails>,
  params: RunAgentParams,
  state: RenderState = {},
  theme: ThemeLike = plainTheme,
  width = WIDE,
) => renderWith(harness.tool, result, params, state, theme, width);

const lines = (text: string) => text.split("\n");

const ids = (harness: Harness) => harness.registry.list().map((record) => record.id);

const patch = (harness: Harness, id: string, values: Partial<AgentRecord>) =>
  harness.registry.update(id, values);

type Spec = {
  agent: string;
  description: string;
  model?: string;
  state?: AgentState;
  start?: number;
  end?: number;
  values?: Partial<AgentRecord>;
};

const MODEL_A = "prov/model-a:low";

const MODEL_B = "prov/model-b:high";

const batch = (specs: Spec[], options: { callerId?: string } = {}) => {
  const harness = setup();
  const registry = createRegistry({ bus: harness.bus, handoffPath: (id: string) => `/tmp/${id}-handoff.md` });
  const tool = runAgentTool(toolDeps(harness.runner, registry), "run agents");
  const records = specs.map((spec) => {
    const record = registry.create(
      newAgentInput(tempDir(), {
        agent: spec.agent,
        description: spec.description,
        model: spec.model ?? MODEL_A,
        callerId: options.callerId ?? "main",
      }),
    );
    const state = spec.state ?? "running";

    registry.update(record.id, { state, startedAt: spec.start ?? 0, turns: 1, ...spec.values });

    if (state !== "queued" && state !== "running" && state !== "grace") {
      registry.close(record.id, { state });
      registry.update(record.id, { endedAt: spec.end ?? 0 });
    }

    return registry.get(record.id) as AgentRecord;
  });
  const details: RunAgentDetails = {
    batchId: "b-1",
    ids: records.map((record) => record.id),
    agents: records.map((record) => ({
      id: record.id,
      agent: record.agent,
      description: record.description,
      model: record.model,
    })),
  };
  const params = { agents: specs.map((spec) => item(spec.agent, spec.description)) };
  const draw = (width = WIDE, options: { state?: RenderState; theme?: ThemeLike } = {}) =>
    lines(renderWith(tool, { text: "model text", details }, params, options.state, options.theme, width));

  return { harness, registry, records, draw };
};

const SAMPLE_RUNNING: Spec[] = [
  { agent: "scout", description: "Map the auth module", values: { toolCalls: 2 } },
  { agent: "worker", description: "Fix the login redirect", state: "queued" },
  {
    agent: "reviewer",
    description: "Review the diff of PR 5",
    model: MODEL_B,
    values: { turns: 0 },
  },
];

const SAMPLE_CLOSED: Spec[] = [
  {
    agent: "scout",
    description: "Map the auth module",
    state: "done",
    end: 65_000,
    values: { toolCalls: 4, tokens: 12_300, cost: 0.04 },
  },
  {
    agent: "worker",
    description: "Fix the login redirect",
    state: "failed",
    end: 130_000,
    values: { toolCalls: 31, tokens: 52_400, cost: 0.21, error: "tests failed twice" },
  },
  {
    agent: "reviewer",
    description: "Review the diff of PR 5",
    model: MODEL_B,
    state: "stopped",
    start: 239_000,
    end: 242_000,
    values: { worktree: { path: "/w", branch: "pi-agents/r-1", base: "abc", cwd: "/w", cleanup: "removed" } },
  },
];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("run_agent block samples", () => {
  it("draws a running background batch with static words and the hint", () => {
    expect(batch(SAMPLE_RUNNING).draw()).toEqual([
      "◌ 3 agents (↓ to manage, ← to list)",
      "  ↳ ◌ scout  Map the auth module · model-a:low",
      "      Running",
      "    ◌ worker  Fix the login redirect · model-a:low",
      "      Queued",
      "    ◌ reviewer  Review the diff of PR 5 · model-b:high",
      "      Starting",
    ]);
  });

  it("draws a closed batch with the batch receipt and each agent's outcome", () => {
    expect(batch(SAMPLE_CLOSED).draw()).toEqual([
      "✗ 3 agents · 4m 2s · 35 calls · 64.7k tokens · $0.25",
      "  ↳ ✓ scout  Map the auth module · model-a:low",
      "      1m 5s · 4 calls · 12.3k tokens · $0.04",
      "    ✗ worker  Fix the login redirect · model-a:low",
      "      tests failed twice · 2m 10s · 31 calls · 52.4k tokens · $0.21",
      "    ⊘ reviewer  Review the diff of PR 5 · model-b:high",
      "      Stopped · 3s · 0 calls · worktree removed",
    ]);
  });

  it("says no agents started with the reason", () => {
    const harness = setup();
    const params = { agents: [item("x", "y")] };

    expect(lines(renderResult(harness, { isError: true, text: 'unknown agent "x"' }, params))).toEqual([
      '✗ No agents started · unknown agent "x"',
    ]);
  });

  it("falls back to Status unavailable after a rebuild without records", () => {
    const harness = setup();
    const registry = createRegistry({
      bus: harness.bus,
      handoffPath: (id: string) => `/tmp/${id}-handoff.md`,
    });
    const tool = runAgentTool(toolDeps(harness.runner, registry), "run agents");
    const details: RunAgentDetails = {
      batchId: "b-old",
      ids: ["scout-ab12", "worker-def"],
      agents: [
        { id: "scout-ab12", agent: "scout", description: "Map the auth module", model: MODEL_A },
        { id: "worker-def", agent: "worker", description: "Fix the login redirect" },
      ],
    };

    expect(lines(renderWith(tool, { text: "Started batch", details }, { agents: THREE }))).toEqual([
      "◌ 2 agents",
      "  ↳ » scout  Map the auth module · model-a:low",
      "      Status unavailable · /agents scout-ab12",
      "    » worker  Fix the login redirect",
      "      Status unavailable · /agents worker-def",
    ]);
  });
});

describe("run_agent block rows", () => {
  it("appends the worktree outcome to closed rows", () => {
    const worktree = { path: "/w", branch: "pi-agents/x-1", base: "abc", cwd: "/w" };
    const status = (cleanup: "removed" | "branch kept" | "kept", state: AgentState = "done") =>
      batch([
        {
          agent: "scout",
          description: "a",
          state,
          end: 1_000,
          values: { worktree: { ...worktree, cleanup } },
        },
      ]).draw()[2];

    expect(status("branch kept", "handoff")).toBe(
      "      Handed off · 1s · worktree removed; branch pi-agents/x-1 kept",
    );
    expect(status("kept")).toBe("      1s · worktree kept");
  });

  it("renders a chain as one row with #n and summed figures", async () => {
    const harness = withWorker();
    const result = await launched(harness, [THREE[0]]);
    const [first] = ids(harness);
    const base = harness.registry.get(first) as AgentRecord;
    const successor = harness.registry.create({
      agent: base.agent,
      description: base.description,
      callerId: base.callerId,
      depth: base.depth,
      batchId: base.batchId,
      dir: tempDir(),
      contextLimit: base.contextLimit,
      model: MODEL_A,
      chainIndex: 2,
      predecessorId: first,
    });

    patch(harness, first, { toolCalls: 2, startedAt: 0, cost: 0.01 });
    harness.registry.close(first, { state: "handoff", successorId: successor.id });
    patch(harness, successor.id, { toolCalls: 3, startedAt: 10_000, cost: 0.02 });
    harness.registry.close(successor.id, { state: "done" });
    patch(harness, successor.id, { endedAt: 65_000 });

    const rendered = lines(renderResult(harness, result, { agents: [THREE[0]] }));

    expect(rendered[1]).toBe("  ↳ ✓ scout #2  Map the auth module · model-a:low");
    expect(rendered[2]).toBe("      1m 5s · 5 calls · $0.03");
  });

  it("keeps every line within the width down to one column", () => {
    const long = [
      { agent: "scout", description: "x".repeat(300) },
      { agent: "worker", description: "y".repeat(300) },
    ];
    const { draw } = batch(long);

    [1, 2, 3, 5, 8, 12, 20, 39, 79, 200].forEach((width) => {
      [...draw(width), ...batch(SAMPLE_CLOSED).draw(width)].forEach((line) => {
        expect(plainTheme.width(line)).toBeLessThanOrEqual(width);
      });
    });
  });
});

describe("run_agent block invalidation", () => {
  it("invalidates at once, then at most once per renderThrottleMs, and stops at batch:settled", async () => {
    const harness = withWorker({ renderThrottleMs: 50 });
    const main = harness.host.tool<RunAgentParams, RunAgentDetails>("run_agent");

    harness.host.idle = false;

    const result = await main.execute({ agents: [THREE[0]] }, {});

    await flushMicrotasks();

    const invalidate = vi.fn();

    vi.useFakeTimers();
    harness.host.renderTool("run_agent", { call: { agents: [THREE[0]] }, result, state: { invalidate } });

    const [id] = ids(harness);

    patch(harness, id, { turns: 1 });

    expect(invalidate).toHaveBeenCalledTimes(1);

    patch(harness, id, { turns: 2 });
    patch(harness, id, { turns: 3 });

    expect(invalidate).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(60);

    expect(invalidate).toHaveBeenCalledTimes(2);

    harness.runtime.children[0].finish("done");

    expect(invalidate).toHaveBeenCalledTimes(3);

    vi.advanceTimersByTime(60);
    patch(harness, id, { turns: 9 });
    vi.advanceTimersByTime(60);

    expect(invalidate).toHaveBeenCalledTimes(3);
  });

  it("keeps invalidating other batches when one stored invalidate throws", async () => {
    const harness = withWorker({ renderThrottleMs: 50 });
    const main = harness.host.tool<RunAgentParams, RunAgentDetails>("run_agent");

    harness.host.idle = false;

    const first = await main.execute({ agents: [THREE[0]] }, {});
    const second = await main.execute({ agents: [THREE[1]] }, {});

    await flushMicrotasks();

    const broken = vi.fn(() => {
      throw new Error("disposed");
    });
    const working = vi.fn();

    vi.useFakeTimers();
    harness.host.renderTool("run_agent", {
      call: { agents: [THREE[0]] },
      result: first,
      state: { invalidate: broken },
    });
    harness.host.renderTool("run_agent", {
      call: { agents: [THREE[1]] },
      result: second,
      state: { invalidate: working },
    });

    const [a, b] = ids(harness);

    patch(harness, a, { turns: 1 });
    vi.advanceTimersByTime(60);

    expect(broken).toHaveBeenCalledTimes(1);
    expect(working).toHaveBeenCalledTimes(1);

    patch(harness, b, { turns: 1 });
    vi.advanceTimersByTime(60);

    expect(broken).toHaveBeenCalledTimes(1);
    expect(working).toHaveBeenCalledTimes(2);
  });
});
