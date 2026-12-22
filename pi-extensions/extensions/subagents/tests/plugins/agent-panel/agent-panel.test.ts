import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ThemeLike } from "../../../../../platform/pi-adapter/index.ts";
import { char, plainTheme } from "../../../../../test/framework/index.ts";
import { typed } from "../../../../../test/framework/pi/index.ts";
import { agentPanelPlugin } from "../../../api/plugins/agent-panel.ts";
import { agentRegistryPlugin } from "../../../api/plugins/agent-registry.ts";
import type { AgentRunner, NewAgent, ServiceMap } from "../../../core/model/agent-record.ts";
import type { Plugin } from "../../../core/model/plugin.ts";
import type { Settings } from "../../../core/model/settings.ts";
import { newAgentInput } from "../../support/agent-records.ts";
import { selectedRow } from "../../support/overlay-rows.ts";
import { createHarness } from "../../support/subagents-harness.ts";

const WIDGET = "pi-subagents-agents";

const HINT = " esc to deselect · enter to view · x to stop";

const HINT_MORE = (hidden: number) => `${HINT} · ${hidden} more, ← to list agents`;

const stubPlugin = <K extends keyof ServiceMap>(id: string, key: K, value: ServiceMap[K]): Plugin => ({
  id,
  enable: ({ services }) => {
    services.provide(key, value);
  },
});

const stubs = () => {
  const open = vi.fn(async () => {});
  const stop = vi.fn(async () => true);
  const runner = { stop, route: vi.fn(), abort: vi.fn() } as unknown as AgentRunner;

  return {
    open,
    stop,
    plugins: [stubPlugin("agent-view", "agentView", { open }), stubPlugin("run-agent", "runner", runner)],
  };
};

const setup = (options: { services?: boolean; settings?: Partial<Settings> } = {}) => {
  const stub = stubs();
  const plugins = options.services === false ? [] : stub.plugins;
  const harness = createHarness([agentRegistryPlugin, ...plugins, agentPanelPlugin], {
    overrides: options.settings,
  });
  const registry = harness.services.require("registry");
  const { host } = harness;

  const newAgent = (patch: Partial<NewAgent> = {}) =>
    registry.create(newAgentInput(join(harness.root, "agents"), patch));

  const running = (id: string) => registry.update(id, { state: "running", startedAt: Date.now() });
  const widget = () => host.widgets.get(WIDGET);
  const lines = (width = 80, theme: ThemeLike = plainTheme) => widget()?.(width, theme) ?? [];
  const key = (name: "up" | "down" | "left" | "right" | "enter" | "escape" | "tab") =>
    host.pressEditorKey({ name });
  const type = (value: string) => host.pressEditorKey(char(value));

  return { ...harness, ...stub, registry, newAgent, running, widget, lines, key, type };
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  vi.setSystemTime(1_000_000);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("agent panel", () => {
  it("draws the running rows, the key hints and the hidden count as one table", () => {
    const panel = setup();
    const scout = panel.newAgent({ agent: "scout", description: "Map the auth module" });
    const worker = panel.newAgent({ agent: "worker", description: "Fix the login redirect" });

    panel.registry.update(scout.id, { state: "running", startedAt: 1_000_000 - 65_000, turns: 1 });
    panel.registry.update(scout.id, { toolCalls: 4, tokens: 12_300 });
    panel.registry.update(worker.id, { state: "running", startedAt: 1_000_000 - 123_000, turns: 1 });
    panel.registry.update(worker.id, { toolCalls: 18, tokens: 30_100 });
    Array.from({ length: 6 }, () => panel.running(panel.newAgent().id));
    panel.host.pressEmptyDown();
    panel.key("down");

    expect(panel.lines().slice(0, 2)).toEqual([
      "   ⠋ scout     Map the auth module     Elapsed 1m 5s · 4 calls · 12.3k tokens",
      " › ⠋ worker    Fix the login redirect  Elapsed 2m 3s · 18 calls · 30.1k tokens",
    ]);
    expect(panel.lines().slice(-2)).toEqual([HINT_MORE(3), ""]);
  });

  it("down on an empty editor selects the first row and installs a capture", () => {
    const panel = setup();

    panel.newAgent();
    panel.host.pressEmptyDown();

    const lines = panel.lines();

    expect(selectedRow(lines)).toBe(lines[0]);
    expect(panel.host.editorCapture).toBeDefined();
  });

  it("down with no rows does nothing", () => {
    const panel = setup();

    panel.host.pressEmptyDown();

    expect(panel.host.editorCapture).toBeUndefined();
    expect(panel.widget()).toBeUndefined();
  });

  it("enter opens the agent view from the panel and deselects", () => {
    const panel = setup();
    const record = panel.newAgent();

    panel.host.pressEmptyDown();

    expect(panel.key("enter")).toBe("consumed");
    expect(panel.open).toHaveBeenCalledWith(record.id);
    expect(selectedRow(panel.lines())).toBeUndefined();
    expect(panel.host.editorCapture).toBeUndefined();
  });

  it("x stops a running agent through the runner and clears a done row for good", () => {
    const panel = setup();
    const record = panel.newAgent();

    panel.running(record.id);
    panel.host.pressEmptyDown();

    expect(panel.type("x")).toBe("consumed");
    expect(panel.stop).toHaveBeenCalledWith(record.id);

    panel.registry.close(record.id, { state: "done" });

    expect(panel.type("x")).toBe("consumed");
    expect(panel.widget()).toBeUndefined();

    vi.advanceTimersByTime(1);

    expect(panel.widget()).toBeUndefined();
    expect(panel.host.editorCapture).toBeUndefined();
  });

  it("stops a running agent with the x key in a Cyrillic layout", () => {
    const panel = setup();
    const record = panel.newAgent();

    panel.running(record.id);
    panel.host.pressEmptyDown();

    expect(panel.host.pressEditorKey(typed("ч"))).toBe("consumed");
    expect(panel.stop).toHaveBeenCalledWith(record.id);
  });

  it("releases the capture when the selected row lingered out before the next tick", () => {
    const panel = setup();
    const record = panel.newAgent({ description: "finished" });

    panel.registry.close(record.id, { state: "done" });
    panel.host.pressEmptyDown();
    vi.setSystemTime(Date.now() + 10_000);

    expect(panel.key("down")).toBe("release");
    expect(panel.host.editorCapture).toBeUndefined();
  });

  it("reports a rejected stop", async () => {
    const panel = setup();
    const record = panel.newAgent();

    panel.stop.mockRejectedValueOnce(new Error("runner gone"));
    panel.running(record.id);
    panel.host.pressEmptyDown();
    panel.type("x");
    await vi.advanceTimersByTimeAsync(0);

    expect(panel.host.notices).toContainEqual({
      message: "pi-subagents: stop failed: runner gone",
      level: "warning",
    });
  });

  it("a released key clears the selection and reaches the editor", () => {
    const panel = setup();

    panel.newAgent();
    panel.host.pressEmptyDown();

    expect(panel.type("a")).toBe("release");

    const lines = panel.lines();

    expect(selectedRow(lines)).toBeUndefined();
    expect(lines).not.toContain(HINT);
    expect(panel.host.editorCapture).toBeUndefined();
  });

  it("esc deselects without reaching the editor", () => {
    const panel = setup();

    panel.newAgent();
    panel.host.pressEmptyDown();

    expect(panel.key("escape")).toBe("consumed");
    expect(selectedRow(panel.lines())).toBeUndefined();
  });

  it("deselects and releases the capture when the selected row leaves", () => {
    const panel = setup();
    const first = panel.newAgent({ description: "first" });

    panel.running(first.id);
    panel.registry.close(first.id, { state: "done" });
    panel.host.pressEmptyDown();
    panel.running(panel.newAgent({ description: "second" }).id);

    expect(selectedRow(panel.lines())).toContain("first");

    vi.advanceTimersByTime(10_001);

    expect(panel.host.editorCapture).toBeUndefined();
    expect(selectedRow(panel.lines())).toBeUndefined();
    expect(panel.lines().join("\n")).toContain("second");
  });

  it("keeps every line within a narrow width", () => {
    const panel = setup();

    Array.from({ length: 7 }, () => panel.running(panel.newAgent().id));
    panel.host.pressEmptyDown();

    panel.lines(30).forEach((line) => {
      expect(plainTheme.width(line)).toBeLessThanOrEqual(30);
    });
  });

  it("keeps enter and x working without agent-view and run-agent", () => {
    const panel = setup({ services: false });
    const run = panel.newAgent({ description: "busy" });
    const done = panel.newAgent({ description: "finished" });

    panel.running(run.id);
    panel.registry.close(done.id, { state: "done" });
    panel.host.pressEmptyDown();

    expect(panel.key("enter")).toBe("consumed");

    panel.host.pressEmptyDown();

    expect(panel.type("x")).toBe("consumed");
    expect(panel.registry.get(run.id)?.state).toBe("running");

    panel.key("down");
    panel.type("x");

    expect(panel.lines().join("\n")).not.toContain("finished");
  });

  it("removes the widget and the capture on disable", async () => {
    const panel = setup();
    const record = panel.newAgent();

    panel.running(record.id);
    panel.host.pressEmptyDown();
    await panel.manager.disableAll();

    expect(panel.widget()).toBeUndefined();
    expect(panel.host.editorCapture).toBeUndefined();
  });
});

describe("agents hint status", () => {
  const hint = (panel: ReturnType<typeof setup>) => panel.host.statuses.get("hint:subagents");

  it("is set while the panel shows no rows and unset while it lists any", () => {
    const panel = setup();

    expect(hint(panel)).toBe("<dim>← <muted>to list agents");

    const record = panel.newAgent();

    panel.running(record.id);

    expect(hint(panel)).toBeUndefined();

    panel.registry.close(record.id, { state: "done" });

    expect(hint(panel)).toBeUndefined();

    vi.advanceTimersByTime(9_999);

    expect(hint(panel)).toBeUndefined();

    vi.advanceTimersByTime(1_002);

    expect(hint(panel)).toBe("<dim>← <muted>to list agents");
  });
});
