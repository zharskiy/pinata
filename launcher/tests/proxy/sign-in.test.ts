import { type ChildProcess, type SpawnOptions, spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSignIn } from "../../proxy/sign-in.ts";
import { tempDir } from "../support/temp-dir.ts";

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

const signInWith = (spawnLogin: (file: string, args: string[], options: SpawnOptions) => ChildProcess) =>
  createSignIn({
    stateDir: state.dir,
    hostAgentDir: join(state.dir, "agent"),
    piCommand: ["pi"],
    env: {},
    now: Date.now,
    spawn: spawnLogin,
  });

describe("sign-in shutdown", () => {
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
