import { describe, expect, it } from "vitest";
import { planFiles, planStatus } from "../support/plan-rows.ts";

describe("plan rows", () => {
  const plan = [
    "Status: done",
    "",
    "Approach: change the thresholds.",
    "## Batch 1",
    "- agent: implementer; description: add caps; files: `src/a.ts`, ./src/b.ts:12, src/new.ts (new)",
    "  task: Goal: ... files: not/a/row.ts",
    "- agent: scout; description: find callers; files: none",
    "## Batch 2",
    "- **agent:** verifier; description: run checks; files: src/a.ts",
  ].join("\n");

  it("collects every named file once, without markup or line numbers, and marks new ones", () => {
    expect(planFiles(plan)).toEqual([
      { path: "src/a.ts", isNew: false },
      { path: "src/b.ts", isNew: false },
      { path: "src/new.ts", isNew: true },
    ]);
  });

  it("reads the status line in plain or emphasised form", () => {
    expect(planStatus(plan)).toBe("done");
    expect(planStatus("**Status:** partial\nmore")).toBe("partial");
    expect(planStatus("no status here")).toBeUndefined();
  });
});
