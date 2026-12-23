import { afterEach, describe, expect, it, vi } from "vitest";
import type { ViewComponent } from "../../../../../platform/pi-adapter/index.ts";
import { key } from "../../../../../test/framework/index.ts";
import {
  createOverlayApi,
  disposeOverlays,
  initPiRenderTheme,
  openLastOverlay,
} from "../../../../../test/framework/pi/index.ts";
import { agentDefinitionsPlugin } from "../../../api/plugins/agent-definitions.ts";
import { agentRegistryPlugin } from "../../../api/plugins/agent-registry.ts";
import { agentViewPlugin } from "../../../api/plugins/agent-view.ts";
import { newAgentInput } from "../../support/agent-records.ts";
import { selectedRow } from "../../support/overlay-rows.ts";
import { createHarness } from "../../support/subagents-harness.ts";

initPiRenderTheme();

afterEach(() => {
  disposeOverlays();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const setup = () => {
  const harness = createHarness([agentRegistryPlugin, agentDefinitionsPlugin, agentViewPlugin]);
  const registry = harness.services.require("registry");

  const create = (description: string, createdAt: number) => {
    const record = registry.create(newAgentInput(harness.root, { description }));

    registry.update(record.id, { state: "running", createdAt });

    return record;
  };

  const openLast = () => {
    const { view, state, lines } = openLastOverlay(harness.host, 40);

    return { overlay: view, state, lines };
  };

  return { ...harness, registry, create, openLast };
};

describe("agents overlay", () => {
  it("Enter swaps to the view in the same overlay and Esc returns to the list with the selection kept", async () => {
    const harness = setup();

    harness.create("first job", 1);

    const second = harness.create("second job", 2);

    void harness.host.runCommand("agents", "");

    const { overlay, state, lines } = harness.openLast();

    overlay.handleKey(key("down"));
    overlay.handleKey(key("enter"));

    expect(lines()[1]).toMatch(/^ \S explorer {2}second job$/);
    expect(lines()[3]?.endsWith(`id ${second.id}`)).toBe(true);
    expect(lines().at(-2)?.startsWith(" esc to go back")).toBe(true);
    expect(state.closed).toBe(false);
    expect(harness.host.overlays).toHaveLength(1);

    overlay.handleKey(key("escape"));

    expect(selectedRow(lines())).toContain("second job");
    expect(state.closed).toBe(false);

    overlay.handleKey(key("escape"));

    expect(state.closed).toBe(true);
  });

  it("drops the left hook on disable", async () => {
    const harness = setup();

    harness.create("first job", 1);
    await harness.manager.disableAll();

    expect(harness.host.pressEmptyLeft()).toBe(false);
  });

  it("/agents <id> opens the view and Esc closes the overlay", async () => {
    const harness = setup();
    const record = harness.create("job", 1);

    void harness.host.runCommand("agents", record.id);

    const { overlay, state, lines } = harness.openLast();

    expect(lines().at(-2)?.startsWith(" esc to close")).toBe(true);

    overlay.handleKey(key("escape"));

    expect(state.closed).toBe(true);
  });

  it("closes the view opened with a signal when the signal aborts", async () => {
    const harness = setup();
    const record = harness.create("job", 1);
    const cancel = new AbortController();

    const opened = harness.services.require("agentView").open(record.id, { signal: cancel.signal });
    const { state } = harness.openLast();

    expect(state.closed).toBe(false);

    cancel.abort();
    await opened;

    expect(state.closed).toBe(true);
  });

  it("only notifies for unknown agents and opens nothing", async () => {
    const harness = setup();

    await harness.host.runCommand("agents", "ghost-0000");

    expect(harness.host.overlays).toEqual([]);
    expect(harness.host.notices).toHaveLength(1);
    expect(harness.host.notices[0]?.message).toContain('unknown agent "ghost-0000"');
  });

  it("closes and disposes an open overlay when the session shuts down", async () => {
    vi.useFakeTimers();

    const harness = setup();

    harness.create("job", 1);

    const { api, state } = createOverlayApi({ rows: 40 });
    let overlay: ViewComponent | undefined;

    harness.host.ui.openOverlay = (factory) =>
      new Promise<void>((resolve) => {
        overlay = factory({
          ...api,
          close: () => {
            api.close();
            resolve();
          },
        });
      });

    let settled = false;
    const opened = harness.host.runCommand("agents", "").then(() => {
      settled = true;
    });

    overlay?.render(100);
    overlay?.handleKey(key("enter"));
    overlay?.render(100);

    expect(vi.getTimerCount()).toBeGreaterThan(0);

    harness.host.onSessionShutdown(() => harness.manager.disableAll());
    await harness.host.shutdown();

    expect(state.closed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);

    await opened;

    expect(settled).toBe(true);
  });
});
