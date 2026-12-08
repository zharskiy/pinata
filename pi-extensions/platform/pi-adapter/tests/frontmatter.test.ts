import { describe, expect, it } from "vitest";
import { parseFrontmatter } from "../index.ts";

const file = (...lines: string[]) => ["---", ...lines, "---", "Body text.", ""].join("\n");

describe("parseFrontmatter", () => {
  it("returns the data and the trimmed body", () => {
    expect(parseFrontmatter(file("name: scout", "tools: [read, grep]"))).toEqual({
      data: { name: "scout", tools: ["read", "grep"] },
      body: "Body text.",
    });
  });

  it("returns the parser's message instead of throwing on invalid YAML", () => {
    expect(parseFrontmatter(file("description: Use when: x"))).toEqual({
      error: expect.stringMatching(/^frontmatter is not valid YAML: .+/),
    });
  });

  it("refuses frontmatter that is not a map", () => {
    expect(parseFrontmatter(file("- a", "- b"))).toEqual({
      error: "frontmatter must be a map of keys to values",
    });
    expect(parseFrontmatter(file("just a string"))).toEqual({
      error: "frontmatter must be a map of keys to values",
    });
  });
});
