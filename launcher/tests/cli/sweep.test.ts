import { spawnSync } from "node:child_process";
import { chmod, mkdir, readdir, readFile, realpath, rm, utimes, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { describe, expect, it } from "vitest";
import { settleDeadLaunches } from "../../cli/core/markers.ts";
import { sweepAfterDeadLaunchers, sweepOrphans } from "../../cli/core/sweep.ts";
import { type Backend, runPinata } from "../../cli/index.ts";
import { LABELS } from "../../engine/index.ts";
import { readGrants } from "../../grants/index.ts";
import { endLaunch, liveLaunches, newLaunchId, registerLaunch } from "../../launches/index.ts";
import {
  launcherEntry,
  processMark,
  repoRecordOf,
  sha256Hex,
  stateLayout,
  writeRepoRecord,
} from "../../shared/index.ts";
import { hostSessionsDir } from "../../workspace/index.ts";
import { exists, tempDir } from "../support/temp-dir.ts";
import { createFakeBackend, createHarness, fakeHarness, sweepNow, unreachable } from "./harness.ts";

const DEAD_PID = 2 ** 22 + 4321;

describe("the sweep of a repository no launch uses", () => {
  it("says so when the engine side fails", async () => {
    const fake = createFakeBackend();
    const backend: Backend = {
      ...fake.backend,
      findContainers: async (labels) => {
        if (labels[LABELS.repoHash] !== undefined) {
          throw new Error("engine busy");
        }

        return fake.backend.findContainers(labels);
      },
    };
    const harness = await createHarness({ backend: () => backend });
    const root = join(await realpath(tempDir("failed-engine")), "repo");
    const hash = sha256Hex(root);

    await mkdir(root, { recursive: true });

    await harness.writeJson(stateLayout(harness.stateDir).repo(hash).record, { root });

    fake.addContainer({
      name: "pinata-failed-engine",
      labels: { [LABELS.managed]: "true", [LABELS.role]: "agent", [LABELS.repoHash]: hash },
      state: "stopped",
      image: "x",
    });

    expect(await sweepNow(harness.deps)).toBe(0);
    expect(harness.stderr()).toContain("the sandbox containers were not removed: engine busy");
  });
});

describe("the sweep of what is left in the state dir", () => {
  it("keeps a repository under a mount point that is not mounted, though its empty folder is there", async () => {
    const { fake, harness } = await fakeHarness();
    const mountRoot = join(await realpath(tempDir("volumes")), "share");
    const root = join(mountRoot, "repo");
    const hash = sha256Hex(root);
    const files = stateLayout(harness.stateDir).repo(hash);

    await mkdir(mountRoot);

    await harness.writeJson(files.record, { root, mountRoot });

    await fake.backend.ensureVolume("pinata-agent-volume-root");

    expect(await sweepNow(harness.deps)).toBe(0);
    expect(await repoRecordOf(harness.stateDir, hash)).toEqual({ root, mountRoot });
    expect(fake.volumes.has("pinata-agent-volume-root")).toBe(true);
  });

  it("forgets a repository whose folder is gone at the sweep, with its grants, and keeps its volumes", async () => {
    const { fake, harness } = await fakeHarness();
    const root = join(await realpath(tempDir("gone")), "repo");
    const hash = sha256Hex(root);
    const layout = stateLayout(harness.stateDir);

    await harness.writeJson(layout.repo(hash).record, { root });

    await harness.writeJson(layout.gcRecord, { lastRun: harness.deps.now() });

    await harness.writeJson(layout.grants, [
      { host: "gone.test", port: 443, repoHash: hash, createdAt: 1 },
      { host: "kept.test", port: 443, createdAt: 1 },
    ]);

    await fake.backend.ensureVolume("pinata-agent-gone");

    expect(await sweepOrphans(harness.deps, fake.backend)).toEqual([
      `forgot ${root}, which no longer exists`,
    ]);
    expect(await exists(layout.repo(hash).directory)).toBe(false);
    expect((await readGrants(harness.stateDir)).map((grant) => grant.host)).toEqual(["kept.test"]);
    expect(fake.volumes.has("pinata-agent-gone")).toBe(true);

    expect(await sweepNow(harness.deps)).toBe(0);
    expect(fake.volumes.has("pinata-agent-gone")).toBe(true);
  });

  it("keeps a repository whose root cannot be checked for another reason than it is missing", async () => {
    const { harness } = await fakeHarness();
    const locked = await realpath(tempDir("locked"));
    const root = join(locked, "inner", "repo");
    const hash = sha256Hex(root);
    const files = stateLayout(harness.stateDir).repo(hash);

    await mkdir(root, { recursive: true });

    await harness.writeJson(files.record, { root });

    await chmod(join(locked, "inner"), 0o600);

    try {
      expect(await sweepNow(harness.deps)).toBe(0);
      expect(await repoRecordOf(harness.stateDir, hash)).toEqual({ root });
    } finally {
      await chmod(join(locked, "inner"), 0o700);
    }
  });

  it("removes a host-job folder a killed pinata left once a day, and keeps it between the daily runs", async () => {
    const { fake, harness } = await fakeHarness();
    const layout = stateLayout(harness.stateDir);
    const left = `${layout.mcpLoginDirPrefix}killed`;
    const old = new Date(harness.deps.now() - 2 * 24 * 60 * 60 * 1000);

    await mkdir(left, { recursive: true });

    await utimes(left, old, old);

    await harness.writeJson(layout.gcRecord, { lastRun: harness.deps.now() });

    await sweepOrphans(harness.deps, fake.backend);

    expect(await exists(left)).toBe(true);

    expect(await sweepNow(harness.deps)).toBe(0);
    expect(await exists(left)).toBe(false);
  });

  it("records the mount point a repository root lies on", async () => {
    const harness = await createHarness();
    const hash = sha256Hex("/dev");

    await writeRepoRecord(harness.stateDir, hash, "/dev");

    expect(await repoRecordOf(harness.stateDir, hash)).toEqual({ root: "/dev", mountRoot: "/dev" });
    expect(
      JSON.parse(await readFile(stateLayout(harness.stateDir).repo(sha256Hex("/dev")).record, "utf8")),
    ).toEqual({ root: "/dev", mountRoot: "/dev" });
  });

  it("removes the entry a killed launcher left", async () => {
    const { harness } = await fakeHarness();
    const hash = sha256Hex(harness.repoRoot);
    const entry = join(stateLayout(harness.stateDir).launches, `${newLaunchId()}.json`);

    await harness.writeJson(stateLayout(harness.stateDir).repo(hash).record, { root: harness.repoRoot });

    await harness.writeJson(entry, {
      launchId: "0".repeat(16),
      pid: DEAD_PID,
      boot: 1,
      start: "never",
      repoHash: hash,
      startedAt: 1,
    });

    expect(await sweepNow(harness.deps)).toBe(0);
    expect(await exists(entry)).toBe(false);
    expect(await liveLaunches(harness.stateDir)).toEqual([]);
  });

  it("removes the container of an ended launch while another launch of the repository runs", async () => {
    const { fake, harness } = await fakeHarness();
    const hash = sha256Hex(harness.repoRoot);
    const live = { launchId: newLaunchId(), repoHash: hash, startedAt: 1, ...(await processMark()) };
    const container = (launchId?: string) =>
      fake.addContainer({
        name: `pinata-repo-${launchId ?? "none"}`,
        labels: {
          [LABELS.managed]: "true",
          [LABELS.role]: "agent",
          [LABELS.repoHash]: hash,
          ...(launchId === undefined ? {} : { [LABELS.launchId]: launchId }),
        },
        state: "running",
        image: "x",
      });

    await harness.writeJson(stateLayout(harness.stateDir).repo(hash).record, { root: harness.repoRoot });

    await registerLaunch(harness.stateDir, live);

    const kept = container(live.launchId);
    const ended = container(newLaunchId());
    const unlabelled = container();

    expect(await sweepNow(harness.deps)).toBe(0);
    expect(fake.containers.has(kept)).toBe(true);
    expect(fake.containers.has(ended)).toBe(false);
    expect(fake.containers.has(unlabelled)).toBe(false);
  });

  it("never takes a pod or a service of a running repository for an ended launch", async () => {
    const { fake, harness } = await fakeHarness();
    const hash = sha256Hex(harness.repoRoot);
    const live = { launchId: newLaunchId(), repoHash: hash, startedAt: 1, ...(await processMark()) };
    const companion = (role: string) =>
      fake.addContainer({
        name: `pinata-repo-${role}`,
        labels: {
          [LABELS.managed]: "true",
          [LABELS.repoHash]: hash,
          [LABELS.role]: role,
          [LABELS.launchId]: newLaunchId(),
        },
        state: "running",
        image: "x",
      });

    await harness.writeJson(stateLayout(harness.stateDir).repo(hash).record, { root: harness.repoRoot });

    await registerLaunch(harness.stateDir, live);

    const pod = companion("pod");
    const service = companion("service");

    expect(await sweepNow(harness.deps)).toBe(0);
    expect(fake.containers.has(pod)).toBe(true);
    expect(fake.containers.has(service)).toBe(true);
  });

  it("removes a repository's session, pod and relay, the session with a short stop", async () => {
    const { fake, harness } = await fakeHarness();
    const orphan = "e".repeat(64);
    const repo = { [LABELS.managed]: "true", [LABELS.repoHash]: orphan };
    const agent = fake.addContainer({
      name: "agent",
      labels: { ...repo, [LABELS.role]: "agent" },
      state: "running",
      image: "x",
    });
    const pod = fake.addContainer({
      name: "pod",
      labels: { ...repo, [LABELS.role]: "pod" },
      state: "running",
      image: "pod",
    });

    await fake.backend.prepareRelay({ hostPort: 3128, imageId: "relay", preamble: "PINATA test" });

    expect(await sweepNow(harness.deps)).toBe(0);
    expect(fake.stops).toContainEqual({ id: agent, timeoutSeconds: 3 });
    expect(fake.containers.size).toBe(0);
    expect(harness.stdout()).toContain(`removed container agent (${agent})`);
    expect(harness.stdout()).toContain(`removed container pod (${pod})`);
    expect(harness.stdout()).toContain("removed relay ");
  });

  it("forgets a repository it knows only from engine labels once its sandbox is removed", async () => {
    const { fake, harness } = await fakeHarness();
    const orphan = "d".repeat(64);
    const id = fake.addContainer({
      name: `pinata-${orphan.slice(0, 12)}`,
      labels: { [LABELS.managed]: "true", [LABELS.role]: "agent", [LABELS.repoHash]: orphan },
      state: "running",
      image: "x",
    });

    expect(await sweepNow(harness.deps)).toBe(0);
    expect(fake.containers.has(id)).toBe(false);
    expect(await exists(stateLayout(harness.stateDir).repo(orphan).directory)).toBe(false);
  });
});

describe("the session markers of an ended launch", () => {
  const setup = async (options: { failRemoval?: boolean } = {}) => {
    const fake = createFakeBackend();
    const backend: Backend = options.failRemoval
      ? { ...fake.backend, removeContainer: async () => Promise.reject(new Error("engine busy")) }
      : fake.backend;
    const harness = await createHarness({ backend: () => backend });
    const hash = sha256Hex(harness.repoRoot);
    const live = { launchId: newLaunchId(), repoHash: hash, startedAt: 1, ...(await processMark()) };
    const ended = newLaunchId();
    const dir = join(harness.hostAgentDir, "sessions", "--repo--");
    const markers = join(dir, ".pi-prune", "sandbox");
    const host = join(dir, ".pi-prune", "host");

    await mkdir(markers, { recursive: true });

    await mkdir(host, { recursive: true });

    await Promise.all(
      [
        join(markers, `${ended}.7.a.jsonl`),
        join(markers, `${ended}.8.b.jsonl`),
        join(markers, `${live.launchId}.7.a.jsonl`),
        join(host, `7.a.jsonl`),
      ].map((path) => writeFile(path, "")),
    );

    await harness.writeJson(stateLayout(harness.stateDir).repo(hash).record, { root: harness.repoRoot });

    await registerLaunch(harness.stateDir, live);

    const add = (launchId: string, sessionDir: string = dir) =>
      fake.addContainer({
        name: `pinata-repo-${launchId}`,
        labels: {
          [LABELS.managed]: "true",
          [LABELS.role]: "agent",
          [LABELS.repoHash]: hash,
          [LABELS.launchId]: launchId,
          [LABELS.sessionDir]: sessionDir,
        },
        state: "running",
        image: "x",
      });

    return { fake, harness, live, ended, dir, markers, host, add };
  };

  it("are removed once the container is gone, and the other launch's and host pi's stay", async () => {
    const { fake, harness, live, ended, dir, markers, host, add } = await setup();

    add(live.launchId, dir);

    const id = add(ended, dir);

    expect(await sweepNow(harness.deps)).toBe(0);
    expect(fake.containers.has(id)).toBe(false);
    expect(await readdir(markers)).toEqual([`${live.launchId}.7.a.jsonl`]);
    expect(await readdir(host)).toEqual(["7.a.jsonl"]);
    expect(harness.stdout()).toContain(`removed container pinata-repo-${ended} (${id}) of an ended launch`);
  });

  it("stay, and the notice says so, when the container was not removed", async () => {
    const { harness, live, ended, dir, markers, add } = await setup({ failRemoval: true });

    add(live.launchId, dir);

    const id = add(ended, dir);

    expect(await sweepNow(harness.deps)).toBe(0);
    expect((await readdir(markers)).sort()).toEqual(
      [`${ended}.7.a.jsonl`, `${ended}.8.b.jsonl`, `${live.launchId}.7.a.jsonl`].sort(),
    );
    expect(harness.stderr()).toContain(
      `pinata: warning: container pinata-repo-${ended} (${id}) of an ended launch was not removed, its session markers stay: engine busy`,
    );
    expect(harness.stdout()).not.toContain(`pinata-repo-${ended}`);
  });

  it("make pinata stop say it cleaned up only when the container was removed", async () => {
    const removed = await setup();
    const failed = await setup({ failRemoval: true });

    [removed, failed].forEach(({ live, ended, add }) => {
      add(live.launchId);

      add(ended);
    });

    expect(await runPinata(["stop"], removed.harness.deps)).toBe(0);
    expect(await runPinata(["stop"], failed.harness.deps)).toBe(0);
    expect(removed.harness.stdout()).toContain("ok Cleaned up after ended pi sessions");
    expect(failed.harness.stdout()).not.toContain("Cleaned up");
    expect(failed.harness.stderr()).toContain("of an ended launch was not removed, its session markers stay");
  });

  it.each([
    ["an off reason", () => "sessions.host is off"],
    ["a relative path", () => "sessions/--repo--"],
    ["the sessions folder itself", (dir: string) => join(dir, "..")],
    ["a folder two levels down", (dir: string) => join(dir, ".pi-prune")],
    ["a folder outside the agent dir", (dir: string) => join(dir, "..", "..", "..", "sessions", "--repo--")],
  ])("are not touched when the session-dir label is %s", async (_name, label) => {
    const { fake, harness, live, ended, dir, markers, add } = await setup();
    const elsewhere = join(isAbsolute(label(dir)) ? label(dir) : harness.repoRoot, ".pi-prune", "sandbox");
    const planted = join(elsewhere, `${ended}.9.c.jsonl`);

    await mkdir(elsewhere, { recursive: true });

    await writeFile(planted, "");

    const id = add(ended, label(dir));

    add(live.launchId, dir);

    expect(await sweepNow(harness.deps)).toBe(0);
    expect(fake.containers.has(id)).toBe(false);
    expect(await readdir(markers)).toHaveLength(3);
    expect(await exists(planted)).toBe(true);
  });

  it("are not touched when the launch-id label is no plain name", async () => {
    const { harness, live, ended, markers, add } = await setup();

    add(live.launchId);

    add(`${ended}.7`);

    expect(await sweepNow(harness.deps)).toBe(0);
    expect(await readdir(markers)).toHaveLength(3);
  });

  it("are removed with the repository's sandbox once no launch of it is live", async () => {
    const { harness, live, ended, markers, add } = await setup();

    await endLaunch(harness.stateDir, live.launchId);

    add(ended);

    expect(await sweepNow(harness.deps)).toBe(0);
    expect(await readdir(markers)).toEqual([`${live.launchId}.7.a.jsonl`]);
  });
});

describe("the session markers of a launch whose launcher died", () => {
  const setup = async (engineUp = true) => {
    const fake = createFakeBackend();
    const backend: Backend = engineUp
      ? fake.backend
      : { ...fake.backend, detect: async () => ({ available: false, reason: "gone" }) };
    const harness = await createHarness({ backend: () => backend });
    const hash = sha256Hex(harness.repoRoot);
    const dead = {
      launchId: newLaunchId(),
      repoHash: hash,
      startedAt: 1,
      ...(await processMark()),
      pid: DEAD_PID,
    };
    const markers = join(hostSessionsDir(harness.hostAgentDir, harness.repoRoot), ".pi-prune", "sandbox");
    const record = join(stateLayout(harness.stateDir).launches, `${dead.launchId}.json`);
    const foreign = `${"f".repeat(16)}.9.c.jsonl`;

    await mkdir(markers, { recursive: true });

    await Promise.all(
      [`${dead.launchId}.7.a.jsonl`, foreign].map((name) => writeFile(join(markers, name), "")),
    );

    await harness.writeJson(stateLayout(harness.stateDir).repo(hash).record, { root: harness.repoRoot });

    await harness.writeJson(record, dead);

    return { harness, backend, markers, record, foreign };
  };

  it("are removed with its record once the engine shows no container of it, and a foreign id's stay", async () => {
    const { harness, backend, markers, record, foreign } = await setup();

    await sweepOrphans(harness.deps, backend);

    expect(await readdir(markers)).toEqual([foreign]);
    expect(await exists(record)).toBe(false);
  });

  it("ask the engine nothing when no launch is dead", async () => {
    const fake = createFakeBackend();
    const listings: Array<Record<string, string>> = [];
    const backend: Backend = {
      ...fake.backend,
      findContainers: async (labels) => {
        listings.push(labels);

        return fake.backend.findContainers(labels);
      },
    };
    const harness = await createHarness({ backend: () => backend });

    await settleDeadLaunches(harness.deps, backend, []);

    expect(listings).toEqual([]);
  });

  it("stay with its record while the engine does not answer", async () => {
    const { harness, backend, markers, record } = await setup(false);

    await sweepOrphans(harness.deps, backend);

    expect(await readdir(markers)).toHaveLength(2);
    expect(await exists(record)).toBe(true);
  });
});

describe("the janitor's sweep after a launcher died", () => {
  const setup = async (options: { engineUp?: boolean } = {}) => {
    const vmCalls: string[] = [];
    const vm = Object.fromEntries(
      ["ensureRunning", "coverage", "reconcile", "ensureTrust", "inspect", "apply", "size", "stop"].map(
        (name) => [
          name,
          async () => {
            vmCalls.push(name);
          },
        ],
      ),
    );
    const fake = createFakeBackend({ vm });
    const backend = options.engineUp === false ? unreachable(fake.backend) : fake.backend;
    const harness = await createHarness({ backend: () => backend });
    const layout = stateLayout(harness.stateDir);
    const hash = sha256Hex(harness.repoRoot);
    const dead = {
      launchId: newLaunchId(),
      repoHash: hash,
      startedAt: 1,
      ...(await processMark()),
      pid: DEAD_PID,
    };
    const record = join(layout.launches, `${dead.launchId}.json`);
    const agent = (launchId: string, repoHash = hash) =>
      fake.addContainer({
        name: `pinata-repo-${launchId}`,
        labels: {
          [LABELS.managed]: "true",
          [LABELS.role]: "agent",
          [LABELS.repoHash]: repoHash,
          [LABELS.launchId]: launchId,
        },
        state: "running",
        image: "x",
      });

    await harness.writeJson(layout.repo(hash).record, { root: harness.repoRoot });

    await harness.writeJson(record, dead);

    await mkdir(layout.proxy.directory, { recursive: true });

    await writeFile(layout.proxy.token, "a".repeat(64));

    await fake.backend.prepareRelay({ hostPort: 3128, imageId: "relay", preamble: "PINATA test" });

    const ended = agent(dead.launchId);
    const live = async (repoHash = hash) => {
      const launch = { launchId: newLaunchId(), repoHash, startedAt: 2, ...(await processMark()) };

      await registerLaunch(harness.stateDir, launch);

      return { launch, container: agent(launch.launchId, repoHash) };
    };

    return { fake, backend, harness, layout, dead, record, ended, live, vmCalls };
  };

  it("removes the dead launch's container and the idle ground, and leaves the VM and the daily GC alone", async () => {
    const { fake, backend, harness, layout, dead, record, ended, vmCalls } = await setup();

    const lines = await sweepAfterDeadLaunchers(harness.deps, backend);

    expect(lines).toContain(`removed container pinata-repo-${dead.launchId} (${ended})`);
    expect(fake.containers.has(ended)).toBe(false);
    expect(fake.relays.size).toBe(0);
    expect(await exists(record)).toBe(false);
    expect(harness.proxyStops()).toBe(1);
    expect(await exists(layout.proxy.token)).toBe(false);
    expect(await exists(layout.gcRecord)).toBe(false);
    expect(vmCalls).toEqual([]);
  });

  it("does nothing while the engine does not answer", async () => {
    const { fake, backend, harness, layout, record, ended, vmCalls } = await setup({ engineUp: false });

    expect(await sweepAfterDeadLaunchers(harness.deps, backend)).toEqual([]);
    expect(fake.containers.has(ended)).toBe(true);
    expect(await exists(record)).toBe(true);
    expect(harness.proxyStops()).toBe(0);
    expect(await exists(layout.proxy.token)).toBe(true);
    expect(await exists(layout.gcRecord)).toBe(false);
    expect(harness.stdout() + harness.stderr()).toBe("");
    expect(vmCalls).toEqual([]);
  });

  const untouched = async (state: Awaited<ReturnType<typeof setup>>) => {
    const { fake, harness, layout, record, ended, vmCalls } = state;

    expect(fake.containers.has(ended)).toBe(true);
    expect(fake.relays.size).toBe(1);
    expect(await exists(record)).toBe(true);
    expect(harness.proxyStops()).toBe(0);
    expect(await exists(layout.proxy.token)).toBe(true);
    expect(harness.stdout() + harness.stderr()).toBe("");
    expect(vmCalls).toEqual([]);
  };

  it("touches nothing while another launch is registered", async () => {
    const state = await setup();
    const started = await state.live();

    expect(await sweepAfterDeadLaunchers(state.harness.deps, state.backend)).toEqual([]);

    await untouched(state);

    expect(state.fake.containers.has(started.container)).toBe(true);
  });

  it("touches nothing while a recorded pid still runs, even when its marks read as dead", async () => {
    const state = await setup();
    const running = { ...state.dead, launchId: newLaunchId(), pid: process.pid, boot: 1, start: "never" };
    const entry = join(state.layout.launches, `${running.launchId}.json`);

    await state.harness.writeJson(entry, running);

    expect(await sweepAfterDeadLaunchers(state.harness.deps, state.backend)).toEqual([]);

    await untouched(state);

    expect(await exists(entry)).toBe(true);
  });

  it("touches nothing while a lock is held by a running pid, even when its marks read as dead", async () => {
    const state = await setup();
    const lock = state.layout.groundLock;

    await mkdir(state.layout.locks, { recursive: true });

    await writeFile(lock, `${process.pid} 1 never abcd`);

    expect(await sweepAfterDeadLaunchers(state.harness.deps, state.backend)).toEqual([]);

    await untouched(state);

    expect(await exists(lock)).toBe(true);
  });

  it("touches nothing while a launch record cannot be read", async () => {
    const state = await setup();

    await writeFile(join(state.layout.launches, `${newLaunchId()}.json`), "{");

    expect(await sweepAfterDeadLaunchers(state.harness.deps, state.backend)).toEqual([]);

    await untouched(state);
  });

  it("touches nothing and creates nothing when the state dir is gone", async () => {
    const state = await setup();

    await rm(state.harness.stateDir, { recursive: true, force: true });

    expect(await sweepAfterDeadLaunchers(state.harness.deps, state.backend)).toEqual([]);
    expect(state.fake.containers.has(state.ended)).toBe(true);
    expect(await exists(state.harness.stateDir)).toBe(false);
  });

  it("keeps the ground and the proxy for a launch that registers while it runs", async () => {
    const { fake, backend, harness, layout, ended, live } = await setup();
    const registered: Array<Awaited<ReturnType<typeof live>>> = [];
    const racing: Backend = {
      ...backend,
      findContainers: async (labels) => {
        const found = await backend.findContainers(labels);

        if (registered.length === 0) {
          registered.push(await live());
        }

        return found;
      },
    };

    await sweepAfterDeadLaunchers(harness.deps, racing);

    expect(fake.containers.has(ended)).toBe(false);
    expect(fake.containers.has(registered[0]?.container ?? "")).toBe(true);
    expect(fake.relays.size).toBe(1);
    expect(harness.proxyStops()).toBe(0);
    expect(await exists(layout.proxy.token)).toBe(true);
  });

  it("removes the dead repository's container but keeps the ground for a launch in another repository that registers while it runs", async () => {
    const { fake, backend, harness, layout, ended, live } = await setup();
    const other = sha256Hex(join(harness.repoRoot, "other"));
    const registered: Array<Awaited<ReturnType<typeof live>>> = [];
    const racing: Backend = {
      ...backend,
      findContainers: async (labels) => {
        const found = await backend.findContainers(labels);

        if (registered.length === 0) {
          registered.push(await live(other));
        }

        return found;
      },
    };

    await sweepAfterDeadLaunchers(harness.deps, racing);

    expect(fake.containers.has(ended)).toBe(false);
    expect(fake.containers.has(registered[0]?.container ?? "")).toBe(true);
    expect(fake.relays.size).toBe(1);
    expect(harness.proxyStops()).toBe(0);
    expect(await exists(layout.proxy.token)).toBe(true);
    expect(await liveLaunches(harness.stateDir)).toEqual([registered[0]?.launch]);
  });

  it("exits quietly as a process when no engine answers", async () => {
    const root = await realpath(tempDir("janitor"));
    const stateDir = join(root, "state");
    const entry = join(stateLayout(stateDir).launches, `${newLaunchId()}.json`);

    await mkdir(join(entry, ".."), { recursive: true });

    await writeFile(
      entry,
      JSON.stringify({
        launchId: "0".repeat(16),
        pid: DEAD_PID,
        boot: 1,
        start: "never",
        repoHash: "1".repeat(64),
        startedAt: 1,
      }),
    );

    const run = spawnSync(process.execPath, [launcherEntry("cli/janitor.ts")], {
      env: {
        PATH: process.env.PATH,
        HOME: root,
        PINATA_STATE_DIR: stateDir,
        PI_CODING_AGENT_DIR: join(root, "agent"),
      },
      encoding: "utf8",
      timeout: 15_000,
    });

    expect({ status: run.status, stdout: run.stdout, stderr: run.stderr }).toEqual({
      status: 0,
      stdout: "",
      stderr: "",
    });
    expect(await exists(entry)).toBe(true);
    expect(await readdir(root)).toEqual(["state"]);
  }, 20_000);
});
