import { mkdir, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { sweepOrphans } from "../../cli/core/sweep.ts";
import { LABELS } from "../../engine/index.ts";
import { newLaunchId, registerLaunch } from "../../launches/index.ts";
import { processMark, sha256Hex, stateLayout } from "../../shared/index.ts";
import { hostSessionsDir } from "../../workspace/index.ts";
import { exists } from "../support/temp-dir.ts";
import { createFakeBackend, createHarness, sweepNow } from "./harness.ts";

const DAY_MS = 86_400_000;

const DEAD_PID = 2 ** 22 + 4321;

const setUp = async () => {
  const fake = createFakeBackend();
  const harness = await createHarness({ backend: () => fake.backend });
  const now = harness.deps.now();
  const sessions = join(harness.hostAgentDir, "sessions");

  const touch = async (path: string, days: number) => {
    const time = new Date(now - days * DAY_MS);

    await utimes(path, time, time);
  };

  const session = async (project: string, stem: string, days: number, parent?: string) => {
    const file = join(sessions, project, `${stem}.jsonl`);
    const header = {
      type: "session",
      id: `${project}-${stem}`,
      ...(parent ? { parentSession: parent } : {}),
    };

    await mkdir(join(sessions, project), { recursive: true });

    await writeFile(file, `${JSON.stringify(header)}\n`);

    await touch(file, days);

    return file;
  };

  const run = async (file: string, days: number) => {
    const dir = join(file.replace(/\.jsonl$/, ""), "agents", "scout-1");

    await mkdir(dir, { recursive: true });

    await writeFile(join(dir, "manifest.json"), JSON.stringify({ id: "scout-1", state: "done" }));

    await Promise.all([touch(join(dir, "manifest.json"), days), touch(dir, days)]);

    return dir;
  };

  const marker = async (project: string, kind: "host" | "sandbox", name: string) => {
    const dir = join(sessions, project, ".pi-prune", kind);

    await mkdir(dir, { recursive: true });

    await writeFile(join(dir, name), "");

    return join(dir, name);
  };

  const handoff = async (id: string, days: number) => {
    const root = join(harness.deps.env.TMPDIR ?? "", "pi-handoff");
    const dir = join(root, id);

    await mkdir(root, { recursive: true, mode: 0o700 });

    await mkdir(dir);

    await writeFile(join(dir, "main-handoff.md"), "## Status\n");

    await Promise.all([touch(join(dir, "main-handoff.md"), days), touch(dir, days)]);

    return dir;
  };

  const settings = (text: string) => writeFile(join(harness.hostAgentDir, "pi-prune.json"), text);

  return { fake, harness, sessions, session, run, marker, handoff, settings };
};

const present = (paths: string[]) => Promise.all(paths.map(exists));

describe("the daily prune of the host's pi sessions", () => {
  it("removes old sessions with their agent runs in every project folder and says so in one line", async () => {
    const { harness, session, run } = await setUp();
    const first = await session("--one--", "old", 400);
    const second = await session("--two--", "old", 400);
    const runs = await run(first, 400);
    const fresh = await session("--two--", "fresh", 1);

    expect(await sweepNow(harness.deps)).toBe(0);

    expect(await present([first, second, runs, fresh])).toEqual([false, false, false, true]);
    expect(harness.stderr()).toContain(
      "pinata: sessions: removed 2 sessions, 1 agent run (prune after 180 days)\n",
    );
  });

  it("sweeps the handoff folders of the temp dir pinata runs with", async () => {
    const { harness, handoff } = await setUp();
    const orphan = await handoff("gone-session", 400);

    expect(await sweepNow(harness.deps)).toBe(0);

    expect(await exists(orphan)).toBe(false);
    expect(harness.stderr()).toContain("pinata: sessions: removed 1 handoff folder (prune after 180 days)\n");
  });

  it("runs at most once a day", async () => {
    const { fake, harness, session } = await setUp();

    await sweepNow(harness.deps);

    const old = await session("--one--", "old", 400);

    await sweepOrphans(harness.deps, fake.backend);

    expect(await exists(old)).toBe(true);
  });

  it("uses the days the user picked and prunes nothing at 0 or with an invalid settings file", async () => {
    const { harness, session, settings } = await setUp();
    const aged = await session("--one--", "aged", 40);

    await settings(JSON.stringify({ days: 30 }));

    await sweepNow(harness.deps);

    expect(await exists(aged)).toBe(false);

    const old = await session("--one--", "old", 400);

    await settings(JSON.stringify({ days: 0 }));

    await sweepNow(harness.deps);

    await settings(JSON.stringify({ days: 12.5 }));

    await sweepNow(harness.deps);

    await settings("{ not json");

    await sweepNow(harness.deps);

    expect(await exists(old)).toBe(true);
  });

  it("keeps a session a live host pi marks and clears the marker of a dead one", async () => {
    const { harness, session, marker } = await setUp();
    const files = [await session("--one--", "alive", 400), await session("--one--", "dead", 400)];
    const markers = [
      await marker("--one--", "host", `${process.pid}.alive.jsonl`),
      await marker("--one--", "host", `${DEAD_PID}.dead.jsonl`),
    ];
    const central = join(harness.hostAgentDir, "pi-prune", "live", `--two---kept.${process.pid}.json`);
    const kept = await session("--two--", "kept", 400);

    await mkdir(join(central, ".."), { recursive: true });

    await writeFile(central, JSON.stringify({ id: "--two---kept", pid: process.pid, file: null }));

    await sweepNow(harness.deps);

    expect(await present([...files, ...markers, kept, central])).toEqual([
      true,
      false,
      true,
      false,
      true,
      true,
    ]);
  });

  it("keeps a session any sandbox marker names and never removes that marker", async () => {
    const { harness, session, marker } = await setUp();
    const file = await session("--one--", "old", 400);
    const sandbox = await marker("--one--", "sandbox", `0123456789abcdef.${DEAD_PID}.old.jsonl`);

    await sweepNow(harness.deps);

    expect(await present([file, sandbox])).toEqual([true, true]);
  });

  it("keeps every session of a folder a launch runs in or a container mounts", async () => {
    const { fake, harness, session } = await setUp();
    const launched = hostSessionsDir(harness.hostAgentDir, harness.repoRoot);
    const own = await session(launched.split("/").at(-1) ?? "", "old", 400);
    const mounted = await session("--mounted--", "old", 400);
    const loose = await session("--loose--", "old", 400);

    await harness.writeJson(stateLayout(harness.stateDir).repo(sha256Hex(harness.repoRoot)).record, {
      root: harness.repoRoot,
    });

    const launchId = newLaunchId();

    await registerLaunch(harness.stateDir, {
      launchId,
      ...(await processMark()),
      repoHash: sha256Hex(harness.repoRoot),
      startedAt: 1,
    });

    fake.addContainer({
      name: "pinata-mounted",
      labels: {
        [LABELS.managed]: "true",
        [LABELS.role]: "agent",
        [LABELS.repoHash]: sha256Hex(harness.repoRoot),
        [LABELS.launchId]: launchId,
        [LABELS.sessionDir]: join(harness.hostAgentDir, "sessions", "--mounted--"),
      },
      state: "running",
      image: "x",
    });

    await sweepNow(harness.deps);

    expect(await present([own, mounted, loose])).toEqual([true, true, false]);
  });

  it("keeps every session of a folder a running container of another install mounts", async () => {
    const { fake, harness, session } = await setUp();
    const mounted = await session("--other-install--", "old", 400);

    fake.addContainer({
      name: "pinata-other",
      labels: {
        [LABELS.managed]: "true",
        [LABELS.install]: "otherinstall",
        [LABELS.role]: "agent",
        [LABELS.sessionDir]: join(harness.hostAgentDir, "sessions", "--other-install--"),
      },
      state: "running",
      image: "x",
    });

    await sweepNow(harness.deps);

    expect(await exists(mounted)).toBe(true);
  });

  it("warns and prunes nothing when it cannot tell which folder a running launch uses", async () => {
    const { harness, session } = await setUp();
    const old = await session("--one--", "old", 400);

    await registerLaunch(harness.stateDir, {
      launchId: newLaunchId(),
      ...(await processMark()),
      repoHash: sha256Hex("/unrecorded"),
      startedAt: 1,
    });

    await expect(sweepOrphans(harness.deps, harness.deps.backend())).resolves.toEqual(expect.any(Array));

    expect(await exists(old)).toBe(true);
    expect(harness.stderr()).toContain(
      "pinata: warning: sessions: the daily prune failed: the folder of a running launch is unknown",
    );
  });
});
