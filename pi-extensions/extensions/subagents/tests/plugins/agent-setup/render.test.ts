import { describe, expect, it } from "vitest";
import { key, plainTheme } from "../../../../../test/framework/index.ts";
import { initialSetup, type SetupContext, type SetupState } from "../../../ui/agent-setup/form.ts";
import { renderSetup } from "../../../ui/agent-setup/setup-render.ts";
import { context, PATHS, press, proposedContext, render } from "../../support/setup-context.ts";

const EVERY_PROJECT = " Project not trusted: only the user file applies, to every project.";

describe("agent setup rendering", () => {
  it("renders the agent tab with its fields, tools note and MCP line", () => {
    const lines = render(context(), initialSetup(context()));

    expect(lines.slice(1, 3)).toEqual([" Leads   □ lead  □ helper", " Chores  □ chore  ✓ Submit"]);
    expect(lines.slice(lines.indexOf(" lead"), lines.indexOf(" lead") + 4)).toEqual([
      " lead",
      " Leads things.",
      "",
      "",
    ]);
    expect(lines).toContain(" › Model     acme/big");
    expect(lines).toContain("   Thinking  high");
    expect(lines).toContain("   Skills    all (every skill of the agent's caller)");
    expect(lines).toContain("   Previous  all · acme/big · high (in use)");
    expect(lines.some((line) => line.includes("Suggested"))).toBe(false);
    expect(lines.some((line) => line === " Tools: all; fixed per agent; /agents create makes your own")).toBe(
      true,
    );
    expect(lines.some((line) => line.startsWith(" MCP: on"))).toBe(true);
  });

  it("lists the changes and only the user file on the submit tab when untrusted, saying it applies everywhere", () => {
    const ctx = context(false);
    const edited = press(ctx, initialSetup(ctx), key("down"), key("enter"), key("home"), key("enter"));
    const lines = render(ctx, press(ctx, edited.state, key("left")).state);

    expect(lines).toContain(" Changes");
    expect(lines).toContain(" lead: thinking off (was high)");
    expect(lines).toContain(` › 1. User  ${PATHS.user}`);
    expect(lines).toContain(EVERY_PROJECT);
    expect(lines.some((line) => line.includes(PATHS.project))).toBe(false);
    expect(lines.some((line) => line.includes("enter to save"))).toBe(true);
  });
});

describe("agent setup layout", () => {
  const LONG =
    "Reviews diffs for correctness, missing tests, risky changes and unclear naming, then reports every finding grouped by severity with file and line, and suggests the smallest fix for each.";

  const wide = (trusted: boolean): SetupContext => {
    const base = proposedContext(trusted);

    return {
      ...base,
      agents: base.agents.map((agent) =>
        agent.name === "helper"
          ? { ...agent, description: LONG, tools: ["read", "grep", "find", "ls", "bash", "edit", "write"] }
          : agent,
      ),
      models: Array.from({ length: 20 }, (_, index) => ({
        ref: `acme/model-${index}`,
        contextWindow: 100_000,
        cost: { input: 1, output: 2 },
        thinking: ["off", "low", "high"],
      })),
      skills: [
        ...base.skills,
        { name: "review", description: LONG, scope: "user" as const, path: "/skills/review/SKILL.md" },
      ],
    };
  };

  const at80 = (ctx: SetupContext, state: SetupState, width = 80) =>
    renderSetup(ctx, state, PATHS, plainTheme, width);

  const tabbed = (ctx: SetupContext, count: number, state = initialSetup(ctx)) =>
    press(ctx, state, ...Array.from({ length: count }, () => key("tab"))).state;

  it("fits every line to 40 columns and keeps the esc hint", () => {
    const ref = "acme/an-extremely-long-model-reference-for-narrow-forms";
    const base = wide(true);
    const ctx = {
      ...base,
      agents: base.agents.map((agent) =>
        agent.proposed ? { ...agent, proposed: { ...agent.proposed, model: ref } } : agent,
      ),
      models: [
        ...base.models,
        { ref, contextWindow: 100_000, cost: { input: 1, output: 2 }, thinking: ["high"] },
      ],
    };
    const start = initialSetup(ctx);
    const applied = press(ctx, start, key("down"), key("down"), key("down"), key("enter")).state;
    const submit = tabbed(ctx, ctx.agents.length);
    const picker = press(ctx, start, key("enter")).state;
    const narrow = (state: SetupState) => at80(ctx, state, 40);

    [start, applied, submit, picker].forEach((state) => {
      expect(narrow(state).every((line) => plainTheme.width(line) <= 40)).toBe(true);
      expect(narrow(state).at(-2)).toMatch(/^ esc /);
    });
  });
});
