import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ThemeLike } from "../../../../../platform/pi-adapter/index.ts";
import { char, flushMicrotasks, key } from "../../../../../test/framework/index.ts";
import {
  disposeOverlays,
  initPiRenderTheme,
  openLastOverlay,
  typed,
} from "../../../../../test/framework/pi/index.ts";
import { agentDefinitionsPlugin } from "../../../api/plugins/agent-definitions.ts";
import { agentRegistryPlugin } from "../../../api/plugins/agent-registry.ts";
import { agentViewPlugin } from "../../../api/plugins/agent-view.ts";
import { runAgentPlugin } from "../../../api/plugins/run-agent.ts";
import type { AgentRecord, NewAgent } from "../../../core/model/agent-record.ts";
import { newAgentInput } from "../../support/agent-records.ts";
import { selectedRow } from "../../support/overlay-rows.ts";
import { createHarness, spawnAgents } from "../../support/subagents-harness.ts";

initPiRenderTheme();

const NOW = 1_000_000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  disposeOverlays();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const setup = () => {
  const harness = createHarness([
    agentRegistryPlugin,
    agentDefinitionsPlugin,
    runAgentPlugin,
    agentViewPlugin,
  ]);
  const registry = harness.services.require("registry");

  const create = (patch: Partial<NewAgent> & { state?: AgentRecord["state"]; createdAt?: number } = {}) => {
    const { state = "running", createdAt, ...input } = patch;
    const record = registry.create(newAgentInput(harness.root, input));

    registry.update(record.id, { state, ...(createdAt === undefined ? {} : { createdAt }) });

    return record;
  };

  const finish = (id: string, endedAt = NOW, state: AgentRecord["state"] = "done") => {
    registry.close(id, { state });
    registry.update(id, { endedAt });
  };

  const openList = async (rows = 40, width = 100, theme?: ThemeLike) => {
    await harness.host.runCommand("agents", "");

    const { view, state, lines } = openLastOverlay(harness.host, rows, theme);

    return { view, state, lines: () => lines(width) };
  };

  const spawn = (count: number) => spawnAgents(harness, count);

  return { ...harness, registry, create, finish, openList, spawn };
};

describe("agents list", () => {
  it("shows the sections, headers, rows and subtitle", async () => {
    const harness = setup();
    const root = harness.create({ description: "map the auth module", createdAt: 1 });
    const child = harness.create({ callerId: root.id, description: "find callers", createdAt: 2 });
    const doneChild = harness.create({ callerId: root.id, description: "find parseDate", createdAt: 3 });
    const finished = harness.create({ agent: "reviewer", description: "review the diff", createdAt: 4 });
    const finishedChild = harness.create({
      callerId: finished.id,
      description: "collect files",
      createdAt: 5,
    });

    harness.finish(doneChild.id, NOW - 45_000);
    harness.finish(finishedChild.id, NOW - 40_000);
    harness.finish(finished.id, NOW - 1_000);

    const { lines } = await harness.openList();
    const body = lines().slice(0, 12);

    expect(body.slice(0, 4)).toEqual(["", " Agents · 2 running · 2 finished", "", " Running"]);
    expect(body[4]).toMatch(/^ › ⠋ explorer \(\+1\) +map the auth module/);
    expect(body[5]).toMatch(/^ {3}↳ ⠋ explorer +find callers/);
    expect(body[6]).toMatch(/^ {5}✓ explorer +find parseDate +\d+m? ?\d+s$/);
    expect(body[7]).toBe("");
    expect(body[8]).toBe(" Finished (2)");
    expect(body[9]).toMatch(/^ {3}✓ reviewer +review the diff +\d/);
    expect(body[10]).toMatch(/^ {3}↳ ✓ explorer +collect files +\d/);
    expect(lines().join("\n")).not.toContain(child.id);
  });

  it("moves over rows, skipping headers, clamped at both ends", async () => {
    const harness = setup();
    harness.create({ description: "first", createdAt: 1 });

    const closed = harness.create({ description: "closed one", createdAt: 2 });

    harness.finish(closed.id, NOW - 1_000);

    const { view, lines } = await harness.openList();

    expect(selectedRow(lines())).toContain("first");
    expect(lines().at(-2)).toBe(
      " esc to close · → to main session · ↑↓ to select · enter to view · x to stop · shift+x to stop all",
    );

    view.handleKey(key("down"));

    expect(selectedRow(lines())).toContain("closed one");
    expect(lines().at(-2)).toBe(
      " esc to close · → to main session · ↑↓ to select · enter to view · x to clear · shift+x to stop all",
    );

    view.handleKey(key("down"));

    expect(selectedRow(lines())).toContain("closed one");

    view.handleKey(key("up"));
    view.handleKey(key("up"));

    expect(selectedRow(lines())).toContain("first");
  });

  it("stops the selected agent with x and closes it with a second x", async () => {
    const harness = setup();
    const [record] = await harness.spawn(1);
    const { view, lines } = await harness.openList();

    expect(lines().at(-2)).toContain("x to stop");

    view.handleKey(char("x"));
    await flushMicrotasks();

    expect(harness.registry.get(record?.id ?? "")?.state).toBe("grace");
    expect(harness.runtime.child(record?.id ?? "").aborted).toBe(true);
    expect(lines().at(-2)).toContain("x to close now");

    view.handleKey(char("x"));
    await flushMicrotasks();

    expect(harness.registry.get(record?.id ?? "")?.state).toBe("stopped");
  });

  it("stops the running and queued agents, leaves a grace agent and clears the prompt on the second X within 3 s", async () => {
    const harness = setup();
    const running = harness.create({ description: "running" });
    const queued = harness.create({ description: "queued", state: "queued" });
    const grace = harness.create({ description: "grace", state: "grace" });
    const stop = vi.fn(async (id: string) => {
      const record = harness.registry.get(id);

      if (record?.state === "queued") {
        harness.registry.close(id, { state: "stopped" });
      } else {
        harness.registry.update(id, { state: "grace" });
      }

      return true;
    });

    harness.services.provide("runner", {
      startBatch: () => {
        throw new Error("not started in this test");
      },
      stop,
      route: async () => ({ ok: true, delivery: "steer" }),
      abort: async () => {},
    });

    const { view, lines } = await harness.openList();

    view.handleKey(char("X"));

    expect(lines().at(-3)).toBe(" Press shift+x again to stop all agents");

    vi.advanceTimersByTime(2_000);
    view.handleKey(char("X"));
    await flushMicrotasks();

    expect(stop.mock.calls.map(([id]) => id).sort()).toEqual([running.id, queued.id].sort());
    expect(harness.registry.get(running.id)?.state).toBe("grace");
    expect(harness.registry.get(queued.id)?.state).toBe("stopped");
    expect(harness.registry.get(grace.id)?.state).toBe("grace");
    expect(lines()).not.toContain(" Press shift+x again to stop all agents");
  });

  it("stops the selected agent with the x key in a Cyrillic layout", async () => {
    const harness = setup();
    const [record] = await harness.spawn(1);
    const { view } = await harness.openList();

    view.handleKey(typed("ч"));
    await flushMicrotasks();

    expect(harness.registry.get(record?.id ?? "")?.state).toBe("grace");
    expect(harness.runtime.child(record?.id ?? "").aborted).toBe(true);
  });

  it("drops the confirmation after 3 s or on any other key", async () => {
    const harness = setup();
    const records = [harness.create({ description: "one", createdAt: 1 }), harness.create({ createdAt: 2 })];
    const states = () => records.map((record) => harness.registry.get(record.id)?.state);
    const { view, state, lines } = await harness.openList();
    const feedback = " Press shift+x again to stop all agents";

    view.handleKey(char("X"));
    vi.advanceTimersByTime(3_001);

    expect(lines()).not.toContain(feedback);

    view.handleKey(char("X"));

    expect(lines()).toContain(feedback);
    expect(states()).toEqual(["running", "running"]);

    view.handleKey(key("down"));

    expect(lines()).not.toContain(feedback);
    expect(selectedRow(lines())).toContain("look around");
    expect(states()).toEqual(["running", "running"]);

    view.handleKey(char("X"));
    view.handleKey(key("escape"));
    await flushMicrotasks();

    expect(lines()).not.toContain(feedback);
    expect(states()).toEqual(["running", "running"]);
    expect(state.closed).toBe(true);
  });

  it("clears a closed row with x, selects the next row, and keeps it cleared after reopening /agents", async () => {
    const harness = setup();
    const first = harness.create({ description: "first done", createdAt: 1 });
    const second = harness.create({ description: "second done", createdAt: 2 });

    harness.finish(first.id, NOW - 1_000);
    harness.finish(second.id, NOW - 2_000);

    const { view, lines } = await harness.openList();

    expect(selectedRow(lines())).toContain("first done");

    view.handleKey(char("x"));

    expect(lines().join("\n")).not.toContain("first done");
    expect(selectedRow(lines())).toContain("second done");

    const reopened = await harness.openList();

    expect(reopened.lines().join("\n")).not.toContain("first done");
    expect(reopened.lines().join("\n")).toContain("second done");
  });

  it("refreshes when an agent changes", async () => {
    const harness = setup();
    const { lines } = await harness.openList();

    expect(lines()).toContain(" No running agents");

    harness.create({ description: "late arrival" });
    vi.advanceTimersByTime(0);
    await flushMicrotasks();

    expect(lines().join("\n")).toContain("late arrival");
  });

  it("completes /agents with the listed ids only", async () => {
    const harness = setup();
    const open = harness.create({ description: "open" });
    const older = harness.create({ description: "older" });
    const cleared = harness.create({ description: "cleared", createdAt: -1 });

    harness.finish(older.id, NOW - 60_000);
    harness.finish(cleared.id, NOW - 1_000);

    const { view } = await harness.openList();

    view.handleKey(key("down"));
    view.handleKey(char("x"));

    const command = harness.host.commands.get("agents");
    const ids = [open.id, older.id, cleared.id];
    const items = (command?.complete?.("") ?? []).filter((item) => ids.includes(item.value));

    expect(items.map((item) => item.value)).toEqual([open.id, older.id]);
    expect(items[0]?.label).toBe(`${open.id} · running · open`);
  });
});
