import { EventEmitter } from "node:events";
import { lstat, readdir, readFile, utimes } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import { openContext } from "../../cli/core/context.ts";
import { CLEANUP_WAITING } from "../../cli/core/ground.ts";
import { beginLaunch, finishLaunch } from "../../cli/core/launches.ts";
import { withPrepareLock } from "../../cli/core/prepare.ts";
import { run, runPinata } from "../../cli/index.ts";
import { LABELS } from "../../engine/index.ts";
import { liveLaunches, registerLaunch } from "../../launches/index.ts";
import { processMark, sha256Hex, stateLayout } from "../../shared/index.ts";
import { FAKE_NETWORK } from "../support/fake-backend.ts";
import { exists } from "../support/temp-dir.ts";
import { createFakeBackend, createHarness, fakeHarness, piSessions, sweepNow } from "./harness.ts";

const OTHER_LAUNCH = "00000000000000aa";

const filesUnder = async (dir: string): Promise<string[]> => {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const nested = await Promise.all(
    entries.map((entry) =>
      entry.isDirectory()
        ? filesUnder(join(dir, entry.name)).then((files) => [join(dir, entry.name), ...files])
        : Promise.resolve([join(dir, entry.name)]),
    ),
  );

  return nested.flat();
};

const launchesShown = async (harness: Awaited<ReturnType<typeof createHarness>>) => {
  await runPinata(["status"], harness.deps);

  return harness
    .stdout()
    .split("\n")
    .findLast((line) => line.startsWith("  Launches:"));
};

describe("the end of a session", () => {
  it("leaves the engine and the state dir in their steady state after the last session exits", async () => {
    const { fake, harness } = await fakeHarness();
    const repo = sha256Hex(harness.repoRoot);

    expect(await run([], harness.deps)).toBe(0);

    const before = await filesUnder(harness.stateDir);

    expect(await run([], harness.deps)).toBe(0);

    const files = stateLayout(harness.stateDir).repo(repo);
    const token = stateLayout(harness.stateDir).proxy.token;
    const [created] = fake.created;
    const left = await filesUnder(harness.stateDir);

    expect(created?.spec?.env.HTTPS_PROXY).toBe("http://pinata-proxy:3128");
    expect(fake.containers.size).toBe(0);
    expect(fake.relays.size).toBe(0);
    expect([...fake.networks.keys()]).toEqual([]);
    expect(harness.proxyStops()).toBe(2);
    expect(left).toEqual(before);
    expect(left).not.toContain(token);
    expect(left.filter((path) => /\/git\/[0-9a-f]{16}$/.test(path))).toEqual([]);
    expect(await lstat(join(harness.repoRoot, ".git", "commondir")).catch(() => undefined)).toBeUndefined();
    expect(await readFile(files.record, "utf8")).toContain(harness.repoRoot);
  });

  it("removes its own container at the end, and the relay, network and proxy only after the last session of the install", async () => {
    const { fake, harness } = await fakeHarness();

    await registerLaunch(harness.stateDir, {
      ...(await processMark()),
      launchId: "0123456789abcdef",
      pid: process.pid,
      repoHash: "d".repeat(64),
      startedAt: 1,
    });

    await run([], harness.deps);

    expect(fake.created).toHaveLength(1);
    expect(fake.containers.size).toBe(0);
    expect(fake.relays.size).toBe(1);
    expect(fake.networks.has(FAKE_NETWORK)).toBe(true);
    expect(harness.proxyStops()).toBe(0);
  });

  it("releases the proxy when the engine is gone at the end, and the next sweep removes the container", async () => {
    const fake = createFakeBackend();
    const engine = { up: true };
    const backend: typeof fake.backend = {
      ...fake.backend,
      detect: async () => (engine.up ? { available: true } : { available: false, reason: "gone" }),
      exec: async (spec, io) => {
        if (spec.env.PINATA_LAUNCH_ID !== undefined) {
          engine.up = false;
        }

        return fake.backend.exec(spec, io);
      },
    };
    const harness = await createHarness({ backend: () => backend });

    expect(await run([], harness.deps)).toBe(0);
    expect(fake.containers.size).toBe(1);
    expect(harness.proxyStops()).toBe(1);
    expect(await exists(stateLayout(harness.stateDir).proxy.token)).toBe(false);

    engine.up = true;

    expect(await sweepNow(harness.deps)).toBe(0);
    expect(fake.containers.size).toBe(0);
  });
});

describe("the cleanup at the end of a folder's last session", () => {
  it("lets a launch of another folder register while the cleanup is slow", async () => {
    const fake = createFakeBackend();
    const cleanup = { ending: false, entered: (): void => undefined, open: (): void => undefined };
    const entered = new Promise<void>((resolve) => {
      cleanup.entered = resolve;
    });
    const opened = new Promise<void>((resolve) => {
      cleanup.open = resolve;
    });
    const harness = await createHarness({
      backend: () => ({
        ...fake.backend,
        findContainers: async (labels) => {
          if (cleanup.ending && labels[LABELS.repoHash] !== undefined) {
            cleanup.entered();

            await opened;
          }

          return fake.backend.findContainers(labels);
        },
      }),
    });
    const own = await openContext(harness.deps, "host");
    const launch = await beginLaunch(harness.deps, own.context, () => undefined);

    cleanup.ending = true;

    const finished = finishLaunch(harness.deps, own.context, harness.deps.backend(), {
      launch,
      signal: new AbortController().signal,
    });

    await entered;

    const other = await openContext({ ...harness.deps, cwd: harness.deps.home }, "host");
    const begun = await Promise.race([
      beginLaunch(harness.deps, other.context, () => undefined).then(() => "registered"),
      sleep(2000).then(() => "blocked"),
    ]);

    cleanup.open();

    await finished;

    expect(begun).toBe("registered");
    expect((await liveLaunches(harness.stateDir)).map((entry) => entry.repoHash)).toEqual([
      other.context.repoHash,
    ]);
  });

  it("waits for a host pi job's sweep holding the folder's prepare lock, says so, then cleans the folder", async () => {
    const { fake, harness } = await fakeHarness();
    const own = await openContext(harness.deps, "host");
    const leftover = fake.addContainer({
      name: "pinata-leftover",
      labels: { [LABELS.managed]: "true", [LABELS.role]: "agent", [LABELS.repoHash]: own.context.repoHash },
      state: "stopped",
      image: "x",
    });
    const release = { now: (): void => undefined };
    const held = new Promise<void>((resolve) => {
      release.now = resolve;
    });

    const launch = await beginLaunch(harness.deps, own.context, () => undefined);
    const lock = { stateDir: harness.stateDir, repoHash: own.context.repoHash, progress: () => undefined };
    const sweeping = withPrepareLock(lock, () => held);

    await sleep(20);

    const finished = finishLaunch(harness.deps, own.context, harness.deps.backend(), {
      launch,
      signal: new AbortController().signal,
    });

    await sleep(300);

    expect(fake.containers.has(leftover)).toBe(true);
    expect(harness.stderr()).toContain(CLEANUP_WAITING);

    release.now();

    await sweeping;

    await finished;

    expect(fake.containers.has(leftover)).toBe(false);
  });
});

describe("the sweep of what a killed launcher left", () => {
  it("removes the sandbox of another repository whose launcher is gone and its pid reused, at the next launch, and keeps a container without a role", async () => {
    const { fake, harness } = await fakeHarness();
    const orphan = "b".repeat(64);
    const layout = stateLayout(harness.stateDir);

    await harness.writeJson(join(layout.launches, "00000000000000ee.json"), {
      launchId: "00000000000000ee",
      ...(await processMark()),
      start: "Thu-Jan-1-00:00:00-1970",
      repoHash: orphan,
      startedAt: 1,
    });

    await harness.writeJson(layout.proxy.token, "token");

    const id = fake.addContainer({
      name: `pinata-${orphan.slice(0, 12)}`,
      labels: {
        [LABELS.managed]: "true",
        [LABELS.role]: "agent",
        [LABELS.repoHash]: orphan,
        [LABELS.launchId]: "00000000000000ee",
      },
      state: "running",
      image: "x",
    });
    const roleless = fake.addContainer({
      name: "pinata-build-step",
      labels: { [LABELS.managed]: "true", [LABELS.repoHash]: orphan },
      state: "running",
      image: "x",
    });

    expect(await run([], harness.deps)).toBe(0);
    expect(fake.containers.has(id)).toBe(false);
    expect(fake.containers.has(roleless)).toBe(true);
    expect(fake.networks.has(FAKE_NETWORK)).toBe(false);
    expect(harness.proxyStops()).toBe(1);
    expect(await exists(layout.proxy.token)).toBe(false);
  });

  it("keeps the sandbox of another repository while its launcher runs, even when its entry is hours old after a sleep", async () => {
    const { fake, harness } = await fakeHarness();
    const other = "c".repeat(64);
    const old = new Date(Date.now() - 6 * 60 * 60 * 1000);

    await registerLaunch(harness.stateDir, {
      launchId: "00000000000000ff",
      ...(await processMark()),
      repoHash: other,
      startedAt: 1,
    });

    await utimes(join(stateLayout(harness.stateDir).launches, "00000000000000ff.json"), old, old);

    const id = fake.addContainer({
      name: `pinata-${other.slice(0, 12)}`,
      labels: {
        [LABELS.managed]: "true",
        [LABELS.role]: "agent",
        [LABELS.repoHash]: other,
        [LABELS.launchId]: "00000000000000ff",
      },
      state: "running",
      image: "x",
    });

    expect(await run([], harness.deps)).toBe(0);
    expect(fake.containers.has(id)).toBe(true);
    expect(fake.networks.has(FAKE_NETWORK)).toBe(true);
    expect(harness.proxyStops()).toBe(0);
  });
});

describe("a config change while other sessions of the repository are live", () => {
  it("applies to the next launch at once, in a container of its own", async () => {
    const { fake, harness } = await fakeHarness();

    await registerLaunch(harness.stateDir, {
      launchId: OTHER_LAUNCH,
      repoHash: sha256Hex(harness.repoRoot),
      startedAt: 1,
      ...(await processMark()),
    });

    expect(await run([], harness.deps)).toBe(0);

    await harness.writeJson(harness.userConfigFile, { env: { allow: ["EDITOR"] } });

    harness.deps.env.EDITOR = "vi";

    expect(await run([], harness.deps)).toBe(0);
    expect(fake.created).toHaveLength(2);
    expect(piSessions(fake).at(-1)?.spec.env.EDITOR).toBe("vi");
  });
});

describe("a signal while the sandbox is being prepared", () => {
  it("creates no container when Ctrl-C arrives during the image build, and ends the session only after the build", async () => {
    const signals = new EventEmitter();
    const fake = createFakeBackend();
    const sessionsWhenBuilt: number[] = [];
    const harness = await createHarness({
      backend: () => ({
        ...fake.backend,
        buildImage: async (...args: Parameters<typeof fake.backend.buildImage>) => {
          signals.emit("SIGINT");

          await sleep(50);

          sessionsWhenBuilt.push((await liveLaunches(harness.stateDir)).length);

          return fake.backend.buildImage(...args);
        },
      }),
    });

    harness.deps.signals = signals;

    expect(await run([], harness.deps)).toBe(130);
    expect(sessionsWhenBuilt).toEqual([1]);
    expect(fake.containers.size).toBe(0);
    expect(await launchesShown(harness)).toBe("  Launches:    none");
  });
});
