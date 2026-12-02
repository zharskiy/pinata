import { describe, expect, it } from "vitest";
import { parseContextBudget } from "../../../platform/shared/index.ts";
import { contextBudget, type Limits, limitsSchema } from "../core/settings.ts";

const edgeLimits = (edge: (rule: { min: number; max: number }) => number) =>
  Object.fromEntries(
    Object.entries(limitsSchema).map(([key, rule]) => [
      key,
      rule.type === "number" ? edge(rule) : Number.NaN,
    ]),
  ) as Limits;

describe("published context budget bounds", () => {
  it("publishes a budget the channel accepts at the schema's maximum settings", () => {
    const budget = contextBudget(edgeLimits((rule) => rule.max));

    expect(parseContextBudget(budget)).toEqual(budget);
  });

  it("publishes a budget the channel accepts just above the schema's exclusive minimum", () => {
    const budget = contextBudget(edgeLimits((rule) => rule.min + Number.EPSILON));

    expect(parseContextBudget(budget)).toEqual(budget);
  });
});
