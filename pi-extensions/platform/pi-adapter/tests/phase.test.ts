import { describe, expect, it } from "vitest";
import { deltaEvent, initialPhase, type PhaseEvent, type PhaseState, reducePhase } from "../runtime/phase.ts";

const run = (events: PhaseEvent[], from: PhaseState = initialPhase()) => events.reduce(reducePhase, from);

const delta = (type: string) => deltaEvent(type) as PhaseEvent;

const toolStart = (id: string): PhaseEvent => ({ type: "tool_start", id });

const toolEnd = (id: string): PhaseEvent => ({ type: "tool_end", id });

const view = (state: PhaseState) => ({ phase: state.phase, running: [...state.running] });

describe("reducePhase", () => {
  it("maps assistant deltas to writing, thinking and toolArgs and *_end back to waiting", () => {
    const phaseAfter = (type: string) => run([{ type: "agent_start" }, delta(type)]).phase;

    expect(phaseAfter("text_start")).toBe("writing");
    expect(phaseAfter("text_delta")).toBe("writing");
    expect(phaseAfter("thinking_start")).toBe("thinking");
    expect(phaseAfter("thinking_delta")).toBe("thinking");
    expect(phaseAfter("toolcall_start")).toBe("toolArgs");
    expect(phaseAfter("toolcall_delta")).toBe("toolArgs");
    expect(run([{ type: "agent_start" }, delta("text_delta"), delta("text_end")]).phase).toBe("waiting");
    expect(run([{ type: "agent_start" }, delta("thinking_delta"), delta("thinking_end")]).phase).toBe(
      "waiting",
    );
    expect(run([{ type: "agent_start" }, delta("toolcall_delta"), delta("toolcall_end")]).phase).toBe(
      "waiting",
    );
  });

  it("returns to idle once the run settles, even with a tool still running", () => {
    expect(view(run([{ type: "agent_start" }, toolStart("a"), { type: "agent_settled" }]))).toEqual({
      phase: "idle",
      running: [],
    });
  });

  it("stays in tool while parallel calls drain", () => {
    const both = run([{ type: "agent_start" }, toolStart("a"), toolStart("b")]);

    expect(view(both)).toEqual({ phase: "tool", running: ["a", "b"] });
    expect(view(reducePhase(both, toolEnd("b")))).toEqual({ phase: "tool", running: ["a"] });
    expect(view(reducePhase(both, toolEnd("a")))).toEqual({ phase: "tool", running: ["b"] });
    expect(run([toolEnd("a"), toolEnd("b")], both).phase).toBe("waiting");
  });
});
