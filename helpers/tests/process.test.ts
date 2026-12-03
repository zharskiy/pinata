import { describe, expect, it } from "vitest";
import { isProcessAlive, signalExitCode } from "../index.ts";

describe("isProcessAlive", () => {
  it("sees this process and not a pid that no process holds", () => {
    expect(isProcessAlive(process.pid)).toBe(true);
    expect(isProcessAlive(2 ** 22 + 1)).toBe(false);
  });
});

describe("signalExitCode", () => {
  it("is 128 plus the signal number, as a shell reports it", () => {
    expect(signalExitCode("SIGINT")).toBe(130);
    expect(signalExitCode("SIGTERM")).toBe(143);
  });
});
