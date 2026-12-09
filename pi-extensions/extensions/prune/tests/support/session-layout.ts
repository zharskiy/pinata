import { mkdirSync, readdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RUN_MANIFEST, runsDir } from "../../../../../shared/common/session-prune/index.ts";
import { createFakeHost, useTempDirs } from "../../../../test/framework/index.ts";

const DAY_MS = 86_400_000;

const NOW = Math.floor(Date.now() / 1000) * 1000;

export const daysAgo = (days: number) => NOW - days * DAY_MS;

export const OLD = daysAgo(90);

export const RECENT = daysAgo(5);

const temp = useTempDirs();

export const touch = (path: string, time: number) => {
  utimesSync(path, new Date(time), new Date(time));
};

const runFiles = (dir: string, id: string, touched: number) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "result.md"), "done\n");
  writeFileSync(join(dir, RUN_MANIFEST), JSON.stringify({ id, state: "running" }));

  readdirSync(dir).forEach((name) => {
    touch(join(dir, name), touched);
  });
  touch(dir, touched);

  return dir;
};

export const fabricate = () => {
  const root = temp.make("pi-prune-");
  const agentDir = join(root, "agent");
  const slugDir = join(agentDir, "sessions", "--project--");
  const handoffRoot = join(root, "pi-handoff");
  const host = createFakeHost({ agentDir });

  mkdirSync(handoffRoot, { mode: 0o700 });

  const sessionIn = (dir: string, stem: string, touched = NOW, parentSession?: string) => {
    const file = join(dir, `${stem}.jsonl`);

    mkdirSync(dir, { recursive: true });
    writeFileSync(
      file,
      `${JSON.stringify({ type: "session", version: 3, id: stem, cwd: root, parentSession })}\n`,
    );
    touch(file, touched);

    return file;
  };

  const session = (stem: string, touched = NOW, parentSession?: string) =>
    sessionIn(slugDir, stem, touched, parentSession);

  const run = (stem: string, id: string, touched = NOW) =>
    runFiles(join(runsDir(join(slugDir, stem)), id), id, touched);

  const empty = (name: string, touched = daysAgo(2)) => {
    const dir = join(handoffRoot, name);

    mkdirSync(dir);
    touch(dir, touched);

    return dir;
  };

  const marker = (sessionId: string, pid: number) => {
    const file = join(agentDir, "pi-prune", "live", `${sessionId}.${pid}.json`);

    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, JSON.stringify({ id: sessionId, pid, file: null, parentSession: null }));

    return file;
  };

  const folderMarker = (kind: "host" | "sandbox", name: string) => {
    const file = join(slugDir, ".pi-prune", kind, name);

    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, "");

    return file;
  };

  return { root, agentDir, slugDir, handoffRoot, host, sessionIn, session, run, empty, marker, folderMarker };
};
