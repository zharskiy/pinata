import { describe, expect, it, vi } from "vitest";
import { keepSessionWrites, withSessionFolderRetry, writeToSession } from "../runtime/session-write.ts";

vi.mock("node:fs", async (original) => ({
  ...(await original<typeof import("node:fs")>()),
  statSync: () => {
    throw Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
  },
}));

const failure = (code: string) => Object.assign(new Error(code), { code });

const fakeClock = () => {
  const clock = {
    time: 0,
    now: () => clock.time,
    pause: (ms: number) => {
      clock.time += ms;
    },
  };

  return clock;
};

const fakeManager = (file: string) => {
  const manager = {
    attempts: 0,
    failing: true,
    saved: [] as string[],
    getSessionFile: () => file,
    _persist(entry: string) {
      manager.attempts += 1;

      if (manager.failing) {
        throw failure("ENOENT");
      }

      manager.saved.push(entry);
    },
  };

  return manager;
};

describe("session writes", () => {
  it("takes a session folder whose check fails as unreachable after a missing-file error", () => {
    const warnings: string[] = [];
    const failing = () => {
      throw failure("ENOENT");
    };

    expect(writeToSession(failing, "/stale-share/s1.jsonl", (text) => warnings.push(text))).toBe(false);
    expect(warnings).toEqual([
      "The session folder /stale-share could not be reached, so entries written while it is unreachable are lost. If this keeps happening, exit and start pi again.",
    ]);
  });

  it("warns once about a folder while too-many-files errors repeat", () => {
    const warnings: string[] = [];
    const crowded = () => {
      throw failure("EMFILE");
    };

    expect(writeToSession(crowded, "/crowded/s1.jsonl", (text) => warnings.push(text))).toBe(false);
    expect(writeToSession(crowded, "/crowded/s1.jsonl", (text) => warnings.push(text))).toBe(false);
    expect(warnings).toHaveLength(1);
  });

  it("warns again about a folder that failed after a write to it succeeded", () => {
    const warnings: string[] = [];
    const warn = (text: string) => warnings.push(text);
    const crowded = () => {
      throw failure("EMFILE");
    };

    writeToSession(crowded, "/flaky/s1.jsonl", warn);

    writeToSession(() => undefined, "/flaky/s1.jsonl", warn);

    writeToSession(crowded, "/flaky/s1.jsonl", warn);

    expect(warnings).toHaveLength(2);
  });

  it("warns again after a kept manager's write to the folder succeeded", () => {
    const warnings: string[] = [];
    const warn = (text: string) => warnings.push(text);
    const crowded = () => {
      throw failure("EMFILE");
    };
    const manager = fakeManager("/healed/s1.jsonl");

    manager.failing = false;

    keepSessionWrites(manager, fakeClock());

    writeToSession(crowded, "/healed/s1.jsonl", warn);

    manager._persist("entry");

    writeToSession(crowded, "/healed/s1.jsonl", warn);

    expect(warnings).toHaveLength(2);
  });

  it("retries a kept manager's write for two seconds, then fails at once until a write succeeds", () => {
    const clock = fakeClock();
    const manager = fakeManager("/outage/s1.jsonl");

    keepSessionWrites(manager, clock);

    keepSessionWrites(manager, clock);

    expect(() => manager._persist("first")).toThrow("ENOENT");
    expect(clock.time).toBe(2000);
    expect(manager.attempts).toBeGreaterThan(1);

    manager.attempts = 0;

    expect(() => manager._persist("second")).toThrow("ENOENT");
    expect(manager.attempts).toBe(1);

    manager.failing = false;

    manager._persist("third");

    expect(manager.saved).toEqual(["third"]);
  });

  it("spends one outage budget across every session folder write in the process", () => {
    const clock = fakeClock();
    const main = fakeManager("/shared/main.jsonl");
    const child = fakeManager("/shared/child.jsonl");
    const manifest = { attempts: 0 };
    const writeManifest = withSessionFolderRetry(() => {
      manifest.attempts += 1;

      throw failure("EMFILE");
    }, clock);

    keepSessionWrites(main, clock);

    keepSessionWrites(child, clock);

    expect(() => main._persist("main")).toThrow("ENOENT");
    expect(() => child._persist("child")).toThrow("ENOENT");
    expect(() => writeManifest()).toThrow("EMFILE");
    expect(clock.time).toBe(2000);
    expect([child.attempts, manifest.attempts]).toEqual([1, 1]);

    child.failing = false;

    child._persist("child again");

    main.attempts = 0;

    expect(() => main._persist("main again")).toThrow("ENOENT");
    expect(clock.time).toBe(4000);
    expect(main.attempts).toBeGreaterThan(1);

    main.failing = false;

    main._persist("main last");
  });
});
