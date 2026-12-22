import { describe, expect, it } from "vitest";
import { parseDefinition } from "../../../core/agent-definitions/loader.ts";
import {
  type AgentTemplate,
  agentTemplate,
  DESCRIPTION_PLACEHOLDER,
} from "../../../core/agent-setup/agent-template.ts";

const parse = (template: AgentTemplate) =>
  parseDefinition(agentTemplate(template), "x.md", { path: "", source: "user" });

describe("agent template", () => {
  it("writes a lead that loads with the lead defaults", () => {
    const { definition, errors, warnings } = parse({
      name: "docs-writer",
      description: "Use for writing docs.",
      kind: "lead",
      model: "provider/model-id:high",
    });

    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
    expect(definition).toMatchObject({
      name: "docs-writer",
      description: "Use for writing docs.",
      model: "provider/model-id",
      thinking: "high",
      limit: 120_000,
      tools: ["read", "grep", "find", "ls", "edit", "write", "bash"],
      skills: [],
      subagents: ["scout"],
      worktree: false,
      mcp: true,
    });
  });

  it("writes a read-only chore without subagents or MCP", () => {
    const { definition, errors } = parse({
      name: "lookup",
      description: "Use for lookups.",
      kind: "chore",
      model: "",
    });

    expect(errors).toEqual([]);
    expect(definition).toMatchObject({
      limit: 80_000,
      tools: ["read", "grep", "find", "ls"],
      subagents: [],
      mcp: false,
    });
    expect(definition?.model).toBeUndefined();
  });

  it("puts a placeholder in an empty description and quotes one YAML would misread", () => {
    const described = (description: string) =>
      parse({ name: "a", description, kind: "lead", model: "" }).definition?.description;

    expect(described("  ")).toBe(DESCRIPTION_PLACEHOLDER);
    expect(described("two\nlines")).toBe("two lines");
    expect(described("Use when: x")).toBe("Use when: x");
  });
});
