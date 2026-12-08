import { realpath } from "node:fs/promises";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { createProcessRunner, LauncherError, withResolvedCommand } from "../../shared/index.ts";
import { tempDir } from "../support/temp-dir.ts";

const runner = createProcessRunner();

const node = process.execPath;

const GRANDCHILD = "process.stdout.write(String(process.pid)); setTimeout(() => process.exit(0), 60_000)";

const SPAWNS_GRANDCHILD = '"$0" -e "$1" & wait';

const LEAVES_GRANDCHILD = '"$0" -e "$1" &';

const isRunning = (pid: number) => {
  try {
    process.kill(pid, 0);

    return true;
  } catch {
    return false;
  }
};

describe("createProcessRunner run", () => {
  it("captures stdout, stderr and the exit code", async () => {
    const script = "process.stdout.write('out'); process.stderr.write('err'); process.exit(3)";

    expect(await runner.run(node, ["-e", script])).toEqual({ code: 3, stdout: "out", stderr: "err" });
  });

  it("feeds the input to stdin", async () => {
    const script = "process.stdin.pipe(process.stdout)";

    expect((await runner.run(node, ["-e", script], { input: "hello" })).stdout).toBe("hello");
  });

  it("runs in the given cwd with the extra env on top of the host env", async () => {
    const cwd = tempDir("runner");
    const script =
      "process.stdout.write(JSON.stringify([process.cwd(), process.env.EXTRA, !!process.env.PATH]))";

    const result = await runner.run(node, ["-e", script], { cwd, env: { EXTRA: "yes" } });

    expect(JSON.parse(result.stdout)).toEqual([await realpath(cwd), "yes", true]);
  });

  it("reports a signal as 128 plus the signal number", async () => {
    const script = "process.kill(process.pid, 'SIGTERM')";

    expect((await runner.run(node, ["-e", script])).code).toBe(143);
  });

  it("kills a child that outlives the timeout and reports code 124 with the output so far", async () => {
    const script = "process.stdout.write('started'); setTimeout(() => process.exit(0), 60_000)";
    const begun = Date.now();
    const result = await runner.run(node, ["-e", script], { timeoutMs: 500 });

    expect(result).toEqual({ code: 124, timedOut: true, stdout: "started", stderr: "" });
    expect(Date.now() - begun).toBeLessThan(5000);
  });

  it("kills the child's whole process group on timeout when it runs in its own group", async () => {
    const result = await runner.run("sh", ["-c", SPAWNS_GRANDCHILD, node, GRANDCHILD], {
      timeoutMs: 2000,
      ownGroup: true,
    });

    const grandchild = Number(result.stdout);

    expect(result.timedOut).toBe(true);
    expect(grandchild).toBeGreaterThan(0);
    await vi.waitFor(() => expect(isRunning(grandchild)).toBe(false), { timeout: 5000 });
  });

  it("kills the group's remaining members on timeout after the child itself has exited", async () => {
    const result = await runner.run("sh", ["-c", LEAVES_GRANDCHILD, node, GRANDCHILD], {
      timeoutMs: 2000,
      ownGroup: true,
    });
    const grandchild = Number(result.stdout);

    expect(result.timedOut).toBe(true);
    expect(grandchild).toBeGreaterThan(0);
    await vi.waitFor(() => expect(isRunning(grandchild)).toBe(false), { timeout: 5000 });
  });

  it("kills only the child on timeout without its own group", async () => {
    const result = await runner.run("sh", ["-c", SPAWNS_GRANDCHILD, node, GRANDCHILD], { timeoutMs: 2000 });
    const grandchild = Number(result.stdout);

    expect(grandchild).toBeGreaterThan(0);

    onTestFinished(() => {
      if (isRunning(grandchild)) {
        process.kill(grandchild, "SIGKILL");
      }
    });

    expect(result.timedOut).toBe(true);
    expect(isRunning(grandchild)).toBe(true);
  });

  it("returns the normal result when the child ends within the timeout", async () => {
    expect(await runner.run(node, ["-e", "process.exit(2)"], { timeoutMs: 10_000 })).toEqual({
      code: 2,
      stdout: "",
      stderr: "",
    });
  });

  it("rejects with a LauncherError naming a missing command", async () => {
    const result = runner.run("pinata-missing-command", []);

    await expect(result).rejects.toBeInstanceOf(LauncherError);
    await expect(result).rejects.toThrow("pinata-missing-command: command not found");
  });
});

describe("createProcessRunner spawnInteractive", () => {
  it("resolves with the exit code of the child", async () => {
    expect(await runner.spawnInteractive(node, ["-e", "process.exit(4)"])).toBe(4);
  });

  it("rejects with a LauncherError naming a missing command", async () => {
    await expect(runner.spawnInteractive("pinata-missing-command", [])).rejects.toThrow(
      "pinata-missing-command: command not found",
    );
  });
});

describe("createProcessRunner with a base env", () => {
  it("starts children from the base env instead of the host env", async () => {
    const script =
      "process.stdout.write(JSON.stringify([process.env.BASE, process.env.EXTRA, process.env.HOME]))";
    const isolated = createProcessRunner({ baseEnv: { BASE: "kept", PATH: process.env.PATH ?? "" } });
    const result = await isolated.run(node, ["-e", script], { env: { EXTRA: "yes" } });

    expect(JSON.parse(result.stdout)).toEqual(["kept", "yes", null]);
  });
});

describe("withResolvedCommand", () => {
  it("runs the bare name as the path found once, and fails as not found without one", async () => {
    const calls: string[] = [];
    const lookups: string[] = [];
    const base = {
      run: async (file: string) => {
        calls.push(file);

        return { code: 0, stdout: "", stderr: "" };
      },
      spawnInteractive: async (file: string) => {
        calls.push(file);

        return 0;
      },
    };
    const found = withResolvedCommand(base, "git", async () => {
      lookups.push("git");

      return "/usr/bin/git";
    });

    await found.run("git", []);
    await found.spawnInteractive("git", []);
    await found.run("colima", []);

    expect(calls).toEqual(["/usr/bin/git", "/usr/bin/git", "colima"]);
    expect(lookups).toEqual(["git"]);

    const missing = withResolvedCommand(base, "git", async () => undefined);

    await expect(missing.run("git", [])).rejects.toThrow("git: command not found");
  });
});
