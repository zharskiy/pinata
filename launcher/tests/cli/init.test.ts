import { EventEmitter } from "node:events";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { PassThrough } from "node:stream";
import { stripVTControlCharacters } from "node:util";
import { describe, expect, it, vi } from "vitest";
import { type CliDeps, runPinata } from "../../cli/index.ts";
import { LauncherError, stateLayout } from "../../shared/index.ts";
import type { VmDesired, VmInspect } from "../../vm/index.ts";
import { exists } from "../support/temp-dir.ts";
import { createFakeBackend, fakeHarness, holdLaunch } from "./harness.ts";
import { fakeInput, fakeOutput, KEY } from "./prompt/fake-tty.ts";
import { AUTOMATIC_SIZE } from "./setup-fixtures.ts";

const listed = async (dir: string): Promise<string[]> => {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });

  return entries.map((entry) => join(entry.parentPath, entry.name)).sort();
};

interface SetupOptions {
  env?: Record<string, string>;
  inspect?: VmInspect;
  workspaceRoot?: false;
}

const initSetup = async (options: SetupOptions = {}) => {
  const applied: VmDesired[] = [];
  const { harness } = await fakeHarness({
    fake: {
      vm: {
        inspect: async () => options.inspect ?? { state: "absent" },
        apply: async (desired, applyOptions) => {
          applied.push(desired);

          await applyOptions.beforeCreate?.();

          return "created";
        },
      },
    },
    env: options.env,
    workspaceRoot: options.workspaceRoot,
  });
  const sessions = join(harness.hostAgentDir, "sessions");
  const vmState = stateLayout(harness.stateDir).vm;

  return { ...harness, applied, sessions, vmState };
};

const withTty = (deps: CliDeps, extra: Partial<CliDeps> = {}) => {
  const input = fakeInput();
  const output = fakeOutput(100, 60);
  const ttyDeps: CliDeps = {
    ...deps,
    terminal: { ...deps.terminal, stdin: input, stderr: output },
    ...extra,
  };

  return { input, output, deps: ttyDeps };
};

const until = (ready: () => boolean) =>
  vi.waitFor(() => expect(ready()).toBe(true), { interval: 5, timeout: 5000 });

const PLAIN_QUESTION = /: $/;

const answered = (
  input: ReturnType<typeof fakeInput>,
  output: ReturnType<typeof fakeOutput>,
  ...lines: string[]
) =>
  lines.reduce(
    (chain, line) =>
      chain.then(async (shown) => {
        await until(
          () => output.text().length > shown && PLAIN_QUESTION.test(stripVTControlCharacters(output.text())),
        );

        const asked = output.text().length;

        input.write(`${line}\r`);

        return asked;
      }),
    Promise.resolve(0),
  );

const NO_ROOT_ERROR = (file: string) =>
  `pinata: ${file} has no workspaceRoot and PINATA_ROOT is not set, so there is no folder to share with the sandbox VM\n  hint: run pinata init in a terminal to choose the folder that holds your projects, or set PINATA_ROOT to it\n`;

describe("pinata init without a terminal or with CI set", () => {
  it("applies the current settings without asking when CI is set, even on a terminal", async () => {
    const harness = await initSetup({ env: { CI: "true" } });
    const tty = withTty(harness.deps, { openTty: () => fakeTtyStreams() });

    expect(await runPinata(["init"], tty.deps)).toBe(0);
    expect(tty.output.text()).toBe("");
    expect(harness.applied).toHaveLength(1);
  });

  it("fails with the no-root error and changes nothing when no root is known", async () => {
    const plain = await initSetup({ workspaceRoot: false });
    const before = await listed(plain.root);

    expect(await runPinata(["init"], plain.deps)).toBe(1);
    expect(plain.stderr()).toBe(NO_ROOT_ERROR(plain.userConfigFile));
    expect(await listed(plain.root)).toEqual(before);
  });

  it("refuses other arguments", async () => {
    const harness = await initSetup();

    expect(await runPinata(["init", "extra"], harness.deps)).toBe(1);
    expect(harness.stderr()).toBe(
      ['pinata: unknown init option "extra"', "  hint: pinata init", ""].join("\n"),
    );
    expect(harness.applied).toEqual([]);
  });
});

const fakeTtyStreams = (closed: string[] = []) => ({
  input: fakeInput(),
  output: fakeOutput(100, 60),
  close: () => {
    closed.push("closed");
  },
});

describe("pinata init applying the current settings", () => {
  it("plans the share of a bind source outside the roots, as a launch does", async () => {
    const harness = await initSetup();
    const work = join(harness.deps.home, "work");
    const reference = join(harness.deps.home, "reference");
    const config = {
      workspaceRoot: "~/work",
      mounts: { binds: [{ source: "~/reference", target: "/etc/reference" }] },
    };

    await mkdir(work, { recursive: true });

    await mkdir(reference, { recursive: true });

    await mkdir(dirname(harness.userConfigFile), { recursive: true });

    await writeFile(harness.userConfigFile, JSON.stringify(config));

    expect(await runPinata(["init"], harness.deps)).toBe(0);
    expect(harness.applied.map((desired) => desired.shares)).toEqual([
      [
        { location: work, writable: true },
        { location: harness.sessions, writable: true },
        { location: harness.vmState, writable: false },
        { location: reference, writable: false },
      ],
    ]);
  });

  it("writes the root of PINATA_ROOT into a new config and creates the VM with it", async () => {
    const harness = await initSetup({ workspaceRoot: false });
    const work = join(harness.deps.home, "work");

    await mkdir(work, { recursive: true });

    const deps = { ...harness.deps, env: { ...harness.deps.env, PINATA_ROOT: "~/work/" } };

    expect(await runPinata(["init"], deps)).toBe(0);
    expect(JSON.parse(await readFile(harness.userConfigFile, "utf8"))).toEqual({ workspaceRoot: "~/work" });
    expect(harness.applied).toEqual([
      {
        size: AUTOMATIC_SIZE,
        shares: [
          { location: work, writable: true },
          { location: harness.sessions, writable: true },
          { location: harness.vmState, writable: false },
        ],
      },
    ]);
    expect(harness.stdout()).toBe(
      [
        `ok Wrote the settings (${harness.userConfigFile})`,
        "ok Created the sandbox VM in 0s",
        "",
        "The sandbox is ready.",
        "  Start:     cd <a project in ~/work> && pi",
        `  Settings:  ${harness.userConfigFile}`,
        "  Check:     pinata doctor",
        "",
      ].join("\n"),
    );
    expect(harness.stderr()).toBe("");
  });

  it("clears what the host recorded of an earlier VM before it creates one", async () => {
    const harness = await initSetup();
    const layout = stateLayout(harness.stateDir);

    await mkdir(layout.render, { recursive: true });

    await mkdir(layout.sync.directory, { recursive: true });

    await writeFile(layout.imageRecord, "{}");

    await writeFile(layout.grants, "{}");

    expect(await runPinata(["init"], harness.deps)).toBe(0);
    expect(await Promise.all([layout.render, layout.sync.directory, layout.imageRecord].map(exists))).toEqual(
      [false, false, false],
    );
    expect(await exists(layout.grants)).toBe(true);
  });

  it("accepts a root that does not exist, saying it is not shared", async () => {
    const harness = await initSetup({ workspaceRoot: false });
    const gone = join(harness.deps.home, "gone");
    const deps = { ...harness.deps, env: { ...harness.deps.env, PINATA_ROOT: gone } };

    expect(await runPinata(["init"], deps)).toBe(0);
    expect(JSON.parse(await readFile(harness.userConfigFile, "utf8"))).toEqual({ workspaceRoot: gone });
    expect(harness.stderr()).toBe(
      `pinata: workspaceRoot: ${gone} is missing, so it is not shared until it exists\n`,
    );
  });

  it("keeps a config with the same root written another way, and says nothing changes", async () => {
    const harness = await initSetup();
    const text = JSON.stringify({
      workspaceRoot: `${harness.repoRoot}/`,
      env: { allow: ["FOO"] },
    });

    await harness.writeJson(harness.userConfigFile, JSON.parse(text));

    const before = await stat(harness.userConfigFile);
    const deps = { ...harness.deps, env: { ...harness.deps.env, PINATA_ROOT: harness.repoRoot } };
    const fake = createFakeBackend({
      vm: {
        inspect: async () => ({
          state: "running",
          size: AUTOMATIC_SIZE,
          shares: [
            { location: harness.repoRoot, writable: true },
            { location: harness.sessions, writable: true },
            { location: harness.vmState, writable: false },
          ],
        }),
      },
    });

    expect(await runPinata(["init"], { ...deps, backend: () => fake.backend })).toBe(0);
    expect(harness.stdout()).toBe(
      "Everything is set up: the file and the sandbox VM already match these settings.\n",
    );
    expect(await readFile(harness.userConfigFile, "utf8")).toBe(text);
    expect((await stat(harness.userConfigFile)).mtimeMs).toBe(before.mtimeMs);
  });

  it("refuses a PINATA_ROOT that is the home or holds it, and writes nothing", async () => {
    const harness = await initSetup({ env: { PINATA_ROOT: "~" }, workspaceRoot: false });

    expect(await runPinata(["init"], harness.deps)).toBe(1);
    expect(harness.stderr().split("\n")[1]).toBe(
      "  hint: point PINATA_ROOT at the folder that holds your projects",
    );
    expect(await exists(harness.userConfigFile)).toBe(false);
    expect(harness.applied).toEqual([]);
  });

  it("keeps the running VM while pi sessions run", async () => {
    const harness = await initSetup({
      env: { PINATA_ROOT: "" },
      inspect: { state: "running", size: AUTOMATIC_SIZE, shares: [] },
    });

    await holdLaunch(harness);

    expect(await runPinata(["init"], harness.deps)).toBe(0);
    expect(harness.stdout()).toBe(
      [
        "! Kept as it is: 1 pi session is running. The first pi you start after it exits restarts it with the new folders.",
        "",
        "The settings are saved.",
        "",
      ].join("\n"),
    );
    expect(harness.applied).toEqual([]);
  });

  it("refuses a config that is not JSON or has a bad key, and leaves it untouched", async () => {
    const harness = await initSetup();

    await mkdir(dirname(harness.userConfigFile), { recursive: true });

    await writeFile(harness.userConfigFile, "{ nope");

    expect(await runPinata(["init"], harness.deps)).toBe(1);
    expect(harness.stderr()).toMatch(
      new RegExp(
        `^pinata: ${harness.userConfigFile} is not valid JSON: .+\n  hint: fix the file, or move it away to start over, then run pinata init again\n$`,
      ),
    );

    await writeFile(harness.userConfigFile, JSON.stringify({ egress: { allow: 3 } }));

    expect(await runPinata(["init"], harness.deps)).toBe(1);
    expect(harness.stderr()).toContain(
      `pinata: ${harness.userConfigFile} has a problem this setup does not fix: config: egress.allow must be an array\n  hint: fix that key, then run pinata init again\n`,
    );
    expect(await readFile(harness.userConfigFile, "utf8")).toBe(JSON.stringify({ egress: { allow: 3 } }));
    expect(harness.applied).toEqual([]);
  });

  it("refuses a vm above what this Mac has before it writes or touches the VM", async () => {
    const harness = await initSetup({ env: { PINATA_ROOT: "" } });

    await harness.writeJson(harness.userConfigFile, { vm: { cpus: 12 } });

    const text = await readFile(harness.userConfigFile, "utf8");
    const deps = { ...harness.deps, env: { ...harness.deps.env, PINATA_ROOT: harness.repoRoot } };

    expect(await runPinata(["init"], deps)).toBe(1);
    expect(harness.stderr()).toBe(
      `pinata: config: vm.cpus 12 is more than the 8 CPUs of this Mac\n  hint: lower it in ${harness.userConfigFile}, or run pinata init to choose a size\n`,
    );
    expect(await readFile(harness.userConfigFile, "utf8")).toBe(text);
    expect(harness.applied).toEqual([]);
  });

  it("refuses an invalid owned key as other commands do and rewrites nothing", async () => {
    const harness = await initSetup();

    await harness.writeJson(harness.userConfigFile, { vm: { cpus: "4" } });

    const text = await readFile(harness.userConfigFile, "utf8");

    expect(await runPinata(["init"], harness.deps)).toBe(1);
    expect(harness.stderr()).toMatch(
      new RegExp(`^pinata: config: vm\\.cpus .+\n  hint: fix ${harness.userConfigFile}\n$`),
    );
    expect(await readFile(harness.userConfigFile, "utf8")).toBe(text);
    expect(harness.applied).toEqual([]);
  });

  it("saves the config and exits 0 with one notice when the VM cannot be checked", async () => {
    const harness = await initSetup({ workspaceRoot: false });
    const fake = createFakeBackend({
      vm: {
        inspect: async () => {
          throw new LauncherError("colima did not answer within 3 seconds");
        },
      },
    });
    const deps = {
      ...harness.deps,
      env: { ...harness.deps.env, PINATA_ROOT: harness.repoRoot },
      backend: () => fake.backend,
    };

    expect(await runPinata(["init"], deps)).toBe(0);
    expect(JSON.parse(await readFile(harness.userConfigFile, "utf8"))).toEqual({
      workspaceRoot: harness.repoRoot,
    });
    expect(harness.stderr()).toBe("");
    expect(harness.stdout()).toBe(
      [
        `ok Wrote the settings (${harness.userConfigFile})`,
        "! The VM could not be checked (colima did not answer within 3 seconds). Run pinata doctor to see why.",
        "",
        "The settings are saved.",
        "",
      ].join("\n"),
    );
  });

  it("fails with the VM's error after saving the config", async () => {
    const harness = await initSetup({ env: { PINATA_ROOT: "" }, workspaceRoot: false });
    const fake = createFakeBackend({
      vm: {
        apply: async () => {
          throw new LauncherError(
            "could not create the sandbox VM: colima start failed\nno space left",
            "see the colima log",
          );
        },
      },
    });
    const deps = {
      ...harness.deps,
      env: { ...harness.deps.env, PINATA_ROOT: harness.repoRoot },
      backend: () => fake.backend,
    };

    expect(await runPinata(["init"], deps)).toBe(1);
    expect(await exists(harness.userConfigFile)).toBe(true);
    expect(harness.stderr()).toBe(
      [
        "x Could not create the VM after 0s.",
        "  no space left; see the colima log",
        "x Your settings are saved, but the sandbox VM is not ready. Fix the problem above, then run pinata init again. pinata doctor checks everything.",
        "",
      ].join("\n"),
    );
    expect(harness.stdout()).toBe(`ok Wrote the settings (${harness.userConfigFile})\n`);
  });

  it("says it restarted a running VM whose share changed", async () => {
    const harness = await initSetup();
    const old = join(harness.root, "old");

    await mkdir(old);

    const fake = createFakeBackend({
      vm: {
        inspect: async () => ({
          state: "running",
          size: AUTOMATIC_SIZE,
          shares: [
            { location: old, writable: true },
            { location: harness.sessions, writable: true },
            { location: harness.vmState, writable: false },
          ],
        }),
        apply: async () => "restarted",
      },
    });
    const deps = { ...harness.deps, backend: () => fake.backend };

    expect(await runPinata(["init"], deps)).toBe(0);
    expect(harness.stdout()).toBe(
      [
        "ok Restarted the sandbox VM in 0s",
        "",
        "The sandbox is ready.",
        `  Start:     cd <a project in ${harness.repoRoot}> && pi`,
        `  Settings:  ${harness.userConfigFile}`,
        "  Check:     pinata doctor",
        "",
      ].join("\n"),
    );
    expect(harness.stderr()).toBe("");
  });
});

const gitRepo = async (dir: string) => {
  await mkdir(join(dir, ".git"), { recursive: true });
};

describe("pinata init at a terminal", () => {
  it("runs the plain setup, saves the chosen folder and creates the VM", async () => {
    const harness = await initSetup({ env: { PINATA_PLAIN: "1" }, workspaceRoot: false });
    const projects = join(harness.deps.home, "Projects");

    await gitRepo(join(projects, "app"));

    const tty = withTty(harness.deps);
    const exit = runPinata(["init"], tty.deps);

    await answered(tty.input, tty.output, "", "", "", "");

    expect(await exit).toBe(0);
    expect(JSON.parse(await readFile(harness.userConfigFile, "utf8"))).toEqual({
      workspaceRoot: "~/Projects",
    });
    expect(harness.applied).toEqual([
      {
        size: AUTOMATIC_SIZE,
        shares: [
          { location: projects, writable: true },
          { location: harness.sessions, writable: true },
          { location: harness.vmState, writable: false },
        ],
      },
    ]);
    expect(tty.output.screen.lines()).toContain("Done. The sandbox is ready.");
    expect(harness.stdout()).toBe("");
    expect(tty.input.rawCalls.at(-1) ?? false).toBe(false);
  });

  it("uses /dev/tty when stdin is piped, and closes it after a cancel that leaves nothing behind", async () => {
    const harness = await initSetup({ workspaceRoot: false });
    const closed: string[] = [];
    const streams = fakeTtyStreams(closed);
    const piped = new PassThrough();
    const deps = {
      ...harness.deps,
      terminal: { ...harness.deps.terminal, stdin: piped },
      openTty: () => streams,
    };
    const before = await listed(harness.root);
    const exit = runPinata(["init"], deps);

    await until(() => streams.input.isRaw && streams.output.text().includes("step 1 of 3"));

    streams.input.write(KEY.ctrlC);

    expect(await exit).toBe(130);
    expect(streams.output.text()).toContain("Cancelled. Nothing was changed.");
    expect(closed).toEqual(["closed"]);
    expect(streams.input.isRaw).toBe(false);
    expect(await listed(harness.root)).toEqual(before);
  });

  it("restores the terminal and exits with the signal's code on SIGTERM", async () => {
    const harness = await initSetup();
    const signals = new EventEmitter();
    const tty = withTty(harness.deps, { signals });
    const exit = runPinata(["init"], tty.deps);

    await until(() => signals.listenerCount("SIGTERM") > 0);

    signals.emit("SIGTERM");

    expect(await exit).toBe(143);
    expect(tty.input.isRaw).toBe(false);
    expect(signals.listenerCount("SIGTERM")).toBe(0);
  });

  it("shows an invalid config and exits 1 without touching it", async () => {
    const harness = await initSetup({ env: { PINATA_PLAIN: "1" } });

    await mkdir(dirname(harness.userConfigFile), { recursive: true });

    await writeFile(harness.userConfigFile, "[]");

    const tty = withTty(harness.deps);

    expect(await runPinata(["init"], tty.deps)).toBe(1);
    expect(tty.output.text()).toContain("is not valid JSON:");
    expect(await readFile(harness.userConfigFile, "utf8")).toBe("[]");
  });
});
