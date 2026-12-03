import { describe, expect, it } from "vitest";
import { formatDuration } from "../index.ts";

describe("formatDuration", () => {
  it("counts whole seconds, then minutes with padded seconds, then hours with padded minutes", () => {
    expect(formatDuration(0)).toBe("0s");
    expect(formatDuration(999)).toBe("0s");
    expect(formatDuration(3_000)).toBe("3s");
    expect(formatDuration(62_000)).toBe("1m 02s");
    expect(formatDuration(75_000)).toBe("1m 15s");
    expect(formatDuration(3_600_000)).toBe("1h 00m");
    expect(formatDuration(3_720_000)).toBe("1h 02m");
  });

  it("shows a negative duration as zero and one that is not a finite number as empty", () => {
    expect(formatDuration(-5)).toBe("0s");
    expect([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY].map(formatDuration)).toEqual([
      "",
      "",
      "",
    ]);
  });
});
