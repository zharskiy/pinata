import { describe, expect, it } from "vitest";
import { plainTheme } from "../../../../test/framework/index.ts";
import { agentReceipt } from "../../core/components/receipt.ts";
import type { AgentRecord } from "../../core/model/agent-record.ts";
import { receiptText } from "../../ui/components/format.ts";
import { agentRecord } from "../support/agent-records.ts";

const worked = { startedAt: 0, toolCalls: 4, tokens: 12_300, cost: 0.04, turns: 2 };

const shown = (patch: Partial<AgentRecord>, live = true, reason?: string, room = 200) =>
  receiptText(agentReceipt(agentRecord({ id: "a", ...patch }), 65_000, { live, reason }), room, plainTheme);

describe("format helpers", () => {
  it("composes one receipt per agent state", () => {
    expect(shown({ ...worked, activity: "grep TODO" })).toBe(
      "Elapsed 1m 5s · 4 calls · 12.3k tokens · $0.04 · grep TODO",
    );
    expect(shown({ ...worked }, false)).toBe("Running");
    expect(shown({ state: "running" })).toBe("Starting");
    expect(shown({ state: "queued" })).toBe("Queued");
    expect(shown({ state: "grace", startedAt: 0 })).toBe("Stopping · Elapsed 1m 5s");
    expect(shown({ ...worked, startedAt: Number.NaN })).toBe("4 calls · 12.3k tokens · $0.04");
    expect(shown({ ...worked, state: "done", endedAt: 65_000 })).toBe(
      "1m 5s · 4 calls · 12.3k tokens · $0.04",
    );
    expect(shown({ ...worked, state: "failed", endedAt: 65_000 }, true, "tests failed twice")).toBe(
      "tests failed twice · 1m 5s · 4 calls · 12.3k tokens · $0.04",
    );
    expect(shown({ state: "stopped", endedAt: 3_000 })).toBe("Stopped · 3s · 0 calls");
    expect(shown({ ...worked, state: "handoff", endedAt: 3_720_000 })).toBe(
      "Handed off · 1h 2m · 4 calls · 12.3k tokens · $0.04",
    );
  });
});
