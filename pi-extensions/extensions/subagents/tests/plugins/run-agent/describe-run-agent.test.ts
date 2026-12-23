import { describe, expect, it } from "vitest";
import { describeRunAgent } from "../../../core/run-agent/tools.ts";

const agents = [
  {
    name: "reviewer",
    description: "Reviews a change.",
    limit: 80000,
    model: "beta/nova-6-luna",
    thinking: "high",
  },
  { name: "explorer", description: "Searches the repo.", limit: 100000 },
];

const GUIDE = "How to delegate:\n- When: early.";

const general = {
  name: "general",
  description: "Use only when no other agent fits the work.",
  limit: 100000,
  model: "beta/nova-6.1-sol",
  subagents: ["explorer", "reviewer"],
};

describe("run_agent description", () => {
  it("lists the allowed agents with their models and limits, then the limits and the guide", () => {
    const text = describeRunAgent(agents, { maxConcurrent: 4 }, GUIDE);

    expect(text).toContain(
      "- explorer: Searches the repo. (model of the main session, context limit 100000 tokens)\n- reviewer: Reviews a change. (model beta/nova-6-luna:high, context limit 80000 tokens)",
    );
    expect(text).toContain("at most 4 agents run at the same time");
  });

  it("lists every agent the same way, by name, with what it may start", () => {
    const text = describeRunAgent([general, ...agents], { maxConcurrent: 4 }, GUIDE);

    expect(text).toContain(
      "Agents you may start:\n\n- explorer: Searches the repo. (model of the main session, context limit 100000 tokens)\n- general: Use only when no other agent fits the work. (model beta/nova-6.1-sol, context limit 100000 tokens, may start explorer, reviewer)\n- reviewer: ",
    );
  });

  it("adds the Cap line only when a child cap is given, first under Limits", () => {
    const main = describeRunAgent(agents, { maxConcurrent: 4 }, GUIDE);
    const child = describeRunAgent(agents, { maxConcurrent: 4, childCap: 6 }, GUIDE);

    expect(main).not.toContain("- Cap:");
    expect(child).toContain(
      "Limits:\n- Cap: you may start at most 6 agents in this run, across all your batches; further calls are refused. Never hand your whole task to another agent: if you cannot finish it, return `Status: partial` with what is left under Open.\n- Concurrency:",
    );
  });
});
