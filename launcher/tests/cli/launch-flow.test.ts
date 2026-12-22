import { EventEmitter } from "node:events";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { describe, expect, it, vi } from "vitest";
import { openContext } from "../../cli/core/context.ts";
import { CLEANUP_WAITING, GROUND_WAITING, withGroundLock } from "../../cli/core/ground.ts";
import { PREPARE_WAITING, withPrepareLock } from "../../cli/core/prepare.ts";
import { type Backend, run, runPinata } from "../../cli/index.ts";
import { liveLaunches } from "../../launches/index.ts";
import { LauncherError, stateLayout, withFileLockIfFree } from "../../shared/index.ts";
import type { VmPath, VmTarget } from "../../vm/index.ts";
import { hostSessionsDir } from "../../workspace/index.ts";
import { exists } from "../support/temp-dir.ts";
import { createFakeBackend, createHarness, piSessions } from "./harness.ts";

const STOPPING = "pinata: stopping; a step that cannot be interrupted finishes first\n";

const SKIPPING_WAITS =
  "pinata: the cleanup will not wait for other pinata commands; another Ctrl-C ends it within 15 s\n";

const STOPPING_NOW =
  "pinata: stopping now and cleaning up for at most 15 s; the next start removes anything left\n";

const PREPARATION_SIGNALS: NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP"];

const POLL_MS = 5;

const POLLS = 400;

const waitFor = (ready: () => boolean) =>
  vi
    .waitFor(() => expect(ready()).toBe(true), { interval: POLL_MS, timeout: POLL_MS * POLLS })
    .then(
      () => true,
      () => false,
    );

const occurrences = (text: string, part: string) => text.split(part).length - 1;

const never = () => new Promise<never>(() => undefined);

describe("signals from the launch registration to the end of the session", () => {
  it("says once that it stops, aborts the image build at once and leaves nothing", async () => {
    const signals = new EventEmitter();
    const fake = createFakeBackend();
    const counts: number[] = [];
    const listening = () => PREPARATION_SIGNALS.map((name) => signals.listenerCount(name));
    const backend: Backend = {
      ...fake.backend,
      buildImage: (_context, _tag, options) =>
        new Promise((_resolve, reject) => {
          counts.push(...listening());

          options?.signal?.addEventListener("abort", () => reject(new LauncherError("engine: aborted")), {
            once: true,
          });

          signals.emit("SIGINT");
        }),
    };
    const harness = await createHarness({ backend: () => backend });

    harness.deps.signals = signals;

    expect(await run([], harness.deps)).toBe(130);
    expect(counts).toEqual([1, 1, 1]);
    expect(listening()).toEqual([0, 0, 0]);
    expect(occurrences(harness.stderr(), STOPPING)).toBe(1);
    expect(occurrences(harness.stderr(), STOPPING_NOW)).toBe(0);
    expect(harness.exits).toEqual([]);
    expect(fake.builds).toEqual([]);
    expect(fake.containers.size).toBe(0);
    expect(await liveLaunches(harness.stateDir)).toEqual([]);
    expect(await exists(stateLayout(harness.stateDir).imageRecord)).toBe(false);
    expect(
      (await withFileLockIfFree(stateLayout(harness.stateDir).buildLock, async () => undefined)).busy,
    ).toBe(false);
  });

  it("finishes any other step on a first signal and stops before the next", async () => {
    const signals = new EventEmitter();
    const fake = createFakeBackend();
    const backend: Backend = {
      ...fake.backend,
      createContainer: async (spec) => {
        signals.emit("SIGTERM");

        await sleep(20);

        return fake.backend.createContainer(spec);
      },
    };
    const harness = await createHarness({ backend: () => backend });

    harness.deps.signals = signals;

    expect(await run([], harness.deps)).toBe(143);
    expect(fake.created).toHaveLength(1);
    expect(piSessions(fake)).toEqual([]);
    expect(occurrences(harness.stderr(), STOPPING)).toBe(1);
    expect(harness.exits).toEqual([]);
    expect(fake.containers.size).toBe(0);
    expect(await liveLaunches(harness.stateDir)).toEqual([]);
  });

  it("stops waiting for a hung step on a second signal, cleans up and exits with the signal's code", async () => {
    const signals = new EventEmitter();
    const fake = createFakeBackend();
    const backend: Backend = {
      ...fake.backend,
      createContainer: () => {
        signals.emit("SIGINT");

        signals.emit("SIGTERM");

        signals.emit("SIGINT");

        return never();
      },
    };
    const harness = await createHarness({ backend: () => backend });

    harness.deps.signals = signals;

    expect(await run([], harness.deps)).toBe(143);
    expect(harness.exits).toEqual([]);
    expect(occurrences(harness.stderr(), STOPPING)).toBe(1);
    expect(occurrences(harness.stderr(), STOPPING_NOW)).toBe(1);
    expect(PREPARATION_SIGNALS.map((name) => signals.listenerCount(name))).toEqual([0, 0, 0]);
    expect(await liveLaunches(harness.stateDir)).toEqual([]);
  });

  it("exits with the signal's code 15 s after a second signal when the cleanup hangs", async () => {
    const signals = new EventEmitter();
    const fake = createFakeBackend();
    let signalled: () => void = () => undefined;
    let stoppedNow = false;
    const stopped = new Promise<void>((resolve) => {
      signalled = resolve;
    });
    const backend: Backend = {
      ...fake.backend,
      createContainer: () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

        signals.emit("SIGINT");

        signals.emit("SIGINT");

        stoppedNow = true;

        signalled();

        return never();
      },
      removeContainer: never,
      stopContainer: never,
      findContainers: async (labels) => (stoppedNow ? never() : fake.backend.findContainers(labels)),
      listOtherInstallSessions: async () => (stoppedNow ? never() : fake.backend.listOtherInstallSessions()),
    };
    const harness = await createHarness({ backend: () => backend });

    harness.deps.signals = signals;

    void run([], harness.deps);

    await stopped;

    try {
      vi.advanceTimersByTime(14_999);

      expect(harness.exits).toEqual([]);

      vi.advanceTimersByTime(1);

      expect(harness.exits).toEqual([130]);
      expect(occurrences(harness.stderr(), STOPPING_NOW)).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("removes its preparation signal handler while pi runs, leaving only the one that stops pi", async () => {
    const signals = new EventEmitter();
    const fake = createFakeBackend();
    const counts: number[] = [];
    const backend: Backend = {
      ...fake.backend,
      exec: async (spec, io) => {
        if (spec.env.PINATA_LAUNCH_ID !== undefined) {
          counts.push(signals.listenerCount("SIGINT"));
        }

        return fake.backend.exec(spec, io);
      },
    };
    const harness = await createHarness({ backend: () => backend });

    harness.deps.signals = signals;

    expect(await run([], harness.deps)).toBe(0);
    expect(counts).toEqual([1]);
  });

  it("ends the waits for the ground lock on Ctrl-C, and the cleanup wait at the end of the session on a second Ctrl-C", async () => {
    const signals = new EventEmitter();
    const harness = await createHarness({ backend: () => createFakeBackend().backend });
    const holder = { entered: (): void => undefined, release: (): void => undefined };
    const entered = new Promise<void>((resolve) => {
      holder.entered = resolve;
    });
    const released = new Promise<void>((resolve) => {
      holder.release = resolve;
    });
    const holding = withGroundLock({ stateDir: harness.stateDir }, () => {
      holder.entered();

      return released;
    });

    harness.deps.signals = signals;

    await entered;

    const code = run([], harness.deps);

    await waitFor(() => occurrences(harness.stderr(), GROUND_WAITING) >= 2);

    signals.emit("SIGINT");

    await waitFor(() => harness.stderr().includes(CLEANUP_WAITING));

    expect(harness.stderr()).toContain(`${CLEANUP_WAITING}; Ctrl-C leaves this cleanup to the next start\n`);

    signals.emit("SIGINT");

    const outcome = await Promise.race([code, sleep(3000).then(() => "still waiting")]);

    holder.release();

    await holding;

    await code;

    expect(outcome).toBe(130);
    expect(harness.exits).toEqual([]);
    expect(occurrences(harness.stderr(), STOPPING_NOW)).toBe(1);
  });

  it("ends a lock wait of the session's end on a first Ctrl-C, skipping that cleanup, and keeps pi's exit code", async () => {
    const signals = new EventEmitter();
    const fake = createFakeBackend();
    const holder = { release: (): void => undefined, holding: Promise.resolve() };
    const released = new Promise<void>((resolve) => {
      holder.release = resolve;
    });
    const backend: Backend = {
      ...fake.backend,
      exec: async (spec, io) => {
        if (spec.env.PINATA_LAUNCH_ID !== undefined) {
          const entered = new Promise<void>((resolve) => {
            holder.holding = withGroundLock({ stateDir: harness.stateDir }, () => {
              resolve();

              return released;
            });
          });

          await entered;
        }

        return fake.backend.exec(spec, io);
      },
    };
    const harness = await createHarness({ backend: () => backend });

    harness.deps.signals = signals;

    const code = run([], harness.deps);

    await waitFor(() => harness.stderr().includes(CLEANUP_WAITING));

    signals.emit("SIGINT");

    const outcome = await Promise.race([code, sleep(3000).then(() => "still waiting")]);

    holder.release();

    await holder.holding;

    await code;

    expect(outcome).toBe(0);
    expect(harness.exits).toEqual([]);
    expect(occurrences(harness.stderr(), SKIPPING_WAITS)).toBe(1);
    expect(occurrences(harness.stderr(), STOPPING)).toBe(0);
    expect(occurrences(harness.stderr(), STOPPING_NOW)).toBe(0);
    expect(PREPARATION_SIGNALS.map((name) => signals.listenerCount(name))).toEqual([0, 0, 0]);
  });

  it("exits on a signal while it waits for the prepare lock, with nothing registered and no handler left", async () => {
    const signals = new EventEmitter();
    const fake = createFakeBackend();
    const harness = await createHarness({ backend: () => fake.backend });
    const { context } = await openContext(harness.deps, "host");
    const lock = { stateDir: harness.stateDir, repoHash: context.repoHash, progress: () => undefined };
    const holder = { entered: (): void => undefined, release: (): void => undefined };
    const entered = new Promise<void>((resolve) => {
      holder.entered = resolve;
    });
    const released = new Promise<void>((resolve) => {
      holder.release = resolve;
    });
    const holding = withPrepareLock(lock, () => {
      holder.entered();

      return released;
    });

    harness.deps.signals = signals;

    await entered;

    const code = run([], harness.deps);

    await waitFor(() => harness.stderr().includes(PREPARE_WAITING));

    signals.emit("SIGTERM");

    const outcome = await Promise.race([code, sleep(3000).then(() => "still waiting")]);

    holder.release();

    await holding;

    expect(outcome).toBe(143);
    expect(occurrences(harness.stderr(), STOPPING)).toBe(1);
    expect(await liveLaunches(harness.stateDir)).toEqual([]);
    expect(PREPARATION_SIGNALS.map((name) => signals.listenerCount(name))).toEqual([0, 0, 0]);
    expect(fake.builds).toEqual([]);
  });

  it("refuses a mount table that cannot work before it touches the VM, the image or the relay", async () => {
    const fake = createFakeBackend();
    const touched: string[] = [];
    const backend: Backend = {
      ...fake.backend,
      vm: {
        ...fake.backend.vm,
        ensureRunning: async () => {
          touched.push("vm");
        },
      },
      resolveImage: async (reference) => {
        touched.push("image");

        return fake.backend.resolveImage(reference);
      },
      prepareRelay: async (request) => {
        touched.push("relay");

        return fake.backend.prepareRelay(request);
      },
    };
    const harness = await createHarness({ backend: () => backend });
    const source = join(harness.root, "reference");

    await mkdir(source);

    await harness.writeJson(harness.userConfigFile, {
      mounts: { binds: [{ source, target: join(harness.repoRoot, "reference") }] },
    });

    expect(await run([], harness.deps)).toBe(1);
    expect(harness.stderr()).toContain("inside one another, refusing");
    expect(touched).toEqual([]);
    expect(await liveLaunches(harness.stateDir)).toEqual([]);
  });
});

describe("the VM shares", () => {
  it("creates the host session dir before the VM is asked to share it", async () => {
    const fake = createFakeBackend();
    const asked: { shared?: VmPath[]; existed?: boolean } = {};
    const harness = await createHarness({
      backend: () => ({
        ...fake.backend,
        vm: {
          ...fake.backend.vm,
          reconcile: async ({ needs }) => {
            asked.shared = needs;
            asked.existed = await exists(hostSessionsDir(harness.hostAgentDir, harness.repoRoot));
          },
        },
      }),
    });

    expect(await run([], harness.deps)).toBe(0);
    expect(asked.existed).toBe(true);
    expect(asked.shared?.map((need) => need.path)).toContain(join(harness.hostAgentDir, "sessions"));
  });
});

describe("the VM size", () => {
  const sizedHarness = async () => {
    const fake = createFakeBackend();
    const asked: { targets: VmTarget[]; busy: number[]; started: Array<VmTarget | undefined> } = {
      targets: [],
      busy: [],
      started: [],
    };
    const harness = await createHarness({
      backend: () => ({
        ...fake.backend,
        vm: {
          ...fake.backend.vm,
          ensureRunning: async (_report, _shares, size) => {
            asked.started.push(size);
          },
          reconcile: async ({ size }, options) => {
            asked.targets.push(size);
            asked.busy.push((await options.busy()).count);

            options.report("restarting the sandbox VM to change its size to 6 CPUs");
          },
        },
      }),
    });

    return { harness, asked };
  };

  it("asks the VM for the size vm sets with its shares, with no other launch counted as busy", async () => {
    const { harness, asked } = await sizedHarness();

    await harness.writeJson(harness.userConfigFile, { vm: { cpus: 6, memoryGiB: 8, diskGiB: 80 } });

    expect(await run([], harness.deps)).toBe(0);
    expect(asked).toEqual({
      targets: [{ cpus: 6, memoryGiB: 8, diskGiB: 80 }],
      busy: [0],
      started: [{ cpus: 6, memoryGiB: 8, diskGiB: 80 }],
    });
    expect(harness.stderr()).toContain("pinata: restarting the sandbox VM to change its size to 6 CPUs\n");
  });

  it("refuses a vm above what this Mac has before it starts or stops the VM", async () => {
    const { harness, asked } = await sizedHarness();

    await harness.writeJson(harness.userConfigFile, { vm: { cpus: 12, memoryGiB: 31 } });

    expect(await run([], harness.deps)).toBe(1);
    expect(harness.stderr()).toContain(
      [
        "pinata: config: vm.cpus 12 is more than the 8 CPUs of this Mac; config: vm.memoryGiB 31 is more than the 30 GiB this Mac can give the VM (32 GiB, less 2 for macOS)",
        `  hint: lower it in ${harness.userConfigFile}, or run pinata init to choose a size`,
      ].join("\n"),
    );
    expect(asked).toEqual({ targets: [], busy: [], started: [] });
  });

  it("counts the services' memory against the automatic VM size when vm.memoryGiB is unset", async () => {
    const { harness, asked } = await sizedHarness();
    const services = [
      { name: "db", command: ["db"], memoryGiB: 7 },
      { name: "cache", command: ["cache"], memoryGiB: 4 },
    ];

    await harness.writeJson(harness.userConfigFile, { services });

    expect(await run([], harness.deps)).toBe(1);
    expect(harness.stderr()).toContain(
      [
        "pinata: config: the services' memoryGiB 11 is larger than the 10 GiB the VM gets by default on this Mac (vm.memoryGiB is not set); the agent and every service share the VM",
        `  hint: set vm.memoryGiB in ${harness.userConfigFile}, or run pinata init to choose a size`,
      ].join("\n"),
    );
    expect(asked).toEqual({ targets: [], busy: [], started: [] });
  });

  it("has the doctor start a stopped VM at the size vm sets, without resizing a running one", async () => {
    const { harness, asked } = await sizedHarness();

    await harness.writeJson(harness.userConfigFile, { vm: { cpus: 6 } });

    await runPinata(["doctor"], harness.deps);

    expect(asked.targets).toEqual([]);
    expect(asked.started).toEqual([{ cpus: 6 }]);
  });
});

describe("the launch registration", () => {
  it("counts the launch from the VM stage on, leaves it out of its own share check, and ends it when a stage fails", async () => {
    const fake = createFakeBackend();
    const seen: { running?: number; busy?: number } = {};
    const harness = await createHarness({
      backend: () => ({
        ...fake.backend,
        vm: {
          ...fake.backend.vm,
          ensureRunning: async () => {
            seen.running = (await liveLaunches(harness.stateDir)).length;
          },
          reconcile: async (_wanted, options) => {
            seen.busy = (await options.busy()).count;

            throw new LauncherError("the share failed", "share it by hand");
          },
        },
      }),
    });

    expect(await run([], harness.deps)).toBe(1);
    expect(seen).toEqual({ running: 1, busy: 0 });
    expect(await liveLaunches(harness.stateDir)).toEqual([]);
    expect(harness.stderr()).toContain("pinata: the share failed\n  hint: share it by hand\n");
  });
});
