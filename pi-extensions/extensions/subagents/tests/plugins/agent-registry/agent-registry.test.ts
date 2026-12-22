import { renameSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BUSY_CHANNEL, handoffPath, sessionlessStemsRoot } from "../../../../../platform/shared/index.ts";
import { createFakeHost, flushMicrotasks, usageTotals } from "../../../../../test/framework/index.ts";
import { agentDefinitionsPlugin } from "../../../api/plugins/agent-definitions.ts";
import { agentRegistryPlugin } from "../../../api/plugins/agent-registry.ts";
import { agentStatusPlugin } from "../../../api/plugins/agent-status.ts";
import { runAgentPlugin } from "../../../api/plugins/run-agent.ts";
import type { AgentStatusDetails, AgentStatusParams } from "../../../core/agent-status/snapshot.ts";
import { MAIN_CALLER } from "../../../core/model/agent-record.ts";
import type { RunAgentParams } from "../../../core/run-agent/tools.ts";
import { createHarness, spawnAgents, startPlugins } from "../../support/subagents-harness.ts";

const busySignals = (published: { channel: string; data: unknown }[]) =>
  published.filter((entry) => entry.channel === BUSY_CHANNEL).map((entry) => entry.data);

const setup = () => {
  const harness = createHarness([agentRegistryPlugin]);
  const registry = harness.services.require("registry");

  const open = () =>
    registry.create({
      agent: "scout",
      description: "search",
      callerId: MAIN_CALLER,
      depth: 1,
      batchId: "batch-1",
      dir: join(harness.root, "agents"),
      contextLimit: 100_000,
    });

  const signals = () => busySignals(harness.host.published);

  return { ...harness, registry, open, signals };
};

describe("busy signal", () => {
  it("reports busy when the first agent opens and idle when the last one closes", () => {
    const { registry, open, signals } = setup();
    const first = open();
    const second = open();

    registry.update(first.id, { state: "running" });
    registry.close(first.id, { state: "done" });

    expect(signals()).toEqual([
      { source: "pi-subagents", busy: false },
      { source: "pi-subagents", busy: true },
    ]);

    registry.close(second.id, { state: "failed" });

    expect(signals()).toEqual([
      { source: "pi-subagents", busy: false },
      { source: "pi-subagents", busy: true },
      { source: "pi-subagents", busy: false },
    ]);
  });
});

describe("reload", () => {
  const plugins = [agentRegistryPlugin, agentDefinitionsPlugin, runAgentPlugin, agentStatusPlugin];

  const reload = async (harness: ReturnType<typeof createHarness>) => {
    await harness.host.shutdown("reload");

    return startPlugins(createFakeHost(harness.host.info), harness.runtime, plugins);
  };

  const statusText = async (next: Awaited<ReturnType<typeof reload>>) => {
    const result = await next.host
      .tool<AgentStatusParams, AgentStatusDetails>("agent_status")
      .execute({}, {});

    return JSON.stringify(result);
  };

  it("keeps finished agents with their final state", async () => {
    const harness = createHarness(plugins);

    await harness.host.tool<RunAgentParams, unknown>("run_agent").execute(
      {
        agents: [
          { agent: "scout", task: "map the auth flow" },
          { agent: "scout", task: "map the billing flow" },
        ],
      },
      {},
    );
    await flushMicrotasks();
    harness.host.settle();

    const [done, failed] = harness.services.require("registry").list();

    harness.runtime.child(done.id).finish("Status: done\nauth mapped");
    harness.runtime.child(failed.id).finish("", { stopReason: "error", error: "rate limited" });
    await flushMicrotasks();

    const next = await reload(harness);
    const registry = next.services.require("registry");

    expect(registry.list().map((record) => [record.id, record.state, record.description])).toEqual(
      expect.arrayContaining([
        [done.id, "done", done.description],
        [failed.id, "failed", failed.description],
      ]),
    );
    expect(registry.list()).toHaveLength(2);
    expect(await statusText(next)).toContain(`${done.id} (scout, ${done.model}) done`);
  });

  it("lists an agent cut off by the reload as failed", async () => {
    const harness = createHarness(plugins);

    await harness.host
      .tool<RunAgentParams, unknown>("run_agent")
      .execute({ agents: [{ agent: "scout", task: "map the auth flow" }] }, {});
    await flushMicrotasks();
    harness.host.settle();

    const [record] = harness.services.require("registry").list();
    const next = await reload(harness);
    const restored = next.services.require("registry").get(record.id);

    expect(restored?.state).toBe("failed");
    expect(busySignals(next.host.published)).toEqual([{ source: "pi-subagents", busy: false }]);
  });

  it("finds a run an older release kept in the old folder for runs without a session file", async () => {
    const harness = createHarness(plugins);
    const info = { ...harness.host.info, file: undefined };
    const first = startPlugins(createFakeHost(info), harness.runtime, plugins);
    const [record] = await spawnAgents(first, 1);

    await first.host.shutdown("reload");
    renameSync(sessionlessStemsRoot(info.agentDir), join(info.agentDir, "pi-subagents"));

    const next = startPlugins(createFakeHost(info), harness.runtime, plugins);

    expect(next.services.require("registry").get(record.id)?.description).toBe(record.description);
  });

  it("lists nothing from a parent when the session has none", async () => {
    const harness = createHarness(plugins);

    await spawnAgents(harness, 1);

    const child = createFakeHost({
      ...harness.host.info,
      id: "child-session",
      file: join(harness.root, "sessions", "child.jsonl"),
    });

    const next = startPlugins(child, harness.runtime, plugins);

    expect(next.services.require("registry").list()).toEqual([]);
  });

  it("keeps the parent session's agents across a reload of the child session", async () => {
    const harness = createHarness(plugins);
    const [record] = await spawnAgents(harness, 1);

    const child = createFakeHost({
      ...harness.host.info,
      id: "child-session",
      file: join(harness.root, "sessions", "child.jsonl"),
      parentSession: harness.host.info.file,
    });

    const first = startPlugins(child, harness.runtime, plugins);
    const inherited = first.services.require("registry").get(record.id);

    expect(inherited?.state).toBe("failed");
    expect(inherited?.description).toBe(record.description);
    expect(first.services.require("registry").list()).toHaveLength(1);

    await child.shutdown("reload");

    const reloaded = startPlugins(createFakeHost(child.info), harness.runtime, plugins);
    const kept = reloaded.services.require("registry");

    expect(kept.get(record.id)?.state).toBe("failed");
    expect(kept.get(record.id)?.description).toBe(record.description);
    expect(kept.list()).toHaveLength(1);
  });

  it("points a parent session's restored agent at the parent's handoff folder", async () => {
    const harness = createHarness(plugins);
    const [record] = await spawnAgents(harness, 1);
    const parentFile = harness.host.info.file as string;

    const child = createFakeHost({
      ...harness.host.info,
      id: "child-session",
      file: join(harness.root, "sessions", "child.jsonl"),
      parentSession: parentFile,
    });

    child.files.set(parentFile, { id: harness.host.info.id, entries: [], usage: usageTotals(0) });

    const next = startPlugins(child, harness.runtime, plugins);

    expect(next.services.require("registry").get(record.id)?.handoffPath).toBe(
      handoffPath(harness.host.info.id, { agentId: record.id }),
    );
  });
});
