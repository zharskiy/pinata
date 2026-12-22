import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { timerSlot } from "../index.ts";

describe("timerSlot", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps one pending run, replacing it when armed again", () => {
    const slot = timerSlot({ unref: false });
    const runs: string[] = [];

    slot.arm(() => runs.push("first"), 100);
    slot.arm(() => runs.push("second"), 100);

    expect(slot.armed()).toBe(true);

    vi.advanceTimersByTime(100);

    expect(runs).toEqual(["second"]);
  });

  it("drops the pending run when cleared", () => {
    const slot = timerSlot({ unref: true });
    const runs: string[] = [];

    slot.arm(() => runs.push("cleared"), 100);
    slot.clear();
    vi.advanceTimersByTime(100);

    expect(runs).toEqual([]);
    expect(slot.armed()).toBe(false);
  });
});
