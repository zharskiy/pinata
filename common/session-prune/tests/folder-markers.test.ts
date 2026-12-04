import { existsSync, lstatSync, mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  clearLaunchMarkers,
  folderMarkerOf,
  MARKERS_DIR,
  readFolderMarkers,
  removeMarker,
  writeFolderMarker,
} from "../folder-markers.ts";
import { claimMarkers, liveDir, releaseMarkers } from "../live-markers.ts";
import { pruneConfirmed } from "../prune.ts";
import { fabricate, OLD, RECENT, runFiles } from "./support/session-layout.ts";

const NOTHING = { sessions: 0, runs: 0, handoffs: 0, bytes: 0 };

const SANDBOX = { launch: "launch-a" };

const linked = (layout: ReturnType<typeof fabricate>) => {
  const parent = layout.session("parent", OLD);
  const child = layout.session("child", OLD, parent);

  return [parent, child];
};

describe("folder markers on the host", () => {
  it("keeps an old session and its chain that a sandbox marks, whatever its pid, and leaves the marker", async () => {
    const layout = fabricate();
    const files = linked(layout);
    const marker = layout.folderMarker("sandbox", "launch-b.1.child.jsonl");

    expect(await layout.prune()).toEqual(NOTHING);
    expect([...files, marker].map(existsSync)).toEqual([true, true, true]);
  });

  it("keeps a session a live host pi marks, removes one whose pi is gone and clears only that marker", async () => {
    const layout = fabricate();
    const files = ["alive", "dead"].map((stem) => layout.session(stem, OLD));
    const markers = ["1.alive.jsonl", "2.dead.jsonl"].map((name) => layout.folderMarker("host", name));
    const foreign = layout.folderMarker("sandbox", "launch-b.2.other.jsonl");

    await layout.prune({ isAlive: (pid) => pid === 1 });

    expect(files.map(existsSync)).toEqual([true, false]);
    expect([...markers, foreign].map(existsSync)).toEqual([true, false, true]);
  });

  it("writes a central and a host folder marker for the session and one for its parent", () => {
    const layout = fabricate();
    const parent = layout.session("parent", OLD);
    const file = join(layout.slugDir, "current.jsonl");
    const owner = { markers: [] };

    expect(
      claimMarkers(owner, { agentDir: layout.agentDir, id: "current", file, parentSession: parent }, {}),
    ).toBe(undefined);
    expect(readdirSync(join(layout.slugDir, MARKERS_DIR, "host")).sort()).toEqual([
      `${process.pid}.current.jsonl`,
      `${process.pid}.parent.jsonl`,
    ]);
    expect(readdirSync(liveDir(layout.agentDir))).toEqual([`current.${process.pid}.json`]);
  });
});

describe("where folder markers are written", () => {
  it("writes none for a session outside the swept folders, nor for a forged parent, and counts no failure", () => {
    const layout = fabricate();
    const custom = join(layout.root, "notes");
    const file = layout.sessionIn(custom, "mine", RECENT);
    const owner = { markers: [] };
    const elsewhere = join(layout.root, "LaunchAgents");

    mkdirSync(elsewhere);

    const claimed = [join(elsewhere, "x.plist"), "x.plist"].map((parentSession) =>
      claimMarkers(owner, { agentDir: layout.agentDir, id: "mine", file, parentSession }, {}),
    );

    expect(claimed).toEqual([undefined, undefined]);
    expect([join(custom, MARKERS_DIR), join(elsewhere, MARKERS_DIR), MARKERS_DIR].map(existsSync)).toEqual([
      false,
      false,
      false,
    ]);
    expect(readdirSync(liveDir(layout.agentDir))).toEqual([`mine.${process.pid}.json`]);
  });
});

describe("a session folder pi has not created yet", () => {
  const alive = () => true;

  it("is created under the sessions root with the session's marker, which the sweep reads and release removes", async () => {
    const layout = fabricate();
    const file = join(layout.slugDir, "first.jsonl");
    const owner: { markers?: string[] } = {};

    mkdirSync(join(layout.agentDir, "sessions"), { recursive: true });

    expect(claimMarkers(owner, { agentDir: layout.agentDir, id: "first", file }, {})).toBeUndefined();
    expect(await readFolderMarkers([layout.slugDir], {}, alive)).toMatchObject({ files: [file] });

    releaseMarkers(owner);

    expect(readdirSync(join(layout.slugDir, MARKERS_DIR, "host"))).toEqual([]);
  });

  it("is created as pi's custom session folder with the sandbox marker", async () => {
    const layout = fabricate();
    const folder = join(layout.root, "host-sessions", "--project--");
    const file = join(folder, "first.jsonl");
    const owner: { markers?: string[] } = {};

    mkdirSync(join(layout.root, "host-sessions"));

    expect(claimMarkers(owner, { agentDir: layout.agentDir, id: "first", file }, SANDBOX, folder)).toBe(
      undefined,
    );
    expect(await readFolderMarkers([folder], SANDBOX, alive)).toMatchObject({ files: [file] });

    releaseMarkers(owner);

    expect(readdirSync(join(folder, MARKERS_DIR, "sandbox"))).toEqual([]);
  });

  it("is created with the sessions root in a fresh agent dir, holding the session's marker", async () => {
    const layout = fabricate();
    const file = join(layout.slugDir, "first.jsonl");
    const owner: { markers?: string[] } = {};

    mkdirSync(layout.agentDir);

    expect(claimMarkers(owner, { agentDir: layout.agentDir, id: "first", file }, SANDBOX)).toBeUndefined();
    expect(await readFolderMarkers([layout.slugDir], SANDBOX, alive)).toMatchObject({ files: [file] });

    releaseMarkers(owner);

    expect(readdirSync(join(layout.slugDir, MARKERS_DIR, "sandbox"))).toEqual([]);
  });

  it("is not created outside the swept folders, below another missing folder, or without the agent dir", () => {
    const layout = fabricate();
    const owner = { markers: [] };
    const custom = join(layout.root, "host-sessions", "--project--");
    const folders = [join(layout.root, "notes"), join(layout.agentDir, "other", "--project--"), custom];

    const claim = (folder: string) =>
      claimMarkers(
        owner,
        { agentDir: layout.agentDir, id: "first", file: join(folder, "first.jsonl") },
        SANDBOX,
        custom,
      );

    const early = claim(layout.slugDir);

    mkdirSync(layout.agentDir);

    expect([early, ...folders.map(claim)]).toEqual(Array(4).fill(undefined));
    expect(
      [...folders, layout.slugDir, join(layout.agentDir, "sessions"), join(layout.agentDir, "other")].map(
        existsSync,
      ),
    ).toEqual([false, false, false, false, false, false]);
  });

  it("is not created at a dangling link, whether at the session folder or at the sessions root", () => {
    const layout = fabricate();
    const sessions = join(layout.agentDir, "sessions");
    const link = join(sessions, "--linked--");
    const owner = { markers: [] };

    const claim = (folder: string) =>
      claimMarkers(owner, { agentDir: layout.agentDir, id: "first", file: join(folder, "first.jsonl") }, {});

    mkdirSync(layout.agentDir);
    symlinkSync(join(layout.root, "nowhere"), sessions);

    const atRoot = claim(layout.slugDir);

    rmSync(sessions);
    mkdirSync(sessions);
    symlinkSync(join(layout.root, "nowhere"), link);

    expect([atRoot, claim(link)]).toEqual([undefined, undefined]);
    expect([layout.slugDir, join(layout.root, "nowhere")].map(existsSync)).toEqual([false, false]);
  });
});

describe("folder markers in the sandbox", () => {
  it("keeps an old session a host pi or another launch marks, whatever its pid", async () => {
    const layout = fabricate();
    const files = ["host", "other"].map((stem) => layout.session(stem, OLD));
    const markers = [
      layout.folderMarker("host", "1.host.jsonl"),
      layout.folderMarker("sandbox", "launch-b.1.other.jsonl"),
    ];

    expect(await layout.prune({ side: SANDBOX })).toEqual(NOTHING);
    expect([...files, ...markers].map(existsSync)).toEqual([true, true, true, true]);
  });

  it("removes a session its own launch marked from a pid that is gone, and clears that marker", async () => {
    const layout = fabricate();
    const files = ["alive", "dead"].map((stem) => layout.session(stem, OLD));
    const markers = ["launch-a.1.alive.jsonl", "launch-a.2.dead.jsonl"].map((name) =>
      layout.folderMarker("sandbox", name),
    );

    await layout.prune({ side: SANDBOX, isAlive: (pid) => pid === 1 });

    expect(files.map(existsSync)).toEqual([true, false]);
    expect(markers.map(existsSync)).toEqual([true, false]);
  });

  it("neither judges nor clears central markers and writes none", async () => {
    const layout = fabricate();
    const file = layout.session("other-sandbox", OLD);
    const central = layout.marker("other-sandbox", 1);
    const owner = { markers: [] };
    const current = { agentDir: layout.agentDir, id: "current", file: join(layout.slugDir, "current.jsonl") };

    expect(claimMarkers(owner, current, SANDBOX)).toBeUndefined();
    expect(readdirSync(liveDir(layout.agentDir))).toEqual([`other-sandbox.1.json`]);
    expect(readdirSync(join(layout.slugDir, MARKERS_DIR, "sandbox"))).toEqual([
      `launch-a.${process.pid}.current.jsonl`,
    ]);

    await layout.prune({ side: SANDBOX, isAlive: () => false });

    expect([file, central].map(existsSync)).toEqual([false, true]);
  });

  it("re-checks a chain with the same rules right before removing it", async () => {
    const layout = fabricate();
    const files = linked(layout);
    const planned = await layout.planned({ side: SANDBOX });

    layout.folderMarker("host", "1.parent.jsonl");

    expect(await layout.applied(planned, { side: SANDBOX })).toEqual(NOTHING);
    expect(files.map(existsSync)).toEqual([true, true]);
  });
});

describe("the session folder pinata hands a sandboxed pi", () => {
  it("is swept besides the sessions root, its agent runs included, when the sources name it", async () => {
    const layout = fabricate();
    const folder = join(layout.root, "host-sessions", "--project--");
    const file = layout.sessionIn(folder, "outside", OLD);
    const run = runFiles(join(folder, "outside", "agents", "scout-1"), "scout-1", OLD);
    const kept = layout.sessionIn(folder, "fresh", RECENT);

    expect(await layout.prune({ side: SANDBOX })).toEqual(NOTHING);
    expect(await layout.prune({ side: SANDBOX, sessionDir: folder })).toMatchObject({ sessions: 1, runs: 1 });
    expect([file, run, kept].map(existsSync)).toEqual([false, false, true]);
  });
});

describe("the markers folder", () => {
  it("is never a session, an agent run folder or an orphan", async () => {
    const layout = fabricate();
    const planted = runFiles(join(layout.slugDir, MARKERS_DIR, "agents", "scout-1"), "scout-1", OLD);

    layout.folderMarker("host", "9.gone.jsonl");

    expect(await layout.prune()).toEqual(NOTHING);
    expect(existsSync(planted)).toBe(true);
  });

  it("skips entries that are not regular files or not marker names, without hanging or throwing", async () => {
    const layout = fabricate();
    const file = layout.session("old", OLD);
    const host = join(layout.slugDir, MARKERS_DIR, "host");

    mkdirSync(join(host, "1.dir.jsonl"), { recursive: true });
    symlinkSync(join(layout.root, "nowhere"), join(host, "1.link.jsonl"));
    writeFileSync(join(host, "garbage"), "{");
    writeFileSync(join(host, "1.old.json"), "");

    expect(await layout.prune({ isAlive: () => false })).toMatchObject({ sessions: 1 });
    expect(existsSync(file)).toBe(false);
    expect(readdirSync(host).sort()).toEqual(["1.dir.jsonl", "1.link.jsonl", "1.old.json", "garbage"]);
  });

  it("aborts the scan when a side folder cannot be listed, and the re-check keeps the chain", async () => {
    const layout = fabricate();
    const files = linked(layout);
    const planned = await layout.planned({ side: SANDBOX });

    mkdirSync(join(layout.slugDir, MARKERS_DIR), { recursive: true });
    writeFileSync(join(layout.slugDir, MARKERS_DIR, "host"), "");

    expect(await layout.aborted({ side: SANDBOX })).toMatch(/not a readable directory$/);
    expect(await layout.applied(planned, { side: SANDBOX })).toEqual(NOTHING);
    expect(files.map(existsSync)).toEqual([true, true]);
  });

  it("neither reads, removes nor writes through a markers folder that is a symbolic link", async () => {
    const layout = fabricate();
    const file = layout.session("old", OLD);
    const elsewhere = join(layout.root, "elsewhere");
    const planted = join(elsewhere, "host", "9.old.jsonl");

    mkdirSync(join(elsewhere, "host"), { recursive: true });
    writeFileSync(planted, "");
    symlinkSync(elsewhere, join(layout.slugDir, MARKERS_DIR));

    expect(await layout.aborted()).toMatch(/not a readable directory$/);

    removeMarker(join(layout.slugDir, MARKERS_DIR, "host", "9.old.jsonl"));

    expect(writeFolderMarker(folderMarkerOf({}, file))).toBe(false);
    expect([file, planted].map(existsSync)).toEqual([true, true]);
    expect(readdirSync(join(elsewhere, "host"))).toEqual(["9.old.jsonl"]);
  });

  it("refuses to write a marker through a symbolic link or over a non-file", () => {
    const layout = fabricate();
    const file = join(layout.slugDir, "current.jsonl");
    const elsewhere = join(layout.root, "elsewhere");
    const marker = folderMarkerOf({}, file);

    mkdirSync(elsewhere);
    mkdirSync(join(layout.slugDir, MARKERS_DIR), { recursive: true });
    symlinkSync(elsewhere, join(layout.slugDir, MARKERS_DIR, "host"));

    expect(writeFolderMarker(marker)).toBe(false);
    expect(readdirSync(elsewhere)).toEqual([]);
  });
});

describe("chains held only by markers this pi cannot judge", () => {
  it("on the host, are counted for a sandbox marker, kept by default and removed with their runs and handoff when forced", async () => {
    const layout = fabricate();
    const files = linked(layout);
    const run = layout.run("child", "scout-1", OLD);
    const handoff = layout.handoff("child", OLD);
    const marker = layout.folderMarker("sandbox", "launch-b.1.child.jsonl");
    const planned = await layout.planned();

    expect(planned).toMatchObject({ chains: [], foreign: 2 });
    expect(await layout.applied(planned)).toEqual(NOTHING);
    expect(await layout.prune({ forced: true })).toMatchObject({ sessions: 2, runs: 1, handoffs: 1 });
    expect([...files, run, handoff, marker].map(existsSync)).toEqual([false, false, false, false, true]);
  });

  it("in the sandbox, are counted for a host marker and another launch's marker and removed when forced", async () => {
    const layout = fabricate();
    const files = ["host", "other"].map((stem) => layout.session(stem, OLD));

    layout.folderMarker("host", "1.host.jsonl");
    layout.folderMarker("sandbox", "launch-b.1.other.jsonl");

    expect(await layout.planned({ side: SANDBOX })).toMatchObject({ chains: [], foreign: 2 });
    expect(await layout.prune({ side: SANDBOX, forced: true })).toMatchObject({ sessions: 2 });
    expect(files.map(existsSync)).toEqual([false, false]);
  });

  it("are not counted nor forced when a live judged marker, a central marker, a fresh member or the current session also holds the chain", async () => {
    const layout = fabricate();
    const held = ["judged", "central", "fresh", "current"].map((stem) => {
      const parent = layout.session(`${stem}-parent`, OLD);

      layout.folderMarker("sandbox", `launch-b.1.${stem}-parent.jsonl`);

      return [parent, layout.session(stem, stem === "fresh" ? RECENT : OLD, parent)];
    });
    const options = {
      forced: true,
      isAlive: (pid: number) => pid === 1,
      current: { file: held[3][1] },
    };

    layout.folderMarker("host", "1.judged.jsonl");
    layout.marker("central", 1);

    expect(await layout.planned({ ...options, forced: false })).toMatchObject({ chains: [], foreign: 0 });
    expect(await layout.prune(options)).toEqual(NOTHING);
    expect(held.flat().map(existsSync)).toEqual(Array(8).fill(true));
  });

  it("stay when forced if a judged marker appears between the plan and the removal", async () => {
    const layout = fabricate();
    const files = linked(layout);

    layout.folderMarker("sandbox", "launch-b.1.child.jsonl");

    const planned = await layout.planned({ forced: true });

    layout.folderMarker("host", "1.parent.jsonl");

    expect(planned.chains).toHaveLength(1);
    expect(await layout.applied(planned, { forced: true, isAlive: (pid) => pid === 1 })).toEqual(NOTHING);
    expect(files.map(existsSync)).toEqual([true, true]);
  });

  it("when forced, remove only the chains that were held by foreign markers alone when confirmed", async () => {
    const layout = fabricate();
    const files = ["plain", "foreign"].map((stem) => layout.session(stem, OLD));

    layout.folderMarker("sandbox", "launch-b.1.foreign.jsonl");

    const confirmed = await layout.planned({ forced: true });
    const sources = layout.input({ forced: true });

    layout.folderMarker("sandbox", "launch-b.1.plain.jsonl");

    expect(confirmed.chains).toHaveLength(2);
    expect(await pruneConfirmed(sources, confirmed, sources.days, sources.now)).toMatchObject({
      sessions: 1,
    });
    expect(files.map(existsSync)).toEqual([true, false]);
  });
});

describe("clearing a launch's markers", () => {
  it("removes that launch's marker files only, keeping other launches', its folders and host pi's", async () => {
    const layout = fabricate();
    const own = ["launch-a.7.a.jsonl", "launch-a.8.b.jsonl"].map((name) =>
      layout.folderMarker("sandbox", name),
    );
    const others = [
      layout.folderMarker("sandbox", "launch-a1.9.c.jsonl"),
      layout.folderMarker("sandbox", "launch-a-1.9.c.jsonl"),
      layout.folderMarker("sandbox", "launch-a.notes"),
      layout.folderMarker("host", "7.a.jsonl"),
    ];
    const folder = join(layout.slugDir, MARKERS_DIR, "sandbox", "launch-a.9.d.jsonl");

    mkdirSync(folder);

    expect(await clearLaunchMarkers(layout.slugDir, "launch-a")).toBe(true);
    expect([...own, ...others, folder].map(existsSync)).toEqual([false, false, true, true, true, true, true]);
  });

  it("does nothing when the markers folder is missing", async () => {
    const layout = fabricate();

    layout.session("old", OLD);

    expect(await clearLaunchMarkers(layout.slugDir, "launch-a")).toBe(true);
    expect(existsSync(join(layout.slugDir, MARKERS_DIR))).toBe(false);
  });

  it("never follows a link at .pi-prune, at sandbox or at a marker", async () => {
    const layout = fabricate();
    const markers = join(layout.slugDir, MARKERS_DIR);
    const target = join(layout.root, "elsewhere");
    const marker = join(target, "sandbox", "launch-a.7.a.jsonl");

    mkdirSync(join(target, "sandbox"), { recursive: true });
    mkdirSync(layout.slugDir, { recursive: true });
    writeFileSync(marker, "");
    symlinkSync(target, markers);

    expect(await clearLaunchMarkers(layout.slugDir, "launch-a")).toBe(false);
    expect(existsSync(marker)).toBe(true);

    rmSync(markers);
    mkdirSync(markers);
    symlinkSync(join(target, "sandbox"), join(markers, "sandbox"));

    expect(await clearLaunchMarkers(layout.slugDir, "launch-a")).toBe(false);
    expect(existsSync(marker)).toBe(true);

    rmSync(join(markers, "sandbox"));
    mkdirSync(join(markers, "sandbox"));
    symlinkSync(marker, join(markers, "sandbox", "launch-a.8.b.jsonl"));

    expect(await clearLaunchMarkers(layout.slugDir, "launch-a")).toBe(true);
    expect(
      [marker, join(markers, "sandbox", "launch-a.8.b.jsonl")].map((path) => lstatSync(path).isFile()),
    ).toEqual([true, false]);
  });
});
