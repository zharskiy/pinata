import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, symlinkSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FRESH_MS, HANDOFF_FRESH_MS, keepFresh } from "../freshness.ts";
import type { Own } from "../own-session.ts";
import { daysAgo, fabricate, OLD, touch } from "./support/session-layout.ts";

const NOW = daysAgo(0);

const FLOOR = NOW - FRESH_MS;

const HANDOFF_FLOOR = NOW - HANDOFF_FRESH_MS;

const HOUR_MS = 3_600_000;

const ATIME = daysAgo(200);

const aged = (path: string, time = OLD) => {
  utimesSync(path, new Date(ATIME), new Date(time));

  return path;
};

const times = (path: string) => {
  const stat = lstatSync(path);

  return { atime: stat.atimeMs, mtime: stat.mtimeMs };
};

const freshen = (layout: ReturnType<typeof fabricate>, own: Own) =>
  keepFresh({ agentDir: layout.agentDir, handoffRoot: layout.handoffRoot, own }, NOW);

describe("keepFresh", () => {
  it("moves an old session and its parent to a day ago and keeps their access time", async () => {
    const layout = fabricate();
    const parent = aged(layout.session("parent", OLD));
    const file = aged(layout.session("own", OLD, parent));

    expect(await freshen(layout, { id: "own", file, parentSession: parent })).toBeUndefined();
    expect([file, parent].map(times)).toEqual([
      { atime: ATIME, mtime: FLOOR },
      { atime: ATIME, mtime: FLOOR },
    ]);
  });

  it("leaves a session newer than a day alone", async () => {
    const layout = fabricate();
    const file = aged(layout.session("own"), NOW - 1000);

    await freshen(layout, { id: "own", file });

    expect(times(file).mtime).toBe(NOW - 1000);
  });

  it("leaves files outside the swept folders and symbolic links alone", async () => {
    const layout = fabricate();
    const outside = aged(layout.sessionIn(join(layout.root, "outside"), "outside", OLD));
    const target = aged(layout.sessionIn(join(layout.root, "target"), "target", OLD));
    const link = join(layout.slugDir, "link.jsonl");

    mkdirSync(layout.slugDir, { recursive: true });
    symlinkSync(target, link);

    await freshen(layout, { id: "own", file: link, parentSession: outside });

    expect([outside, target].map((path) => times(path).mtime)).toEqual([OLD, OLD]);
  });

  it("keeps the session folder a sandbox names fresh", async () => {
    const layout = fabricate();
    const folder = join(layout.root, "launch-sessions");
    const file = aged(layout.sessionIn(folder, "own", OLD));

    await keepFresh(
      {
        agentDir: layout.agentDir,
        sessionDir: folder,
        handoffRoot: layout.handoffRoot,
        own: { id: "own", file },
      },
      NOW,
    );

    expect(times(file).mtime).toBe(FLOOR);
  });

  it("moves the handoff folder and the run folders of the open session", async () => {
    const layout = fabricate();
    const file = aged(layout.session("own", OLD));
    const folders = [layout.handoff("own", OLD), layout.run("own", "scout-1", OLD)];

    await freshen(layout, { id: "own", file });

    expect(folders.map((path) => times(path).mtime)).toEqual([HANDOFF_FLOOR, FLOOR]);
  });

  it("moves the fallback run folders of a pi without a session file", async () => {
    const layout = fabricate();
    const run = layout.fallbackRun("own", "scout-1", OLD);

    await freshen(layout, { id: "own" });

    expect(times(run).mtime).toBe(FLOOR);
  });

  it("lets a sweep keep what another open pi kept fresh", async () => {
    const layout = fabricate();
    const file = layout.session("other", OLD);
    const run = layout.run("other", "scout-1", OLD);
    const handoff = layout.handoff("other", OLD);

    touch(layout.handoff("gone", OLD), OLD);
    await freshen(layout, { id: "other", file });

    expect(await layout.prune({ days: 7, now: NOW + 5 * 86_400_000 })).toMatchObject({
      sessions: 0,
      handoffs: 1,
    });
    expect([file, run, handoff].map(existsSync)).toEqual([true, true, true]);
  });

  it("keeps another open pi's empty handoff folder through sweeps until its next ticks", async () => {
    const layout = fabricate();
    const empty = layout.empty("other");

    await freshen(layout, { id: "other" });

    expect(await layout.swept({ now: NOW })).toMatchObject({ empties: 0 });
    expect(await layout.swept({ now: NOW + 6 * HOUR_MS })).toMatchObject({ empties: 0 });
    expect(existsSync(empty)).toBe(true);
  });

  it("skips a FIFO and a folder where a session file is expected", async () => {
    const layout = fabricate();
    const fifo = join(layout.slugDir, "fifo.jsonl");
    const dir = join(layout.slugDir, "dir.jsonl");

    mkdirSync(dir, { recursive: true });
    execFileSync("/usr/bin/mkfifo", [fifo]);
    [fifo, dir].forEach((path) => {
      aged(path);
    });

    expect(await freshen(layout, { id: "own", file: fifo, parentSession: dir })).toBeUndefined();
    expect([fifo, dir].map((path) => times(path).mtime)).toEqual([OLD, OLD]);
  });

  it.each([".", ".."])("never takes the id %s as a folder name", async (id) => {
    const layout = fabricate();
    const run = aged(layout.fallbackRun(id, "scout-1", OLD));
    const folders = [layout.root, layout.handoffRoot, layout.agentDir, run].map((path) => aged(path));

    await freshen(layout, { id });

    expect(folders.map((path) => times(path).mtime)).toEqual([OLD, OLD, OLD, OLD]);
  });

  it.skipIf(process.getuid?.() === 0)("reports a file it cannot adjust", async () => {
    const layout = fabricate();
    const file = aged(layout.session("own", OLD));

    chmodSync(file, 0o000);

    const failure = await freshen(layout, { id: "own", file });

    chmodSync(file, 0o644);

    expect(failure).toMatch(/EACCES/);
  });

  it("skips a missing session file and a missing handoff root", async () => {
    const layout = fabricate();

    mkdirSync(layout.slugDir, { recursive: true });

    expect(
      await keepFresh(
        {
          agentDir: layout.agentDir,
          handoffRoot: join(layout.root, "none"),
          own: { id: "own", file: join(layout.slugDir, "own.jsonl") },
        },
        NOW,
      ),
    ).toBeUndefined();
  });

  it("never names a folder outside the handoff root", async () => {
    const layout = fabricate();
    const escaped = aged(layout.handoff("own", OLD));

    await freshen(layout, { id: "../pi-handoff/own" });

    expect(times(escaped).mtime).toBe(OLD);
  });
});
