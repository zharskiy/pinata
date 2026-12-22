import { describe, expect, it } from "vitest";
import type { SessionCost } from "../../../platform/shared/index.ts";
import { footerText } from "../ui/footer-text.ts";

const totals = (main: number, sources: { source: string; cost: number }[]): SessionCost => {
  const parts = [
    { label: "main", cost: main, tokens: 0 },
    ...sources.map(({ source, cost }) => ({ label: source, cost, tokens: 0 })),
  ];

  return {
    total: { cost: parts.reduce((sum, part) => sum + part.cost, 0), tokens: 0 },
    parts: sources.some((entry) => entry.cost > 0) ? parts : [],
    subscription: false,
  };
};

describe("footer", () => {
  it("formats costs in dollars with two decimals and rounds the raw total", () => {
    const text = footerText(totals(0.1234, [{ source: "agents", cost: 0.0534 }]));

    expect(text).toBe("main $0.12 · agents $0.05 · total $0.18");
  });
});
