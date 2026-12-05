import { describe, expect, it } from "vitest";
import { parseFrontmatter } from "../index.ts";

const file = (...lines: string[]) => ["---", ...lines, "---", "Body text.", ""].join("\n");

describe("parseFrontmatter", () => {
  it("parses scalars, lists and block text into typed values and trims the body", () => {
    const parsed = parseFrontmatter(
      file(
        "name: scout",
        'description: "Finds things: fast"',
        "tools: [read, grep]",
        "skills:",
        "  - search",
        "  - 'docs'",
        "limit: 12000",
        "worktree: false",
        "prompt: |",
        "  line one",
        "  line two",
        "model: provider/id:high",
      ),
    );

    expect(parsed).toEqual({
      data: {
        name: "scout",
        description: "Finds things: fast",
        tools: ["read", "grep"],
        skills: ["search", "docs"],
        limit: 12000,
        worktree: false,
        prompt: "line one\nline two\n",
        model: "provider/id:high",
      },
      body: "Body text.",
    });
  });

  it("reads YAML as YAML: comments end a value, null is null and a nested map is an object", () => {
    expect(parseFrontmatter(file("model: a # note", "x: null", "empty:", "nested:", "  key: value"))).toEqual(
      {
        data: { model: "a", x: null, empty: null, nested: { key: "value" } },
        body: "Body text.",
      },
    );
  });

  it("treats a file without frontmatter as body only, CRLF included", () => {
    expect(parseFrontmatter("just text\n")).toEqual({ data: {}, body: "just text" });
    expect(parseFrontmatter("---\r\ndescription: crlf\r\n---\r\nBody")).toEqual({
      data: { description: "crlf" },
      body: "Body",
    });
    expect(parseFrontmatter("---\nname: x\n---")).toEqual({ data: { name: "x" }, body: "" });
  });

  it("returns the parser's message instead of throwing on invalid YAML or a key given twice", () => {
    ["description: Use when: x", 'description: "a" b', "name: twice"].forEach((line) => {
      const parsed = parseFrontmatter(file("name: a", line));

      expect(parsed).toEqual({ error: expect.stringMatching(/^frontmatter is not valid YAML: .+/) });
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
