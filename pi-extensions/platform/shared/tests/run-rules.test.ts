import { describe, expect, it } from "vitest";
import { runRules } from "../runs/run-layout.ts";

describe("runRules", () => {
  it.each([
    [undefined, { links: [], keep: false }],
    [null, { links: [], keep: false }],
    [[], { links: [], keep: false }],
    ["text", { links: [], keep: false }],
    [{}, { links: [], keep: false }],
    [
      { predecessorId: "p", successorId: "s" },
      { links: ["p", "s"], keep: false },
    ],
    [
      { predecessorId: 7, successorId: null },
      { links: [], keep: false },
    ],
    [
      { predecessorId: 7, worktree: { cleanup: "removed" } },
      { links: [], keep: false },
    ],
    [{ worktree: { path: "/w" } }, { links: [], keep: true }],
    [{ worktree: {} }, { links: [], keep: true }],
    [{ worktree: { cleanup: "branch kept" } }, { links: [], keep: true }],
    [{ worktree: { cleanup: "kept" } }, { links: [], keep: true }],
    [{ worktree: true }, { links: [], keep: true }],
    [{ worktree: 0 }, { links: [], keep: false }],
  ])("reads %j as %j", (manifest, rules) => {
    expect(runRules(manifest)).toEqual(rules);
  });
});
