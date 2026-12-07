import { type ChildProcess, type SpawnOptions, spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSignIn } from "../../proxy/sign-in.ts";
import { mcpAuthKey, readMcpLogins, stateLayout, withFileLock } from "../../shared/index.ts";
import { tempDir } from "../support/temp-dir.ts";

const IGNORES_TERM = "process.on('SIGTERM', () => undefined); setTimeout(() => process.exit(0), 60_000);";

const MEMBER = `process.on("SIGTERM", () => undefined);
require("node:fs").writeFileSync(process.argv[1], String(process.pid));
setTimeout(() => process.exit(0), 60_000);`;

const LEADER = `require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(MEMBER)}, process.argv[1]], { stdio: "ignore" });
setTimeout(() => process.exit(0), 60_000);`;

const state = { dir: "", children: [] as ChildProcess[] };

beforeEach(() => {
  state.dir = tempDir("sign-in");
});

afterEach(() => {
  state.children.splice(0).forEach((child) => {
    child.kill("SIGKILL");
  });
});

const isRunning = (pid: number | undefined) => {
  try {
    process.kill(pid ?? 0, 0);

    return true;
  } catch {
    return false;
  }
};

const stubborn = (_file: string, _args: string[], options: SpawnOptions) => {
  const child = spawn(process.execPath, ["-e", IGNORES_TERM], { ...options, stdio: "ignore" });

  state.children.push(child);

  return child;
};

const signInWith = (spawnLogin: typeof stubborn) =>
  createSignIn({
    stateDir: state.dir,
    hostAgentDir: join(state.dir, "agent"),
    piCommand: ["pi"],
    env: {},
    now: Date.now,
    spawn: spawnLogin,
  });

describe("sign-in shutdown", () => {
  it("records no start and spawns nothing when the proxy closes while the start waits for the record", async () => {
    const spawned: string[] = [];
    const signIn = signInWith((file, args, options) => {
      spawned.push(file);

      return stubborn(file, args, options);
    });
    const release: { now: () => void } = { now: () => undefined };
    const held = withFileLock(
      stateLayout(state.dir).mcpLoginFileLock,
      () => new Promise<void>((resolve) => (release.now = resolve)),
    );

    await new Promise((resolve) => setTimeout(resolve, 50));

    const started = signIn.start("docs", "https://docs.test/mcp");

    await new Promise((resolve) => setTimeout(resolve, 100));

    const closed = signIn.close();

    release.now();

    await held;

    expect(await started).toBeUndefined();

    await closed;

    expect(spawned).toEqual([]);
    expect(
      (await readMcpLogins(state.dir))[mcpAuthKey("docs", "https://docs.test/mcp")]?.lastStart,
    ).toBeUndefined();
  });

  it("kills a login that starts while the proxy is closing, even when it ignores SIGTERM", async () => {
    const holder: { signIn?: ReturnType<typeof signInWith>; closed?: Promise<void> } = {};
    const signIn = signInWith((file, args, options) => {
      if (holder.closed === undefined && String(args.at(-3)) === "late") {
        holder.closed = holder.signIn?.close();
      }

      return stubborn(file, args, options);
    });

    holder.signIn = signIn;

    const first = await signIn.start("early", "https://early.test/mcp");

    expect(first).toBeDefined();

    await signIn.start("late", "https://late.test/mcp");

    await holder.closed;

    const pids = state.children.map((child) => child.pid);

    expect(pids).toHaveLength(2);

    await new Promise((resolve) => setTimeout(resolve, 200));

    expect(pids.map(isRunning)).toEqual([false, false]);
  }, 20_000);

  it("kills the rest of a stopped login's process group once its leader has exited", async () => {
    const pidFile = join(state.dir, "member.pid");
    const signIn = signInWith((_file, _args, options) => {
      const child = spawn(process.execPath, ["-e", LEADER, pidFile], { ...options, stdio: "ignore" });

      state.children.push(child);

      return child;
    });

    expect(await signIn.start("docs", "https://docs.test/mcp")).toBeDefined();

    const member = await vi.waitFor(
      async () => {
        const pid = Number(await readFile(pidFile, "utf8"));

        expect(pid).toBeGreaterThan(0);

        return pid;
      },
      { timeout: 10_000 },
    );

    await signIn.close();

    await vi.waitFor(() => expect(isRunning(member)).toBe(false), { timeout: 2_000 });
  }, 20_000);
});
