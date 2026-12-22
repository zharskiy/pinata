import { describe, expect, it } from "vitest";
import {
  HINT_STATUS_PREFIX,
  MIRROR_STATUS_PREFIX,
  type SessionCost,
} from "../../../platform/shared/index.ts";
import { paintRecordingTheme, plainTheme } from "../../../test/framework/index.ts";
import type { FooterState } from "../core/segments.ts";
import { renderFooter } from "../ui/render.ts";

const model = { name: "test-model", reasoning: true };

const plainTotals: SessionCost = {
  total: { cost: 4.42, tokens: 162_400 },
  parts: [],
  subscription: false,
};

const withAgents: SessionCost = {
  total: { cost: 4.42, tokens: 162_400 },
  parts: [
    { label: "main", cost: 4, tokens: 150_000 },
    { label: "agents", cost: 0.42, tokens: 12_400 },
  ],
  subscription: false,
};

const state = (patch: Partial<FooterState> = {}): FooterState => ({
  context: { tokens: 150_100, window: 1_000_000, percent: 15 },
  model,
  thinking: "high",
  cycleKey: "shift+tab",
  cwd: "/work/my-project",
  sessionName: undefined,
  cost: plainTotals,
  cache: undefined,
  budget: undefined,
  ...patch,
});

type Options = { branch?: string | null; statuses?: Map<string, string>; width?: number };

const render = (patch: Partial<FooterState> = {}, options: Options = {}) =>
  renderFooter(
    plainTheme,
    state(patch),
    { branch: options.branch ?? null, statuses: options.statuses ?? new Map() },
    options.width ?? 200,
  );

const paint = (patch: Partial<FooterState>) => {
  const recording = paintRecordingTheme();

  renderFooter(recording.theme, state(patch), { branch: null, statuses: new Map() }, 200);

  return recording;
};

const full = { sessionName: "refactor", cache: 73, cost: withAgents };

describe("renderFooter", () => {
  it("draws the idle block over three lines", () => {
    const lines = render(
      { sessionName: "refactor", cache: 73, context: { tokens: 13_040, window: 163_000, percent: 8 } },
      { branch: "main", width: 80 },
    );

    expect(lines).toEqual([
      "",
      " my-project on main · refactor                        test-model · thinking high",
      " context 13.0k of 163k · cache 73%                         162.4k tokens · $4.42",
      " shift+tab to cycle thinking",
      "",
    ]);
  });

  it("marks unknown context and a missing model", () => {
    const lines = render({ context: { tokens: null, window: 0, percent: null }, model: undefined });

    expect(lines[1]).toContain("no model");
    expect(lines[2]).toContain("context ?");
    expect(lines[2]).not.toContain("of ");
  });

  it("never draws a line wider than the width", () => {
    const patch = { ...full, sessionName: "a-long-session-name" };

    [20, 30, 40, 60, 80].forEach((width) => {
      render(patch, { branch: "a-long-branch-name", width }).forEach((line) => {
        expect(plainTheme.width(line)).toBeLessThanOrEqual(width);
      });
    });
  });
});

describe("renderFooter statuses", () => {
  it("draws every hint status in the hint row, ordered by key", () => {
    const statuses = new Map([
      [`${HINT_STATUS_PREFIX}zeta`, "z hint"],
      [`${HINT_STATUS_PREFIX}alpha`, "a hint"],
    ]);

    expect(render({}, { statuses })[3]).toMatch(/shift\+tab to cycle thinking · a hint · z hint/);
  });

  it("lists one line per other status by key, collapses whitespace and hides mirror statuses", () => {
    const statuses = new Map([
      ["zeta", "last"],
      [`${MIRROR_STATUS_PREFIX}totals`, "main $1.000 · total $1.000"],
      ["alpha", "  first\n  line "],
      ["empty", "   "],
    ]);

    expect(render({}, { statuses }).slice(-4)).toEqual(["", " first line", " last", ""]);
  });
});

describe("renderFooter with handoff limits", () => {
  const budget = {
    label: "working context",
    warn: { ratio: 0.45, tokens: 125_000 },
    request: { ratio: 0.6, tokens: 175_000 },
  };
  const window = 272_000;
  const withLimits = (tokens: number): Partial<FooterState> => ({
    context: { tokens, window, percent: (tokens / window) * 100 },
    budget,
  });

  it("shows the count past the handoff point unclamped, in the error colour", () => {
    const errors = paint(withLimits(170_000))
      .painted.filter(({ token }) => token === "error")
      .map(({ text }) => text);

    expect(render(withLimits(170_000))[2]).toContain("working context 170.0k of 163k");
    expect(errors).toEqual(expect.arrayContaining(["170.0k", "of 163k"]));
  });
});
