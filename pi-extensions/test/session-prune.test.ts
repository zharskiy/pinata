import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DAYS,
  DEFAULT_DAYS,
  handoffRoot,
  readDays,
  SETTINGS_FILE,
  validDays,
} from "../../shared/common/session-prune/index.ts";
import * as shared from "../platform/shared/index.ts";
import { useTempDirs } from "./framework/index.ts";

const temp = useTempDirs();

describe("session-prune's handoff path", () => {
  it("names the same handoff root as platform/shared", () => {
    expect(handoffRoot()).toBe(shared.handoffRoot());
    expect(shared.handoffPath("s-1", { main: true }).startsWith(join(handoffRoot(), "s-1"))).toBe(true);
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
