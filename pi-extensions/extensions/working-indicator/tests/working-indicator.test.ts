import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RunMode } from "../../../platform/pi-adapter/index.ts";
import { createFakeHost } from "../../../test/framework/index.ts";
import { createWorkingIndicator } from "../api/plugin.ts";
import { TICK_MS, VERB_MS } from "../core/indicator-state.ts";
import { VERBS } from "../ui/indicator-text.ts";

const setup = (mode: RunMode = "tui") => {
  const host = createFakeHost({ mode });

  createWorkingIndicator(host);
  host.start();

  return host;
};

const HINT = "<dim> (<app.interrupt> to interrupt)";

const message = (activity: string, elapsed?: string) => `${activity}${elapsed ? ` · ${elapsed}` : ""}${HINT}`;

const pickIndex = (index: number) => {
  vi.spyOn(Math, "random").mockReturnValue(index / VERBS.length);
};

const WAITING = `${VERBS[0]}`;

describe("working indicator", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    pickIndex(0);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("shows the elapsed time from one second on", () => {
    const host = setup();

    host.agentStart();
    vi.advanceTimersByTime(TICK_MS - 1);

    expect(host.workingMessages).toEqual([message(WAITING)]);

    vi.advanceTimersByTime(1);

    expect(host.workingMessages.at(-1)).toBe(message(WAITING, "1s"));
  });

  it("keeps the verb between rotations and picks a new one every VERB_MS", () => {
    const host = setup();

    host.agentStart();
    pickIndex(1);
    vi.advanceTimersByTime(VERB_MS - TICK_MS);

    expect(host.workingMessages.at(-1)).toBe(message(WAITING, "7s"));

    host.setPhase("thinking");
    host.setPhase("waiting");

    expect(host.workingMessages.at(-1)).toBe(message(WAITING, "7s"));

    vi.advanceTimersByTime(TICK_MS);

    expect(host.workingMessages.at(-1)).toBe(message(`${VERBS[1]}`, "8s"));

    pickIndex(2);
    vi.advanceTimersByTime(VERB_MS - TICK_MS);

    expect(host.workingMessages.at(-1)).toBe(message(`${VERBS[1]}`, "15s"));

    vi.advanceTimersByTime(TICK_MS);

    expect(host.workingMessages.at(-1)).toBe(message(`${VERBS[2]}`, "16s"));
  });

  it("nothing outside tui", () => {
    const host = setup("print");

    host.agentStart();
    host.setPhase("writing");
    host.setPhase("tool");
    vi.advanceTimersByTime(TICK_MS * 3);

    expect(host.workingMessages).toEqual([]);
    expect(host.workingVisibility).toEqual([]);
  });

  it("hides while the assistant writes text and shows again when a tool starts", () => {
    const host = setup();

    host.agentStart();
    host.setPhase("writing");

    expect(host.workingVisibility).toEqual([false]);

    host.setPhase("tool");

    expect(host.workingVisibility).toEqual([false, true]);
    expect(host.workingMessages.at(-1)).toBe(message(WAITING));
  });

  it("restores the row flag and clears the message on settle", () => {
    const host = setup();

    host.agentStart();
    host.setPhase("writing");
    host.settle();

    const written = host.workingMessages.length;

    vi.advanceTimersByTime(TICK_MS * 3);

    expect(host.workingVisibility).toEqual([false, true]);
    expect(host.workingMessages.at(-1)).toBeUndefined();
    expect(host.workingMessages).toHaveLength(written);
  });
});
