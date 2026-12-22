import { describe, expect, it } from "vitest";
import { plainTheme } from "../../../../test/framework/index.ts";
import { displayWord } from "../../core/components/receipt.ts";
import type { AgentState } from "../../core/model/agent-record.ts";
import { scrollGlyph, stateGlyph, stopWords } from "../../ui/components/state-text.ts";
import { agentRecord } from "../support/agent-records.ts";

const STATES: AgentState[] = ["queued", "running", "grace", "done", "failed", "stopped", "handoff"];

describe("agent state text", () => {
  it("draws the shared marks, with pi's spinner only for a running agent on a live surface", () => {
    expect(STATES.map((state) => stateGlyph(state, 0))).toEqual(["◌", "⠋", "◌", "✓", "✗", "⊘", "⊘"]);
    expect(stateGlyph("running", 250)).toBe("⠹");
    expect(STATES.map((state) => scrollGlyph(state, plainTheme))).toEqual([
      "◌",
      "◌",
      "◌",
      "✓",
      "✗",
      "⊘",
      "⊘",
    ]);
  });

  it("does not call a running agent Starting once it reports an activity", () => {
    expect(displayWord(agentRecord({ id: "a", state: "running", activity: "read" }))).toBeUndefined();
  });

  it("names what x does for the state", () => {
    const states: AgentState[] = ["running", "grace", "done"];

    expect(states.map(stopWords)).toEqual(["to stop", "to close now", "to clear"]);
  });
});
