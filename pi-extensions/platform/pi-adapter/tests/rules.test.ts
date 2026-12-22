import { describe, expect, it } from "vitest";
import { plainTheme } from "../../../test/framework/index.ts";
import { labelledRule } from "../ui/rules.ts";

describe("labelledRule", () => {
  it("fills the width after the label", () => {
    const line = labelledRule(plainTheme, 60, "worked 42s");

    expect(line.startsWith("── worked 42s ─")).toBe(true);
    expect(plainTheme.width(line)).toBe(60);
  });

  it("cuts a label that does not fit and keeps the width", () => {
    const line = labelledRule(plainTheme, 12, "worked 42s");

    expect(line).toContain("...");
    expect(plainTheme.width(line)).toBe(12);
  });

  it("draws only the line below six columns", () => {
    expect(labelledRule(plainTheme, 4, "worked 42s")).toBe("────");
  });
});
