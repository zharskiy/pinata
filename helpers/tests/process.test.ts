import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { isProcessAlive, onSignals, signalExitCode } from "../index.ts";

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

describe("onSignals", () => {
  it("tells the listener which signal came until the returned function removes every listener", () => {
    const source = new EventEmitter();
    const received: NodeJS.Signals[] = [];
    const off = onSignals(source, ["SIGTERM", "SIGHUP"], (signal) => received.push(signal));

    source.emit("SIGHUP");

    source.emit("SIGTERM");

    off();

    source.emit("SIGTERM");

    expect(received).toEqual(["SIGHUP", "SIGTERM"]);
    expect([source.listenerCount("SIGTERM"), source.listenerCount("SIGHUP")]).toEqual([0, 0]);
  });
});
