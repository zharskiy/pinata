import { describe, expect, it } from "vitest";
import { formatCost, formatMoney, formatPercent, formatTokens, formatWindow } from "../text/format.ts";

describe("shared formatters", () => {
  it("formats tokens as 999, 1.0k, 1.2M", () => {
    expect(formatTokens(999)).toBe("999");
    expect(formatTokens(1000)).toBe("1.0k");
    expect(formatTokens(1_234_567)).toBe("1.2M");
    expect([999_949, 999_950].map(formatTokens)).toEqual(["999.9k", "1.0M"]);
  });

  it("formats context windows in whole thousands or tenths of a million", () => {
    expect([512, 200_000, 1_000_000, 1_048_576].map(formatWindow)).toEqual(["512", "200k", "1M", "1.0M"]);
  });

  it("formats a cost or percentage that is not a finite number as empty", () => {
    expect(formatCost(Number.NaN)).toBeUndefined();
    expect(formatMoney(Number.NaN)).toBe("$0.00");
    expect(formatPercent(Number.NaN)).toBe("");
  });
});

describe("costs and calls", () => {
  it("formats money with two decimals, <$0.01 for fractions and omits or shows zero", () => {
    expect([0.004, 12.3].map((usd) => formatCost(usd))).toEqual(["<$0.01", "$12.30"]);
    expect(formatCost(0)).toBeUndefined();
    expect(formatMoney(0)).toBe("$0.00");
  });

  it("formats percentages whole by default and with the digits asked for", () => {
    expect(formatPercent(41.6)).toBe("42%");
    expect(formatPercent(12.34, 1)).toBe("12.3%");
  });
});
