import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DAYS,
  DEFAULT_DAYS,
  fallbackStemsRoot,
  handoffRoot,
  RUN_MANIFEST,
  readDays,
  runRules,
  runsDir,
  SETTINGS_FILE,
  sessionStem,
  validDays,
} from "../common/session-prune/index.ts";
import * as shared from "../platform/shared/index.ts";
import { useTempDirs } from "./framework/index.ts";

const temp = useTempDirs();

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
