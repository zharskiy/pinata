import { describe, expect, it } from "vitest";
import { plugins } from "../api/plugins.ts";
import { createHarness } from "./support/subagents-harness.ts";

describe("subagents plugin set", () => {
  it("enables the plugin set and registers its tools and command", () => {
    const harness = createHarness(plugins);

    expect(harness.errors).toEqual([]);
    expect(harness.host.notices).toEqual([]);
    expect([...harness.host.tools.keys()]).toEqual([
      "run_agent",
      "message_agent",
      "stop_agent",
      "agent_status",
      "agent_skills_proposal",
    ]);
    expect([...harness.host.commands.keys()]).toEqual(["agents"]);
  });
});
