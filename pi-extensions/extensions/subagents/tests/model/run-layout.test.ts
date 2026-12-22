import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createBus } from "../../../../platform/extension-manager/index.ts";
import { runRules } from "../../../../platform/shared/index.ts";
import { createRegistry } from "../../core/agent-registry/registry.ts";
import { MAIN_CALLER } from "../../core/model/agent-record.ts";
import type { BusEvents } from "../../core/model/events.ts";
import { agentsDirFor, MANIFEST_FILE } from "../../core/model/paths.ts";
import { tempDir } from "../support/subagents-harness.ts";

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

describe("run manifests against the shared run rules", () => {
  it("writes manifests whose links prune reads", () => {
    const dir = agentsDirFor({ agentDir: tempDir(), id: "s-1" });
    const registry = createRegistry({ bus: createBus<BusEvents>(), handoffPath: (id) => join(dir, id) });
    const first = registry.create(newAgent(dir));
    const second = registry.create(newAgent(dir, first.id));

    const readRules = (id: string) =>
      runRules(JSON.parse(readFileSync(join(dir, id, MANIFEST_FILE), "utf8")));

    registry.update(first.id, { successorId: second.id, state: "running" });

    expect(readRules(first.id)).toEqual({ links: [second.id] });
    expect(readRules(second.id)).toEqual({ links: [first.id] });
  });
});
