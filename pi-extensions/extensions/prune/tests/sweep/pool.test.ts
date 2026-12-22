import { setTimeout as pause } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import { pooled } from "../../core/sweep/pool.ts";

const later = <T>(value: T, ms: number) => pause(ms).then(() => value);

describe("pooled", () => {
  it("keeps source order with out-of-order completion", async () => {
    expect(await pooled([3, 1, 2, 0], (ms) => later(ms, ms), 4)).toEqual([3, 1, 2, 0]);
  });

  it("never runs more than the limit at once", async () => {
    const counts = { running: 0, most: 0 };

    await pooled(
      Array.from({ length: 20 }, (_, index) => index),
      async (index) => {
        counts.running += 1;
        counts.most = Math.max(counts.most, counts.running);
        await pause(index % 4);
        counts.running -= 1;
      },
      3,
    );

    expect(counts.most).toBe(3);
  });

  it("handles more items than workers times a thousand without a stack overflow", async () => {
    const results = await pooled(
      Array.from({ length: 100_000 }, (_, index) => index),
      async (index) => index,
      4,
    );

    expect(results).toHaveLength(100_000);
    expect(results.at(-1)).toBe(99_999);
  });
});
