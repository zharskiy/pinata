import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { bootTime, withFileLock } from "../../shared/index.ts";
import { tempDir } from "../support/temp-dir.ts";

const script = await vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");

  return {
    actor: new AsyncLocalStorage<string>(),
    lock: "",
    reached: new Set<string>(),
    waiters: [] as (() => void)[],
    hooks: new Map<string, () => Promise<void>>(),
    missed: [] as string[],
    moved: [] as string[],
  };
});

const reach = (event: string) => {
  script.reached.add(event);

  script.waiters.splice(0).forEach((wake) => {
    wake();
  });
};

const LONGEST_WAIT_MS = 3000;

const awaitEvent = (event: string) =>
  new Promise<void>((resolve) => {
    const check = () => {
      if (script.reached.has(event)) {
        resolve();

        return;
      }

      script.waiters.push(check);
    };

    setTimeout(() => {
      if (!script.reached.has(event)) {
        script.missed.push(event);
      }

      resolve();
    }, LONGEST_WAIT_MS);

    check();
  });

const kindOf = (path: unknown) => {
  if (typeof path !== "string" || !path.startsWith(script.lock)) {
    return undefined;
  }

  const tail = path.slice(script.lock.length);

  if (tail === "") {
    return "lock";
  }

  return /^(?:\.takeover)+$/.test(tail) ? `g${tail.length / ".takeover".length}` : undefined;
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
    open: async (...args: Parameters<typeof actual.open>) => {
      const kind = kindOf(args[0]);
      const handle = await actual.open(...args);

      if (kind !== undefined) {
        await runHook(`read ${kind}`);
      }

      return handle;
    },
    rename: async (...args: Parameters<typeof actual.rename>) => {
      const kind = kindOf(args[0]);

      if (kind === undefined) {
        return actual.rename(...args);
      }

      await runHook(`rename ${kind}`);

      await actual.rename(...args);

      script.moved.push(await actual.readFile(args[1], "utf8"));
    },
    link: async (...args: Parameters<typeof actual.link>) => {
      const kind = kindOf(args[1]);

      await actual.link(...args);

      if (kind !== undefined) {
        await runHook(`created ${kind}`);
      }
    },
  };
});

const state = { dir: "" };

const seeded: string[] = [];

beforeEach(() => {
  state.dir = tempDir("lock-race");

  script.lock = join(state.dir, "vm.lock");

  script.reached.clear();

  script.hooks.clear();

  script.missed.length = 0;

  script.moved.length = 0;

  seeded.length = 0;
});

const deadPid = async () => {
  const child = spawn(process.execPath, ["-e", ""]);

  await new Promise((resolve) => child.once("exit", resolve));

  return child.pid ?? 0;
};

const writeDeadHolder = async (path: string) => {
  const text = `${await deadPid()} ${bootTime()} Mon-Nov-9-00:00:00-2026 ${randomBytes(8).toString("hex")}`;

  seeded.push(text);

  await writeFile(path, text);
};

const contend = (name: string) =>
  script.actor.run(name, () =>
    withFileLock(script.lock, async () => name, { timeoutMs: 5000, retryMs: 5 }).catch(
      () => `${name} gave up`,
    ),
  );

const expectScriptPlayedOut = () => {
  expect(script.missed).toEqual([]);
  expect([...script.hooks.keys()]).toEqual([]);
  expect(script.moved.filter((text) => !seeded.includes(text))).toEqual([]);
};

describe("takers of a dead lock whose takeover guard a crashed taker left behind", () => {
  it("never move the guard another taker created after both saw the dead one", async () => {
    await writeDeadHolder(script.lock);

    await writeDeadHolder(`${script.lock}.takeover`);

    script.hooks.set("A:read g1", () => awaitEvent("B:read g1"));
    script.hooks.set("B:read g1", () => awaitEvent("A:created g1"));
    script.hooks.set("A:created g1", () => awaitEvent("B:created g2"));

    expect(await Promise.all([contend("A"), contend("B")])).toEqual(["A", "B"]);

    expectScriptPlayedOut();
  }, 30_000);

  it("never move a live guard when crashed takers left the guard and the guard's own guard", async () => {
    await writeDeadHolder(script.lock);

    await writeDeadHolder(`${script.lock}.takeover`);

    await writeDeadHolder(`${script.lock}.takeover.takeover`);

    script.hooks.set("A:read g2", () => awaitEvent("B:read g2"));
    script.hooks.set("B:read g2", () => awaitEvent("A:created g2"));
    script.hooks.set("A:created g2", () => awaitEvent("B:created g3"));

    expect(await Promise.all([contend("A"), contend("B")])).toEqual(["A", "B"]);

    expectScriptPlayedOut();
  }, 30_000);
});

describe("a dead holder's lock that cannot be moved aside", () => {
  it("is retried after each delay until the timeout, which names the lock to delete", async () => {
    await writeDeadHolder(script.lock);

    const attempts = { left: 1000 };

    const refuse = async () => {
      attempts.left -= 1;

      script.hooks.set("R:rename lock", refuse);

      if (attempts.left > 0) {
        throw Object.assign(new Error("operation not permitted"), { code: "EPERM" });
      }
    };

    script.hooks.set("R:rename lock", refuse);

    const problem = await script.actor
      .run("R", () => withFileLock(script.lock, async () => "taken", { timeoutMs: 200, retryMs: 20 }))
      .catch((error: Error) => error);

    script.hooks.clear();

    expect(problem).toMatchObject({
      message: expect.stringContaining(`${script.lock}: lock is held by another process`),
      hint: `delete ${script.lock} if no other pinata command is running, and run the command again`,
    });
    expect(1000 - attempts.left).toBeLessThan(20);
    expect(await readFile(script.lock, "utf8")).toBe(seeded.at(-1));
  });
});
