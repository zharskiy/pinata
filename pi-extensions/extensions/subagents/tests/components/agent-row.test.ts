import { describe, expect, it } from "vitest";
import type { ThemeLike } from "../../../../platform/pi-adapter/index.ts";
import { plainTheme } from "../../../../test/framework/index.ts";
import type { AgentRecord } from "../../core/model/agent-record.ts";
import { type RowInput, renderRows } from "../../ui/components/agent-row.ts";
import { agentRecord } from "../support/agent-records.ts";

const NOW = 1_000_200;

const MODEL = "prov/model-a:low";

const record = (patch: Partial<AgentRecord> & { elapsed?: number }): AgentRecord => {
  const { elapsed = 0, ...rest } = patch;

  return agentRecord({ id: "a", model: MODEL, startedAt: NOW - elapsed, turns: 1, ...rest });
};

const closed = (patch: Partial<AgentRecord> & { elapsed: number }) =>
  record({ ...patch, startedAt: 0, endedAt: patch.elapsed });

const row = (entry: AgentRecord, patch: Partial<RowInput> = {}): RowInput => ({
  record: entry,
  depth: 0,
  first: true,
  openDescendants: 0,
  ...patch,
});

const scout = record({
  agent: "scout",
  description: "Map the auth module",
  elapsed: 65_000,
  toolCalls: 4,
  tokens: 12_300,
});

const queued = record({ agent: "worker", description: "Rename parseDate callers", state: "queued" });

const doneScout = closed({
  agent: "scout",
  description: "Map the auth module",
  state: "done",
  elapsed: 65_000,
  toolCalls: 4,
  tokens: 12_300,
  cost: 0.04,
});

const SAMPLE: RowInput[] = [
  row(scout),
  row(
    record({
      agent: "reviewer",
      description: "Review the diff of PR 5",
      elapsed: 45_000,
      toolCalls: 2,
      tokens: 8_200,
    }),
    { selected: true, openDescendants: 1 },
  ),
  row(
    record({
      agent: "scout",
      description: "Find callers of login",
      elapsed: 12_000,
      toolCalls: 3,
      tokens: 1_100,
    }),
    { depth: 1 },
  ),
  row(queued),
  row(record({ agent: "worker", description: "Fix the login redirect", state: "grace", elapsed: 123_000 })),
  row(doneScout),
  row(
    closed({
      agent: "worker",
      description: "Fix the login redirect",
      state: "failed",
      elapsed: 130_000,
      toolCalls: 31,
      tokens: 52_400,
      error: "tests failed twice",
    }),
  ),
  row(closed({ agent: "worker", description: "Fix the login redirect", state: "stopped", elapsed: 3_000 })),
  row(
    closed({
      agent: "planner",
      chainIndex: 3,
      description: "Plan the auth rewrite",
      state: "handoff",
      elapsed: 3_720_000,
      toolCalls: 88,
    }),
  ),
];

const rendered = (rows: RowInput[], width: number, theme: ThemeLike = plainTheme) =>
  renderRows(rows, NOW, width, theme);

describe("agent rows", () => {
  it("draws the 80-column sample with aligned columns and the model dropped", () => {
    expect(rendered(SAMPLE, 80)).toEqual([
      "   ⠹ scout          Map the auth module   Elapsed 1m 5s · 4 calls · 12.3k tokens",
      " › ⠹ reviewer (+1)  Review the diff o...  Elapsed 45s · 2 calls · 8.2k tokens",
      "   ↳ ⠹ scout        Find callers of l...  Elapsed 12s · 3 calls · 1.1k tokens",
      "   ◌ worker         Rename parseDate ...  Queued",
      "   ◌ worker         Fix the login red...  Stopping · Elapsed 2m 3s",
      "   ✓ scout          Map the auth module   1m 5s · 4 calls · 12.3k tokens · $0.04",
      "   ✗ worker         Fix the login red...  2m 10s · 31 calls · 52.4k tokens",
      "   ⊘ worker         Fix the login red...  Stopped · 3s · 0 calls",
      "   ⊘ planner #3     Plan the auth rew...  Handed off · 1h 2m · 88 calls",
    ]);
  });

  it("keeps every line within the width", () => {
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 20, 40, 80].forEach((width) => {
      rendered(SAMPLE, width).forEach((line) => {
        expect(plainTheme.width(line)).toBeLessThanOrEqual(width);
      });
    });
  });
});
