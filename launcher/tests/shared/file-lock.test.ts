import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, readdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { beforeEach, describe, expect, it } from "vitest";
import { errorMessage } from "../../../helpers/index.ts";
import {
  bootTime,
  type LauncherError,
  processStart,
  sha256Hex,
  shortHash,
  withFileLock,
  withFileLockIfFree,
} from "../../shared/index.ts";
import { exists, tempDir } from "../support/temp-dir.ts";

const state = { dir: "" };

beforeEach(async () => {
  state.dir = tempDir("lock");
});

const lockError = (attempt: Promise<unknown>) =>
  attempt.then(
    () => undefined,
    (error: unknown) => errorMessage(error),
  );

const deadPid = async () => {
  const child = spawn(process.execPath, ["-e", ""]);

  await new Promise((resolve) => child.once("exit", resolve));

  return child.pid ?? 0;
};

const sleeper = () => spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"]);

const longAgo = () => new Date(Date.now() - 6 * 60 * 60 * 1000);

const startOf = async (pid: number | undefined) => (pid === undefined ? "" : await processStart(pid)) ?? "";

const ownerText = async (pid: number | undefined, boot = bootTime(), start?: string) =>
  `${pid} ${boot} ${start ?? (await startOf(pid))} 0123456789abcdef`;

const writeDeadOwner = async (path: string) => {
  const text = await ownerText(await deadPid(), bootTime(), "Mon-Nov-9-00:00:00-2026");

  await writeFile(path, text);

  return `${(await stat(path)).ino}:${text}`;
};

const guardOf = (path: string, mark: string) => `${path}.takeover.${shortHash(sha256Hex(mark))}`;

const spawned = async () => {
  const holder = sleeper();

  await once(holder, "spawn");

  return holder;
};

const SHARED = pathToFileURL(join(import.meta.dirname, "..", "..", "shared", "index.ts")).href;

const contender = (kind: string, lock: string, log: string) =>
  promisify(execFile)(process.execPath, [
    "--input-type=module",
    "-e",
    [
      `import { appendFile } from "node:fs/promises";`,
      `import { ${kind} } from ${JSON.stringify(SHARED)};`,
      "const [lock, log] = process.argv.slice(1);",
      "const pause = () => new Promise((resolve) => setTimeout(resolve, 15));",
      "const turn = () => " +
        `${kind}(lock, async () => { await appendFile(log, "in\\n"); await pause(); await appendFile(log, "out\\n"); }, { timeoutMs: 20000 });`,
      "await turn(); await turn(); await turn();",
    ].join("\n"),
    lock,
    log,
  ]);

const expectNoOverlap = async (log: string, turns: number) => {
  const lines = (await readFile(log, "utf8")).trim().split("\n");

  expect(lines).toEqual(Array.from({ length: turns }, () => ["in", "out"]).flat());
};

describe("withFileLock", () => {
  it("runs one holder at a time and removes the lock afterwards", async () => {
    const lockPath = join(state.dir, "nested", "store.json.lock");
    const events: string[] = [];
    const holder = (name: string) =>
      withFileLock(
        lockPath,
        async () => {
          events.push(`${name} in`);

          await sleep(30);

          events.push(`${name} out`);

          return name;
        },
        { retryMs: 5 },
      );

    const results = await Promise.all([holder("a"), holder("b"), holder("c")]);

    expect(results).toEqual(["a", "b", "c"]);

    expect(events.filter((_, index) => index % 2 === 0).map((event) => event.split(" ")[0])).toEqual(
      events.filter((_, index) => index % 2 === 1).map((event) => event.split(" ")[0]),
    );

    expect(await exists(lockPath)).toBe(false);
  });

  it("releases the lock when the holder throws", async () => {
    const lockPath = join(state.dir, "store.json.lock");

    await expect(
      withFileLock(lockPath, async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");

    expect(await exists(lockPath)).toBe(false);
  });

  it("never takes over the lock of a live holder, however long ago its file changed", async () => {
    const lockPath = join(state.dir, "store.json.lock");
    const holder = await spawned();
    const owner = await ownerText(holder.pid);

    try {
      await writeFile(lockPath, owner);

      await utimes(lockPath, longAgo(), longAgo());

      const problem = await withFileLock(lockPath, async () => "never", { timeoutMs: 150 }).catch(
        (error: LauncherError) => error,
      );

      expect(problem).toMatchObject({
        message: `${lockPath}: lock is held by another process (pid ${holder.pid})`,
        hint: "wait for it to finish and run the command again",
      });
      expect(await readFile(lockPath, "utf8")).toBe(owner);
    } finally {
      holder.kill();
    }
  });

  it("takes over the lock of a live pid recorded with another process start time", async () => {
    const lockPath = join(state.dir, "store.json.lock");
    const holder = await spawned();

    try {
      await writeFile(lockPath, await ownerText(holder.pid, bootTime(), "Thu-Jan-1-00:00:00-1970"));

      expect(await withFileLock(lockPath, async () => "taken", { timeoutMs: 100 })).toBe("taken");
    } finally {
      holder.kill();
    }
  });

  it("takes over the lock of a live pid recorded with another boot time", async () => {
    const lockPath = join(state.dir, "store.json.lock");
    const holder = await spawned();

    try {
      await writeFile(lockPath, await ownerText(holder.pid, bootTime() - 3600));

      expect(await withFileLock(lockPath, async () => "taken", { timeoutMs: 100 })).toBe("taken");
    } finally {
      holder.kill();
    }
  });

  it("takes over the lock of a dead holder at once and leaves nothing behind", async () => {
    const lockPath = join(state.dir, "store.json.lock");

    await writeFile(lockPath, await ownerText(await deadPid(), bootTime(), "Mon-Nov-9-00:00:00-2026"));

    expect(await withFileLock(lockPath, async () => "taken", { timeoutMs: 100 })).toBe("taken");
    expect(await readdir(state.dir)).toEqual([]);
  });

  it("takes over a lock without a readable owner at once", async () => {
    const lockPath = join(state.dir, "store.json.lock");

    await writeFile(lockPath, "");

    expect(await withFileLock(lockPath, async () => "taken", { timeoutMs: 100 })).toBe("taken");
    expect(await readdir(state.dir)).toEqual([]);
  });

  it("does not remove a newer holder's lock when its own lock was taken from it", async () => {
    const lockPath = join(state.dir, "store.json.lock");
    const holder = await spawned();

    try {
      const owner = await ownerText(holder.pid);

      await withFileLock(lockPath, async () => {
        await rm(lockPath);

        await writeFile(lockPath, owner);
      });

      expect(await readFile(lockPath, "utf8")).toBe(owner);
    } finally {
      holder.kill();
    }
  });

  it("takes a dead holder's lock at once when a crashed taker left its takeover guard", async () => {
    const lockPath = join(state.dir, "store.json.lock");
    const guard = guardOf(lockPath, await writeDeadOwner(lockPath));

    await writeDeadOwner(guard);

    expect(await withFileLockIfFree(lockPath, async () => "taken")).toEqual({ busy: false, value: "taken" });
    expect(await readdir(state.dir)).toEqual([]);
  });

  it("takes a dead holder's lock at once when crashed takers left a guard and the guard's own guard", async () => {
    const lockPath = join(state.dir, "store.json.lock");
    const guard = guardOf(lockPath, await writeDeadOwner(lockPath));

    await writeDeadOwner(guardOf(guard, await writeDeadOwner(guard)));

    expect(await withFileLockIfFree(lockPath, async () => "taken")).toEqual({ busy: false, value: "taken" });
    expect(await readdir(state.dir)).toEqual([]);
  });

  it("removes the guards crashed takeovers left once it holds the lock, and keeps an earlier release's guard", async () => {
    const lockPath = join(state.dir, "store.json.lock");
    const gone = `${await deadPid()} ${bootTime()} Mon-Nov-9-00:00:00-2026 0123456789abcdef`;
    const leftover = guardOf(lockPath, `1:${gone}`);

    await writeDeadOwner(leftover);

    await writeDeadOwner(guardOf(leftover, `2:${gone}`));

    await writeFile(`${lockPath}.takeover`, gone);

    expect(await withFileLock(lockPath, async () => "taken")).toBe("taken");
    expect(await readdir(state.dir)).toEqual(["store.json.lock.takeover"]);
  });

  it("waits within its timeout, without spinning, while a live process holds the takeover guard", async () => {
    const lockPath = join(state.dir, "store.json.lock");
    const guard = await spawned();

    try {
      await writeFile(guardOf(lockPath, await writeDeadOwner(lockPath)), await ownerText(guard.pid));

      const begun = Date.now();
      const cpu = process.cpuUsage();
      const problem = await lockError(withFileLock(lockPath, async () => "never", { timeoutMs: 300 }));
      const used = process.cpuUsage(cpu);

      expect(problem).toMatch(/lock is held by another process/);
      expect(Date.now() - begun).toBeLessThan(3000);
      expect((used.user + used.system) / 1000).toBeLessThan(250);
    } finally {
      guard.kill();
    }
  });

  it("lets processes racing for a lock left by a dead holder in one at a time", async () => {
    const lockPath = join(state.dir, "store.json.lock");
    const log = join(state.dir, "log");

    await writeFile(lockPath, await ownerText(await deadPid(), bootTime(), "Mon-Nov-9-00:00:00-2026"));

    await Promise.all(Array.from({ length: 4 }, () => contender("withFileLock", lockPath, log)));

    await expectNoOverlap(log, 12);

    expect(await exists(lockPath)).toBe(false);
  }, 30_000);
});

describe("a directory left at the lock path by an earlier release", () => {
  it("removes an empty lock directory and takes the lock", async () => {
    const lockPath = join(state.dir, "vm.lock");

    await mkdir(lockPath);

    expect(await withFileLockIfFree(lockPath, async () => "taken")).toEqual({ busy: false, value: "taken" });
    expect(await readdir(state.dir)).toEqual([]);
  });

  it("never removes a directory with contents and reports the lock as held", async () => {
    const lockPath = join(state.dir, "vm.lock");

    await mkdir(lockPath);

    await writeFile(join(lockPath, "kept"), "kept");

    const problem = await lockError(withFileLock(lockPath, async () => "never", { timeoutMs: 100 }));

    expect(problem).toBe(`${lockPath}: lock is held by another process`);
    expect(await withFileLockIfFree(lockPath, async () => "never")).toEqual({ busy: true });
    expect(await readFile(join(lockPath, "kept"), "utf8")).toBe("kept");
    expect(await readdir(state.dir)).toEqual(["vm.lock"]);
  });
});
