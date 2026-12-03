import { describe, expect, it } from "vitest";
import { isProcessAlive } from "../index.ts";

describe("isProcessAlive", () => {
  it("sees this process and not a pid that no process holds", () => {
    expect(isProcessAlive(process.pid)).toBe(true);
    expect(isProcessAlive(2 ** 22 + 1)).toBe(false);
  });
});
