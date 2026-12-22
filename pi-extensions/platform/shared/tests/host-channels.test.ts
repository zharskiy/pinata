import { describe, expect, it } from "vitest";
import { usageTotals } from "../../../test/framework/index.ts";
import {
  parseAwaitingInput,
  parseBackgroundWork,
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

describe("parseBackgroundWork", () => {
  it("accepts a whole count from zero, so a source can report it has settled", () => {
    expect(parseBackgroundWork({ source: "pi-subagents", count: 2 })).toEqual({
      source: "pi-subagents",
      count: 2,
    });
    expect(parseBackgroundWork({ source: "pi-subagents", count: 0 })).toEqual({
      source: "pi-subagents",
      count: 0,
    });
  });
});

describe("parseHandoffPending", () => {
  it("accepts a source name and a pending flag", () => {
    expect(parseHandoffPending({ source: "pi-session-limits", pending: true })).toEqual({
      source: "pi-session-limits",
      pending: true,
    });
  });
});

describe("parseHeldResults", () => {
  it("accepts a source name and a text", () => {
    expect(parseHeldResults({ source: "pi-subagents", text: "a" })).toEqual({
      source: "pi-subagents",
      text: "a",
    });
  });
});

describe("parseAwaitingInput", () => {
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
    expect(parseUsageReport({ source: "agents", id: "a1", usage: usageTotals(0.1) })).toBeUndefined();
    expect(
      parseUsageReport({ source: "agents", id: "a1", usage: usageTotals(0.1), model: "no-slash" }),
    ).toBeUndefined();
    expect(
      parseUsageReport({ source: "agents", id: "a1", usage: usageTotals(0.1), model: "acme/" }),
    ).toBeUndefined();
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
});

describe("parseContextBudget", () => {
  const budget = {
    label: "working context",
    warn: { ratio: 0.45, tokens: 125_000 },
    request: { ratio: 0.6, tokens: 175_000 },
  };
  const request = (mark: object) => ({ ...budget, request: { ...budget.request, ...mark } });

  it("accepts a labelled budget and ratios up to 1", () => {
    expect(parseContextBudget({ ...budget, extra: true })).toEqual(budget);
    expect(parseContextBudget(request({ ratio: 1 }))).toEqual(request({ ratio: 1 }));
    expect(parseContextBudget(request({ tokens: 100_000_000 }))).toEqual(request({ tokens: 100_000_000 }));
  });
});
