import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PRIVATE_DIR_MODE } from "../../../../../../shared/helpers/index.ts";
import { sessionlessStemsRoot } from "../../../../../platform/shared/index.ts";
import { moveOldSessionlessRuns } from "../../../core/agent-registry/old-runs-folder.ts";
import { tempDir } from "../../support/subagents-harness.ts";

const writeRun = (root: string, id: string, text: string) => {
  const dir = join(root, id, "agents", "run1");

  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "manifest.json"), text);
};

const readRun = (root: string, id: string) =>
  readFileSync(join(root, id, "agents", "run1", "manifest.json"), "utf8");

const setup = () => {
  const agentDir = tempDir();

  return { agentDir, oldRoot: join(agentDir, "pi-subagents"), newRoot: sessionlessStemsRoot(agentDir) };
};

describe("moveOldSessionlessRuns", () => {
  it("moves the whole old folder when the new one is absent", () => {
    const { agentDir, oldRoot, newRoot } = setup();

    writeRun(oldRoot, "s1", "a");
    writeRun(oldRoot, "s2", "b");

    moveOldSessionlessRuns(agentDir);

    expect(existsSync(oldRoot)).toBe(false);
    expect([readRun(newRoot, "s1"), readRun(newRoot, "s2")]).toEqual(["a", "b"]);
  });

  it("moves each id the new folder lacks and leaves a colliding id in the old folder", () => {
    const { agentDir, oldRoot, newRoot } = setup();

    writeRun(oldRoot, "s1", "old");
    writeRun(oldRoot, "s2", "moved");
    writeRun(newRoot, "s1", "new");

    moveOldSessionlessRuns(agentDir);

    expect(readdirSync(oldRoot)).toEqual(["s1"]);
    expect([readRun(oldRoot, "s1"), readRun(newRoot, "s1"), readRun(newRoot, "s2")]).toEqual([
      "old",
      "new",
      "moved",
    ]);
  });

  it("moves nothing when the old folder is a symlink", () => {
    const { agentDir, oldRoot, newRoot } = setup();
    const elsewhere = tempDir();

    writeRun(elsewhere, "s1", "a");
    symlinkSync(elsewhere, oldRoot);

    moveOldSessionlessRuns(agentDir);

    expect(existsSync(newRoot)).toBe(false);
    expect(readRun(oldRoot, "s1")).toBe("a");
  });

  it("does nothing and creates no folder when there is no old folder", () => {
    const { agentDir, newRoot } = setup();

    moveOldSessionlessRuns(agentDir);

    expect(existsSync(newRoot)).toBe(false);
  });

  it.skipIf(process.getuid?.() === 0)("does not throw when a move fails", () => {
    const { agentDir, oldRoot, newRoot } = setup();

    writeRun(oldRoot, "s1", "a");
    mkdirSync(newRoot);
    chmodSync(newRoot, 0o500);

    try {
      expect(() => moveOldSessionlessRuns(agentDir)).not.toThrow();
      expect(readRun(oldRoot, "s1")).toBe("a");
    } finally {
      chmodSync(newRoot, PRIVATE_DIR_MODE);
    }
  });
});
