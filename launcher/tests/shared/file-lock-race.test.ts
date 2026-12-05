import { spawn } from "node:child_process";
import { stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { bootTime, sha256Hex, shortHash, withFileLock } from "../../shared/index.ts";
import { tempDir } from "../support/temp-dir.ts";

const script = await vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");

  return {
    actor: new AsyncLocalStorage<string>(),
    lock: "",
    reached: new Set<string>(),
    waiters: [] as (() => void)[],
    hooks: new Map<string, () => Promise<void>>(),
  };
});

const reach = (event: string) => {
  script.reached.add(event);

  script.waiters.splice(0).forEach((wake) => {
    wake();
  });
};

const FALLBACK_MS = 500;

const awaitEvent = (event: string) =>
  new Promise<void>((resolve) => {
    const check = () => {
      if (script.reached.has(event)) {
        resolve();

        return;
      }

      script.waiters.push(check);
    };

    setTimeout(resolve, FALLBACK_MS);

    check();
  });

const kindOf = (path: unknown) => {
  if (typeof path !== "string" || /\.(?:draft|stale)\./.test(path)) {
    return "other";
  }

  if (path === script.lock) {
    return "lock";
  }

  return path.startsWith(`${script.lock}.takeover`) ? "guard" : "other";
};

const runHook = async (step: string) => {
  const event = `${script.actor.getStore()}:${step}`;
  const hook = script.hooks.get(event);

  script.hooks.delete(event);

  reach(event);

  await hook?.();
};

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();

  return {
    ...actual,
    rename: async (...args: Parameters<typeof actual.rename>) => {
      const kind = kindOf(args[0]);

      if (kind === "other") {
        return actual.rename(...args);
      }

      await runHook(`rename ${kind}`);

      await actual.rename(...args);

      await runHook(`renamed ${kind}`);
    },
    link: async (...args: Parameters<typeof actual.link>) => {
      const kind = kindOf(args[1]);

      if (kind === "other") {
        return actual.link(...args);
      }

      const step = String(args[0]).includes(".stale.") ? "restore" : "create";

      await runHook(`${step} ${kind}`);

      await actual.link(...args);

      reach(`${script.actor.getStore()}:created ${kind}`);
    },
  };
});

const state = { dir: "" };

beforeEach(() => {
  state.dir = tempDir("lock-race");

  script.reached.clear();

  script.hooks.clear();
});

const deadPid = async () => {
  const child = spawn(process.execPath, ["-e", ""]);

  await new Promise((resolve) => child.once("exit", resolve));

  return child.pid ?? 0;
};

const writeDeadHolder = async (path: string, nonce: string) => {
  const text = `${await deadPid()} ${bootTime()} Mon-Nov-9-00:00:00-2026 ${nonce}`;

  await writeFile(path, text);

  return `${(await stat(path)).ino}:${text}`;
};

const guardOf = (path: string, mark: string) => `${path}.takeover.${shortHash(sha256Hex(mark))}`;

const occupancy = { now: 0, most: 0 };

const contend = (name: string, other: string) =>
  script.actor.run(name, () =>
    withFileLock(
      script.lock,
      async () => {
        occupancy.now += 1;

        occupancy.most = Math.max(occupancy.most, occupancy.now);

        reach(`${name}:in`);

        await awaitEvent(`${other}:in`);

        occupancy.now -= 1;
      },
      { timeoutMs: 5000, retryMs: 5 },
    ).then(
      () => name,
      () => `${name} gave up`,
    ),
  );

describe("takers of a dead lock whose takeover guard a crashed taker left behind", () => {
  it("never let two processes hold the lock, however their steps interleave", async () => {
    script.lock = join(state.dir, "vm.lock");

    const stale = await writeDeadHolder(script.lock, "00000000000000d0");

    await writeDeadHolder(`${script.lock}.takeover`, "00000000000000e0");

    await writeDeadHolder(guardOf(script.lock, stale), "00000000000000e1");

    script.hooks.set("A:rename guard", () => awaitEvent("B:rename guard"));
    script.hooks.set("B:rename guard", () => awaitEvent("A:created guard"));
    script.hooks.set("B:restore guard", () => awaitEvent("C:created guard"));
    script.hooks.set("A:rename lock", () => awaitEvent("C:rename lock"));
    script.hooks.set("C:rename lock", () => awaitEvent("A:in"));
    script.hooks.set("C:restore lock", () => awaitEvent("B:in"));

    const late = awaitEvent("B:renamed guard").then(() => contend("C", "A"));

    const entered = await Promise.all([contend("A", "B"), contend("B", "A"), late]);

    expect(occupancy.most).toBe(1);
    expect(entered).toEqual(["A", "B", "C"]);
  }, 30_000);
});
