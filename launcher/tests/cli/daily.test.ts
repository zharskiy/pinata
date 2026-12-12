import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { reportDaily, startDaily } from "../../cli/core/daily.ts";
import { type DailyInput, runDaily } from "../../cli/core/daily-run.ts";
import { stateLayout, withFileLock } from "../../shared/index.ts";
import { exists, tempDir, writeText } from "../support/temp-dir.ts";
import { createHarness, fakeHarness, sweepNow, writeManagedPi } from "./harness.ts";

const node = (script: string) => [process.execPath, "-e", script];

const input = (commands: string[][], timeoutMs = 10_000): DailyInput => ({
  commands,
  timeoutMs,
  cwd: tempDir("cwd"),
});

const recordOf = async (stateDir: string) =>
  JSON.parse(await readFile(stateLayout(stateDir).daily.record, "utf8")) as { failures: unknown[] };

describe("the daily run", () => {
  it("runs every command in order, logs their output and records each failure without stopping", async () => {
    const stateDir = tempDir("state");
    const outcome = await runDaily(
      stateDir,
      input([node("console.log('first')"), node("process.exit(3)"), node("console.error('third')")]),
    );
    const log = await readFile(stateLayout(stateDir).daily.log, "utf8");

    expect(outcome).toMatchObject({ busy: false, value: [{ reason: "exit 3" }] });
    expect(log.indexOf("first")).toBeLessThan(log.indexOf("third"));
    expect((await recordOf(stateDir)).failures).toEqual([
      { command: expect.stringContaining("exit(3)"), reason: "exit 3" },
    ]);
  });

  it("logs at most 1 MiB of output in one run and still logs each command's outcome", async () => {
    const stateDir = tempDir("state");
    const flood = node("process.stdout.write('x'.repeat(2 * 1024 * 1024))");

    await runDaily(stateDir, input([flood, flood]));

    const log = await readFile(stateLayout(stateDir).daily.log, "utf8");

    expect(log.length).toBeLessThan(1024 * 1024 + 1024);
    expect(log).toContain("[output over 1 MiB left out]");
    expect(log.match(/ ok\n/g)).toHaveLength(2);
  });

  it("kills a command that outlives its time and goes on with the next", async () => {
    const stateDir = tempDir("state");
    const outcome = await runDaily(
      stateDir,
      input([node("setTimeout(() => {}, 60_000)"), node("console.log('after')")], 200),
    );

    expect(outcome).toMatchObject({ value: [{ reason: "killed after 0.2 seconds" }] });
    expect(await readFile(stateLayout(stateDir).daily.log, "utf8")).toContain("after");
  });

  it("records a command that cannot start", async () => {
    const stateDir = tempDir("state");

    expect(await runDaily(stateDir, input([["/no/such/command"]]))).toMatchObject({
      value: [{ command: "/no/such/command", reason: expect.stringContaining("ENOENT") }],
    });
  });

  it("runs nothing while another run holds the lock", async () => {
    const stateDir = tempDir("state");
    const marker = join(stateDir, "ran");
    const outcome = await withFileLock(stateLayout(stateDir).daily.lock, () =>
      runDaily(stateDir, input([["/usr/bin/touch", marker]])),
    );

    expect(outcome).toEqual({ busy: true });
    expect(await exists(marker)).toBe(false);
  });
});

describe("the daily commands", () => {
  it("start in the background from the home folder and record their run", async () => {
    const harness = await createHarness();
    const out = join(harness.root, "out.txt");

    await harness.writeJson(harness.userConfigFile, {
      daily: [
        node(
          `require('fs').writeFileSync(${JSON.stringify(out)}, process.cwd() + ' ' + process.env.PI_CODING_AGENT_DIR)`,
        ),
      ],
    });

    expect(await startDaily(harness.deps)).toBeTypeOf("number");

    await vi.waitFor(
      async () => expect(await exists(stateLayout(harness.stateDir).daily.record)).toBe(true),
      {
        timeout: 10_000,
      },
    );

    expect(await readFile(out, "utf8")).toBe(`${harness.deps.home} ${harness.hostAgentDir}`);
  });

  it("skip one whose program lies where a sandbox can write, with a warning, and start nothing without commands", async () => {
    const harness = await createHarness();
    const program = join(harness.repoRoot, "tidy.sh");

    await writeText(program, "#!/bin/sh\n");

    await harness.writeJson(harness.userConfigFile, { daily: [[program]] });

    expect(await startDaily(harness.deps)).toBeUndefined();
    expect(harness.stderr()).toContain(`pinata: warning: daily: ${program} is inside`);
  });

  it("run pinata's host pi for a first item $PINATA_PI", async () => {
    const harness = await createHarness();
    const out = join(harness.root, "pi.txt");

    await writeManagedPi(harness.hostAgentDir, "1.6.0", {
      wrapper: () => `printf '%s ' "$@" > ${JSON.stringify(out)}`,
    });

    await harness.writeJson(harness.userConfigFile, {
      daily: [["$PINATA_PI", "--no-session", "-p", "/prune sweep"]],
    });

    expect(await startDaily(harness.deps)).toBeTypeOf("number");

    await vi.waitFor(async () => expect(await readFile(out, "utf8")).toBe("--no-session -p /prune sweep "), {
      timeout: 10_000,
    });
  });

  it("skip a $PINATA_PI command with a warning when the host has no pi, and run the others", async () => {
    const harness = await createHarness({ hostPi: false });

    await harness.writeJson(harness.userConfigFile, {
      daily: [["$PINATA_PI", "-p", "/prune sweep"], node("0")],
    });

    expect(await startDaily(harness.deps)).toBeTypeOf("number");
    expect(harness.stderr()).toContain(
      "pinata: warning: daily: $PINATA_PI is skipped: pi is not installed on the host",
    );
  });

  it("run from the daily sweep", async () => {
    const { harness } = await fakeHarness();
    const marker = join(harness.root, "ran");

    await harness.writeJson(harness.userConfigFile, { daily: [["/usr/bin/touch", marker]] });

    await sweepNow(harness.deps);

    await vi.waitFor(async () => expect(await exists(marker)).toBe(true), { timeout: 10_000 });
  });

  it("report the last run's failures once", async () => {
    const harness = await createHarness();
    const files = stateLayout(harness.stateDir).daily;

    await harness.writeJson(files.record, {
      ranAt: Date.UTC(2026, 11, 9),
      failures: [{ command: "/usr/local/bin/tidy", reason: "exit 1" }],
    });

    await reportDaily(harness.deps);

    await reportDaily(harness.deps);

    expect(harness.stderr()).toBe(
      `pinata: daily command failed on 2026-12-09: /usr/local/bin/tidy: exit 1 (see ${files.log})\n`,
    );
  });
});
