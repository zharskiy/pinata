import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { describe, expect, it, vi } from "vitest";
import type { LaunchContext } from "../../cli/context.ts";
import { startUpdateCheck } from "../../cli/update-check.ts";
import { launcherVersion } from "../../cli/versions.ts";
import type { HostPi } from "../../hostpi/index.ts";
import { stateLayout } from "../../shared/index.ts";
import { sandboxConfig } from "../support/sandbox-config.ts";
import { exists, tempDir, writeJson, writeText } from "../support/temp-dir.ts";
import { createHarness } from "./harness.ts";

const PI: HostPi = { command: [], hostJob: [], version: "1.7.0", packageDir: "/pi", location: "pi" };

const printing = (value: unknown) => `process.stdout.write(${JSON.stringify(JSON.stringify(value))});`;

const SLEEPING = "setInterval(() => undefined, 1000);";

const startCheck = async (script: string, options: { timeoutMs?: number; root?: boolean } = {}) => {
  const harness = await createHarness();
  const dir = await tempDir("check");
  const file = join(dir, "check.mjs");

  await writeText(file, script);

  Object.assign(harness.deps.terminal.stdin, { isTTY: true });

  Object.assign(harness.deps.terminal.stdout, { isTTY: true });

  const config = sandboxConfig({
    update: { check: [process.execPath, file] },
    workspaceRoot: options.root === true ? dir : undefined,
  });
  const context = { effective: { config }, stateDir: harness.stateDir } as LaunchContext;
  const check = await startUpdateCheck(harness.deps, context, PI, options.timeoutMs);

  return { check, dir, file, last: stateLayout(harness.stateDir).update };
};

const settled = async (script: string) => {
  const started = await startCheck(script);

  await vi.waitFor(() => expect(started.check.notice(true) !== "" || started.check.failure()).toBeTruthy());

  return started;
};

describe("update.check", () => {
  it("settles on valid output and writes the last result", async () => {
    const result = {
      status: "required",
      message: "update",
      changelog: { id: "1", markdown: "- a", title: "T" },
    };
    const { check, last } = await settled(printing(result));

    expect(JSON.parse(check.notice(true))).toEqual(result);
    expect(check.failure()).toBeUndefined();

    await vi.waitFor(async () =>
      expect(JSON.parse(await readFile(last, "utf8"))).toEqual({
        pinata: await launcherVersion(),
        pi: "1.7.0",
        result,
      }),
    );
  });

  it("takes a bare current status", async () => {
    const { check } = await settled(printing({ status: "current" }));

    expect(check.notice(true)).toBe('{"status":"current"}');
  });

  it.each([
    ["exit 1", "process.exit(1);"],
    ["invalid output", "process.stdout.write('{');"],
    ["invalid output", printing({ status: "available", message: 1 })],
    ["invalid output", printing({ status: "later" })],
    ["invalid output", printing({ status: "current", changelog: { id: "1" } })],
    ["invalid output", `process.stdout.write("x".repeat(40000)); ${SLEEPING}`],
  ])("fails with %s", async (reason, script) => {
    const { check } = await settled(script);

    expect(check.notice(true)).toBe("");
    expect(check.failure()).toBe(`update.check failed: ${reason} (run it by hand to see why)`);
  });

  it("keeps only known fields and strips control characters but tabs and newlines", async () => {
    const { check } = await settled(
      printing({
        status: "available",
        message: "a\u001b[31mb\tc\nd\u0007\u009b",
        extra: 1,
        changelog: { id: "1", markdown: "m", extra: 2 },
      }),
    );

    expect(JSON.parse(check.notice(true))).toEqual({
      status: "available",
      message: "a[31mb\tc\nd",
      changelog: { id: "1", markdown: "m" },
    });
  });

  it("drops a changelog whose id is over 512 characters and keeps the rest", async () => {
    const { check } = await settled(
      printing({ status: "available", changelog: { id: "x".repeat(513), markdown: "m" } }),
    );

    expect(JSON.parse(check.notice(true))).toEqual({ status: "available" });
  });

  it("drops the changelog for notice(false)", async () => {
    const { check } = await settled(printing({ status: "current", changelog: { id: "1", markdown: "m" } }));

    expect(JSON.parse(check.notice(false))).toEqual({ status: "current" });
  });

  it("kills the whole group on the timeout, a sleeping grandchild too", async () => {
    const dir = await tempDir("grandchild");
    const pidFile = join(dir, "pid");
    const { check } = await startCheck(
      `import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(pidFile)}, String(spawn("/bin/sleep", ["30"], { stdio: "ignore" }).pid));
${SLEEPING}`,
      { timeoutMs: 300 },
    );

    await vi.waitFor(() => expect(check.failure()).toContain("timed out"));

    const pid = Number(await readFile(pidFile, "utf8"));

    await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow());
  });

  it("refuses a script inside the workspace root and does not run it", async () => {
    const dir = await tempDir("marker");
    const marker = join(dir, "ran");
    const { check, file } = await startCheck(
      `import { writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(marker)}, "");`,
      {
        root: true,
      },
    );

    expect(check.failure()).toMatch(
      new RegExp(`^update\\.check: ${file} is inside .*, which a sandbox can write$`),
    );

    await delay(300);

    expect(await exists(marker)).toBe(false);
  });

  it("reads the last result before settling only when both versions match", async () => {
    const result = { status: "available" };
    const matching = await startCheck(SLEEPING);
    const other = await startCheck(SLEEPING);

    await writeJson(matching.last, { pinata: await launcherVersion(), pi: "1.7.0", result });

    await writeJson(other.last, { pinata: await launcherVersion(), pi: "1.6.0", result });

    expect(matching.check.notice(true)).toBe(JSON.stringify(result));
    expect(other.check.notice(true)).toBe("");

    matching.check.stop();

    other.check.stop();
  });
});
