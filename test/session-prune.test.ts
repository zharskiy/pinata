import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DAYS,
  DEFAULT_DAYS,
  fallbackStemsRoot,
  handoffRoot,
  RUN_MANIFEST,
  readDays,
  readHeader,
  runRules,
  runsDir,
  SETTINGS_FILE,
  sessionStem,
  validDays,
} from "../common/session-prune/index.ts";
import { readSessionHeader } from "../platform/pi-adapter/index.ts";
import * as shared from "../platform/shared/index.ts";
import { useTempDirs } from "./framework/index.ts";

const temp = useTempDirs();

const LIMIT = 64 * 1024;

const header = (fields: Record<string, unknown>) =>
  JSON.stringify({ type: "session", version: 3, ...fields });

const HEADERS: Record<string, string> = {
  valid: `${header({ id: "s-1" })}\n{"type":"message"}\n`,
  parent: `${header({ id: "s-2", parentSession: "/p.jsonl" })}\n`,
  noNewline: header({ id: "s-3" }),
  missingId: `${header({})}\n`,
  numericId: `${header({ id: 7 })}\n`,
  numericParent: `${header({ id: "s-4", parentSession: 7 })}\n`,
  wrongType: `${JSON.stringify({ type: "message", id: "s-5" })}\n`,
  overLong: `${header({ id: "s-6", cwd: "x".repeat(LIMIT) })}\n`,
  atLimit: `${header({ id: "s-7", cwd: "x".repeat(LIMIT - header({ id: "s-7", cwd: "" }).length - 1) })}\n`,
  empty: "",
  blankFirst: `\n${header({ id: "s-8" })}\n`,
  nonJson: "not json\n",
  array: "[1]\n",
  nullLine: "null\n",
  string: '"session"\n',
  crlf: `${header({ id: "s-9" })}\r\n{}\r\n`,
  crOnly: `${header({ id: "s-10" })}\r{}\r`,
  crPadded: `\r${header({ id: "s-11" })}\r\n`,
  bom: `﻿${header({ id: "s-12" })}\n`,
  spaced: `   ${header({ id: "s-13" })}   \n`,
};

const readBoth = async (file: string) => ({
  shared: await readHeader(file),
  pi: await readSessionHeader(file),
});

describe("session-prune's header reader", () => {
  it("reads the same header as pi's reader from every first line", async () => {
    const dir = temp.make("session-prune-header-");

    Object.entries(HEADERS).forEach(([name, text]) => {
      writeFileSync(join(dir, name), text);
    });

    const reads = await Promise.all(Object.keys(HEADERS).map((name) => readBoth(join(dir, name))));

    reads.forEach((read) => {
      expect(read.shared).toEqual(read.pi);
    });
    expect(reads.filter((read) => "header" in read.shared && read.shared.header).length).toBe(9);
  });

  it("tells a vanished file and a folder apart from a header as pi's reader does", async () => {
    const dir = temp.make("session-prune-header-");

    mkdirSync(join(dir, "folder.jsonl"));

    const reads = await Promise.all(
      ["missing.jsonl", "folder.jsonl"].map((name) => readBoth(join(dir, name))),
    );

    expect(reads.map((read) => read.shared)).toEqual([{ gone: true }, { error: "EISDIR" }]);
    reads.forEach((read) => {
      expect(read.shared).toEqual(read.pi);
    });
  });

  it.skipIf(process.getuid?.() === 0)("fails on an unreadable file as pi's reader does", async () => {
    const file = join(temp.make("session-prune-header-"), "locked.jsonl");

    writeFileSync(file, `${header({ id: "s-1" })}\n`);
    chmodSync(file, 0o000);

    const read = await readBoth(file);

    expect(read.shared).toEqual({ error: "EACCES" });
    expect(read.shared).toEqual(read.pi);
  });
});

describe("session-prune's path rules", () => {
  it("names the same run, stem and handoff paths as platform/shared", () => {
    const session = "/agent/sessions/--p--/2026_s-1.jsonl";

    expect(RUN_MANIFEST).toBe(shared.RUN_MANIFEST);
    expect(sessionStem(session)).toBe(shared.sessionStem(session));
    expect(runsDir(sessionStem(session))).toBe(shared.runsDir(shared.sessionStem(session)));
    expect(fallbackStemsRoot("/agent")).toBe(shared.fallbackStemsRoot("/agent"));
    expect(runsDir(sessionStem(session))).toBe(
      shared.sessionRunsDir({ agentDir: "/agent", id: "s-1", file: session }),
    );
    expect(runsDir(join(fallbackStemsRoot("/agent"), "s-1"))).toBe(
      shared.sessionRunsDir({ agentDir: "/agent", id: "s-1" }),
    );
    expect(handoffRoot()).toBe(shared.handoffRoot());
    expect(shared.handoffPath("s-1", { main: true }).startsWith(join(handoffRoot(), "s-1"))).toBe(true);
  });

  it("reads a run manifest's links and worktree as platform/shared does", () => {
    const manifests = [
      undefined,
      null,
      [],
      "text",
      {},
      { predecessorId: "a", successorId: "b" },
      { predecessorId: 1, successorId: null },
      { worktree: true },
      { worktree: { cleanup: "removed" } },
      { worktree: { cleanup: "kept" } },
      { worktree: { cleanup: "branch kept" } },
      { worktree: {} },
      { worktree: 0 },
    ];

    manifests.forEach((manifest) => {
      expect(runRules(manifest)).toEqual(shared.runRules(manifest));
    });
  });
});

describe("session-prune's days rule", () => {
  const VALUES = [0, 1, 7, 180, 36_500, 36_501, -1, 1.5, Number.NaN, "30", null, true, [30], {}];

  it("accepts the same days as the settings schema", () => {
    VALUES.forEach((days) => {
      const parsed = shared.parseSettings({ days: DAYS }, { days }, "file");

      expect(validDays(days)).toBe(parsed.errors.length === 0);
    });
  });

  it("reads the days the extension loads, and none where the extension reports an error", async () => {
    const files = [
      undefined,
      "{}",
      '{"other":1}',
      "[]",
      "7",
      "{",
      ...VALUES.filter((days) => typeof days !== "number" || !Number.isNaN(days)).map((days) =>
        JSON.stringify({ days }),
      ),
    ];

    const outcomes = await Promise.all(
      files.map(async (text) => {
        const agentDir = temp.make("session-prune-days-");

        if (text !== undefined) {
          writeFileSync(join(agentDir, SETTINGS_FILE), text);
        }

        const loaded = shared.loadSettingsFiles({ days: DAYS }, { days: DEFAULT_DAYS }, SETTINGS_FILE, {
          agentDir,
          cwd: agentDir,
          projectTrusted: false,
        });

        return {
          read: await readDays(agentDir),
          loaded: loaded.errors.length > 0 ? undefined : loaded.settings.days,
        };
      }),
    );

    outcomes.forEach(({ read, loaded }) => {
      expect(read).toBe(loaded);
    });
    expect(outcomes[0].read).toBe(DEFAULT_DAYS);
  });
});
