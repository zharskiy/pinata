import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  fallbackStemsRoot,
  RUN_MANIFEST,
  runRules,
  runsDir,
  sessionStem,
} from "../../../../common/session-prune/index.ts";
import { createBus } from "../../../../platform/extension-manager/index.ts";
import { createRegistry } from "../../core/agent-registry/registry.ts";
import { MAIN_CALLER } from "../../core/model/agent-record.ts";
import type { BusEvents } from "../../core/model/events.ts";
import { agentsDirFor, MANIFEST_FILE, type RunCleanup } from "../../core/model/paths.ts";
import { tempDir } from "../support/subagents-harness.ts";

const KEEPS: Record<RunCleanup, boolean> = { removed: false, "branch kept": true, kept: true };

const newAgent = (dir: string, predecessorId?: string) => ({
  agent: "scout",
  description: "search",
  callerId: MAIN_CALLER,
  depth: 1,
  batchId: "b-1",
  dir,
  contextLimit: 100_000,
  predecessorId,
});

describe("agent run layout against session-prune", () => {
  it("writes runs and manifests where session-prune looks for them", () => {
    const file = "/agent/sessions/--p--/2026_s-1.jsonl";

    expect(agentsDirFor({ agentDir: "/agent", id: "s-1", file })).toBe(runsDir(sessionStem(file)));
    expect(agentsDirFor({ agentDir: "/agent", id: "s-1" })).toBe(
      runsDir(join(fallbackStemsRoot("/agent"), "s-1")),
    );
    expect(MANIFEST_FILE).toBe(RUN_MANIFEST);
  });

  it("writes manifests whose links and worktree cleanup session-prune reads", () => {
    const dir = agentsDirFor({ agentDir: tempDir(), id: "s-1" });
    const registry = createRegistry({ bus: createBus<BusEvents>(), handoffPath: (id) => join(dir, id) });
    const first = registry.create(newAgent(dir));
    const second = registry.create(newAgent(dir, first.id));
    const worktree = { path: "/w", branch: "agent/scout", base: "main", cwd: "/w" };

    const readRules = (id: string) =>
      runRules(JSON.parse(readFileSync(join(dir, id, MANIFEST_FILE), "utf8")));

    registry.update(first.id, { successorId: second.id, worktree });

    expect(readRules(first.id)).toEqual({ links: [second.id], keep: true });

    (Object.keys(KEEPS) as RunCleanup[]).forEach((cleanup) => {
      registry.update(second.id, { worktree: { ...worktree, cleanup } });

      expect(readRules(second.id)).toEqual({ links: [first.id], keep: KEEPS[cleanup] });
    });
  });
});
