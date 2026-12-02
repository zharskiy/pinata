import { describe, expect, it } from "vitest";
import { budgetLimit, limitLevel, workingContextText } from "../handoff/handoff-limit.ts";

const limit = { request: 100_000, warn: 80_000 };

describe("limit level", () => {
  it("is unknown without tokens or a limit", () => {
    expect(limitLevel(null, limit)).toBe("unknown");
    expect(limitLevel(10, undefined)).toBe("unknown");
  });

  it("goes normal, soft and hard as tokens grow", () => {
    expect(limitLevel(79_999, limit)).toBe("normal");
    expect(limitLevel(80_000, limit)).toBe("soft");
    expect(limitLevel(100_000, limit)).toBe("hard");
  });
});

const budget = {
  label: "working context",
  warn: { ratio: 0.45, tokens: 125_000 },
  request: { ratio: 0.6, tokens: 175_000 },
};

describe("budgetLimit", () => {
  it("requests at the request mark and warns at the warn mark", () => {
    expect(budgetLimit(200_000, budget)).toEqual({ request: 120_000, warn: 90_000 });
  });

  it("caps the thresholds by tokens on a large window", () => {
    expect(budgetLimit(1_000_000, budget)).toEqual({ request: 175_000, warn: 125_000 });
  });

  it("keeps the ratios when they are below the caps", () => {
    expect(budgetLimit(100_000, budget)).toEqual({ request: 60_000, warn: 45_000 });
  });

  it("puts the warn line above the request line when the soft threshold is above the hard one", () => {
    const inverted = {
      ...budget,
      warn: { ratio: 0.9, tokens: 125_000 },
      request: { ratio: 0.75, tokens: 175_000 },
    };

    expect(limitLevel(80_000, budgetLimit(100_000, inverted))).toBe("hard");
    expect(limitLevel(70_000, budgetLimit(100_000, inverted))).toBe("normal");
  });

  it("is undefined for an unknown window", () => {
    expect(budgetLimit(0, budget)).toBeUndefined();
  });
});

describe("working context text", () => {
  it("reads the tokens against the handoff point", () => {
    expect(workingContextText(81_200, 100_000)).toBe("working context 81.2k of 100k");
  });
});
