import { describe, expect, it, vi } from "vitest";
import { announceSessionlessRuns, sessionlessRunRoots } from "../runs/run-roots.ts";

describe("sessionless run roots", () => {
  it("lists each announced root once, also to a separately loaded copy of the module", async () => {
    announceSessionlessRuns("/agent/runs-a");
    announceSessionlessRuns("/agent/runs-a");

    vi.resetModules();

    const copy = await import("../runs/run-roots.ts");

    copy.announceSessionlessRuns("/agent/runs-b");

    expect(copy.sessionlessRunRoots).not.toBe(sessionlessRunRoots);
    expect(sessionlessRunRoots()).toEqual(["/agent/runs-a", "/agent/runs-b"]);
    expect(copy.sessionlessRunRoots()).toEqual(["/agent/runs-a", "/agent/runs-b"]);
  });
});
