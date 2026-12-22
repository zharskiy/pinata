import { describe, expect, it } from "vitest";
import { plainTheme } from "../../../../test/framework/index.ts";
import type { AgentState } from "../../core/model/agent-record.ts";
import { scrollGlyph, stateGlyph } from "../../ui/components/state-text.ts";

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
});
