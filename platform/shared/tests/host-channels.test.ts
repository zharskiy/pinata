import { describe, expect, it } from "vitest";
import { usageTotals } from "../../../test/framework/index.ts";
import {
  AWAITING_INPUT_CHANNEL,
  BACKGROUND_WORK_CHANNEL,
  BUSY_CHANNEL,
  CONTEXT_BUDGET_CHANNEL,
  HANDOFF_PENDING_CHANNEL,
  HELD_RESULTS_CHANNEL,
  parseAwaitingInput,
  parseBackgroundWork,
  parseBusySignal,
  parseContextBudget,
  parseHandoffPending,
  parseHeldResults,
  parseSessionCost,
  parseUsageReport,
  trackBusy,
} from "../channels/host-channels.ts";

describe("trackBusy", () => {
  it("keeps the busy sources and calls onQuiet only when a known source ends the last one", () => {
    const events: string[] = [];
    const busy = trackBusy({ onBusy: () => events.push("busy"), onQuiet: () => events.push("quiet") });

    busy.receive({ source: "a", busy: true });
    busy.receive({ source: "b", busy: true });
    busy.receive({ source: "a", busy: false });

    expect(busy.sources()).toEqual(["b"]);

    busy.receive({ source: "x", busy: false });
    busy.receive({ source: "b", busy: false });
    busy.receive({ source: "b", busy: false });
    busy.receive({ busy: true });

    expect(events).toEqual(["busy", "busy", "quiet"]);
    expect(busy.sources()).toEqual([]);
  });
});

describe("parseBusySignal", () => {
  it("names the channel pi:busy", () => {
    expect(BUSY_CHANNEL).toBe("pi:busy");
  });

  it("accepts a source name and a busy flag only", () => {
    expect(parseBusySignal({ source: "pi-subagents", busy: true })).toEqual({
      source: "pi-subagents",
      busy: true,
    });
    expect(parseBusySignal({ source: "", busy: true })).toBeUndefined();
    expect(parseBusySignal({ source: "x", busy: "yes" })).toBeUndefined();
    expect(parseBusySignal(null)).toBeUndefined();
    expect(parseBusySignal("busy")).toBeUndefined();
  });
});

describe("parseBackgroundWork", () => {
  it("names the channel pi:background-work", () => {
    expect(BACKGROUND_WORK_CHANNEL).toBe("pi:background-work");
  });

  it("accepts a source name and a whole count from zero", () => {
    expect(parseBackgroundWork({ source: "pi-subagents", count: 2 })).toEqual({
      source: "pi-subagents",
      count: 2,
    });
    expect(parseBackgroundWork({ source: "pi-subagents", count: 0 })).toEqual({
      source: "pi-subagents",
      count: 0,
    });
    expect(parseBackgroundWork({ source: "", count: 1 })).toBeUndefined();
    expect(parseBackgroundWork({ source: "x", count: -1 })).toBeUndefined();
    expect(parseBackgroundWork({ source: "x", count: 1.5 })).toBeUndefined();
    expect(parseBackgroundWork({ source: "x", count: "1" })).toBeUndefined();
    expect(parseBackgroundWork(null)).toBeUndefined();
  });
});

describe("parseHandoffPending", () => {
  it("names the channel pi:handoff-pending", () => {
    expect(HANDOFF_PENDING_CHANNEL).toBe("pi:handoff-pending");
  });

  it("accepts a source name and a pending flag only", () => {
    expect(parseHandoffPending({ source: "pi-session-limits", pending: true })).toEqual({
      source: "pi-session-limits",
      pending: true,
    });
    expect(parseHandoffPending({ source: "", pending: false })).toBeUndefined();
    expect(parseHandoffPending({ source: "x", pending: "yes" })).toBeUndefined();
    expect(parseHandoffPending(null)).toBeUndefined();
  });
});

describe("parseHeldResults", () => {
  it("names the channel pi:held-results", () => {
    expect(HELD_RESULTS_CHANNEL).toBe("pi:held-results");
  });

  it("accepts a source name and a non-empty text only", () => {
    expect(parseHeldResults({ source: "pi-subagents", text: "a" })).toEqual({
      source: "pi-subagents",
      text: "a",
    });
    expect(parseHeldResults({ source: "", text: "a" })).toBeUndefined();
    expect(parseHeldResults({ source: "x", text: "" })).toBeUndefined();
    expect(parseHeldResults({ source: "x", text: ["a"] })).toBeUndefined();
    expect(parseHeldResults(null)).toBeUndefined();
  });
});

describe("parseAwaitingInput", () => {
  it("names the channel pi:awaiting-input", () => {
    expect(AWAITING_INPUT_CHANNEL).toBe("pi:awaiting-input");
  });

  it("accepts a source, a waiting flag and an optional title", () => {
    expect(parseAwaitingInput({ source: "pi-questionnaire", waiting: true, title: "questionnaire" })).toEqual(
      {
        source: "pi-questionnaire",
        waiting: true,
        title: "questionnaire",
      },
    );
    expect(parseAwaitingInput({ source: "pi-questionnaire", waiting: false })).toEqual({
      source: "pi-questionnaire",
      waiting: false,
    });
    expect(parseAwaitingInput({ source: "x", waiting: true, title: "" })).toEqual({
      source: "x",
      waiting: true,
    });
  });

  it("ignores malformed payloads", () => {
    expect(parseAwaitingInput({ source: "", waiting: true })).toBeUndefined();
    expect(parseAwaitingInput({ source: "x", waiting: "yes" })).toBeUndefined();
    expect(parseAwaitingInput({ source: "x", waiting: true, title: 3 })).toBeUndefined();
    expect(parseAwaitingInput(null)).toBeUndefined();
  });
});

describe("parseUsageReport", () => {
  const model = "acme/model-a";

  it("accepts a source, an id, complete usage totals and a model ref", () => {
    const report = { source: "agents", id: "a1", usage: usageTotals(0.1), model };

    expect(parseUsageReport(report)).toEqual(report);
  });

  it("ignores malformed payloads", () => {
    const { cost: _cost, ...withoutCost } = usageTotals(0.1);

    expect(parseUsageReport(undefined)).toBeUndefined();
    expect(parseUsageReport("agents")).toBeUndefined();
    expect(parseUsageReport({ source: "", id: "a1", usage: usageTotals(0.1), model })).toBeUndefined();
    expect(parseUsageReport({ source: "agents", id: 7, usage: usageTotals(0.1), model })).toBeUndefined();
    expect(parseUsageReport({ source: "agents", id: "a1", usage: withoutCost, model })).toBeUndefined();
    expect(parseUsageReport({ source: "agents", id: "a1", usage: usageTotals(-1), model })).toBeUndefined();
    expect(
      parseUsageReport({
        source: "agents",
        id: "a1",
        usage: { ...usageTotals(0.1), totalTokens: Number.NaN },
        model,
      }),
    ).toBeUndefined();
  });

  it("ignores a report without a model ref", () => {
    const report = { source: "agents", id: "a1", usage: usageTotals(0.1) };

    expect(parseUsageReport(report)).toBeUndefined();
    expect(parseUsageReport({ ...report, model: "no-slash" })).toBeUndefined();
    expect(parseUsageReport({ ...report, model: "acme/" })).toBeUndefined();
  });
});

describe("parseSessionCost", () => {
  it("accepts a total and labelled parts", () => {
    const cost = {
      total: { cost: 1.5, tokens: 15 },
      parts: [
        { label: "main", cost: 1, tokens: 10 },
        { label: "agents", cost: 0.5, tokens: 5 },
      ],
      subscription: false,
    };

    expect(parseSessionCost({ ...cost, extra: true })).toEqual(cost);
    expect(parseSessionCost({ total: { cost: 0, tokens: 0 }, parts: [], subscription: true })).toEqual({
      total: { cost: 0, tokens: 0 },
      parts: [],
      subscription: true,
    });
  });

  it("ignores malformed payloads", () => {
    expect(parseSessionCost(undefined)).toBeUndefined();
    expect(parseSessionCost({ total: { cost: 1 }, parts: [], subscription: false })).toBeUndefined();
    expect(
      parseSessionCost({ total: { cost: -1, tokens: 0 }, parts: [], subscription: false }),
    ).toBeUndefined();
    expect(parseSessionCost({ total: { cost: 1, tokens: 0 }, subscription: false })).toBeUndefined();
    expect(
      parseSessionCost({
        total: { cost: 1, tokens: 0 },
        parts: [{ label: "", cost: 1, tokens: 0 }],
        subscription: false,
      }),
    ).toBeUndefined();
    expect(
      parseSessionCost({ total: { cost: 1, tokens: 0 }, parts: [null], subscription: false }),
    ).toBeUndefined();
  });

  it("requires a boolean subscription flag", () => {
    const cost = { total: { cost: 1, tokens: 0 }, parts: [] };

    expect(parseSessionCost(cost)).toBeUndefined();
    expect(parseSessionCost({ ...cost, subscription: "yes" })).toBeUndefined();
    expect(parseSessionCost({ ...cost, subscription: 1 })).toBeUndefined();
  });
});

describe("parseContextBudget", () => {
  const budget = {
    label: "working context",
    warn: { ratio: 0.45, tokens: 125_000 },
    request: { ratio: 0.6, tokens: 175_000 },
  };
  const request = (mark: object) => ({ ...budget, request: { ...budget.request, ...mark } });

  it("names the channel pi:context-budget", () => {
    expect(CONTEXT_BUDGET_CHANNEL).toBe("pi:context-budget");
  });

  it("accepts a labelled budget and ratios up to 1", () => {
    expect(parseContextBudget({ ...budget, extra: true })).toEqual(budget);
    expect(parseContextBudget(request({ ratio: 1 }))).toEqual(request({ ratio: 1 }));
    expect(parseContextBudget(request({ tokens: 100_000_000 }))).toEqual(request({ tokens: 100_000_000 }));
  });

  it("ignores malformed payloads", () => {
    expect(parseContextBudget(undefined)).toBeUndefined();
    expect(parseContextBudget({ ...budget, label: "" })).toBeUndefined();
    expect(parseContextBudget({ ...budget, warn: undefined })).toBeUndefined();
    expect(parseContextBudget({ ...budget, warn: { ratio: 0.45, tokens: "125000" } })).toBeUndefined();
    expect(parseContextBudget(request({ ratio: 0 }))).toBeUndefined();
    expect(parseContextBudget(request({ ratio: 1.1 }))).toBeUndefined();
    expect(parseContextBudget(request({ tokens: -1 }))).toBeUndefined();
    expect(parseContextBudget(request({ tokens: Number.NaN }))).toBeUndefined();
    expect(parseContextBudget(request({ tokens: 100_000_001 }))).toBeUndefined();
  });
});
