import { existsSync, mkdirSync, renameSync, symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { fabricate, OLD, runFiles } from "./support/session-layout.ts";

const NONE = { current: null };

describe("a sweep with no current session", () => {
  it("removes an old session no marker holds, with its runs", async () => {
    const layout = fabricate();
    const file = layout.session("old", OLD);
    const run = layout.run("old", "scout-1", OLD);

    expect(await layout.prune(NONE)).toMatchObject({ sessions: 1, runs: 1 });
    expect([file, run].map(existsSync)).toEqual([false, false]);
  });

  it("keeps what live central and host markers and every sandbox marker hold, and clears only dead host ones", async () => {
    const layout = fabricate();
    const files = ["central", "host", "sandbox", "dead"].map((stem) => layout.session(stem, OLD));
    const markers = [
      layout.marker("central", 1),
      layout.folderMarker("host", "1.host.jsonl"),
      layout.folderMarker("sandbox", "launch-b.2.sandbox.jsonl"),
      layout.folderMarker("host", "2.dead.jsonl"),
    ];

    await layout.prune({ ...NONE, isAlive: (pid) => pid === 1 });

    expect(files.map(existsSync)).toEqual([true, true, true, false]);
    expect(markers.map(existsSync)).toEqual([true, true, true, false]);
  });
});

describe("held folders", () => {
  it("keep every session in them, its chain in other folders, their orphan runs and their markers", async () => {
    const layout = fabricate();
    const other = join(layout.sessionsRoot, "--other--");
    const parent = layout.sessionIn(other, "parent", OLD);
    const files = [layout.session("old", OLD, parent), parent];
    const orphan = layout.run("gone", "scout-1", OLD);
    const loose = layout.sessionIn(other, "loose", OLD);
    const markers = [
      layout.folderMarker("host", "2.old.jsonl"),
      layout.folderMarker("host", "2.loose.jsonl", other),
    ];

    await layout.prune({ ...NONE, held: [layout.slugDir] });

    expect([...files, orphan, loose].map(existsSync)).toEqual([true, true, true, false]);
    expect(markers.map(existsSync)).toEqual([true, false]);
  });
});

describe("orphan runs between the plan and the removal", () => {
  it("are kept when their folder became held", async () => {
    const layout = fabricate();
    const orphan = layout.run("gone", "scout-1", OLD);
    const planned = await layout.planned(NONE);

    expect(planned.orphans.runs).toHaveLength(1);
    expect(await layout.applied(planned, { ...NONE, held: [layout.slugDir] })).toMatchObject({ runs: 0 });
    expect(existsSync(orphan)).toBe(true);
  });

  it.each([1, 2])("are skipped when a folder %i level(s) above them became a link", async (levels) => {
    const layout = fabricate();
    const orphan = layout.run("gone", "scout-1", OLD);
    const swapped = levels === 1 ? dirname(orphan) : dirname(dirname(orphan));
    const elsewhere = join(layout.root, "elsewhere");
    const target = join(elsewhere, levels === 1 ? "" : "agents", "scout-1");
    const planned = await layout.planned(NONE);

    runFiles(target, "scout-1", OLD);
    mkdirSync(join(layout.root, "moved"));
    renameSync(swapped, join(layout.root, "moved", "away"));
    symlinkSync(elsewhere, swapped);

    expect(await layout.applied(planned, NONE)).toMatchObject({ runs: 0 });
    expect(existsSync(target)).toBe(true);
  });
});
