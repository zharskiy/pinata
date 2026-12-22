import { describe, expect, it } from "vitest";
import {
  type Check,
  type EvalResult,
  expectPassRate,
  gradeRuns,
  MAJORITY,
  type PassThreshold,
  type Rubric,
  type RunEvent,
  type RunRecord,
} from "../eval-runs/index.ts";

type Outcome = { done: boolean; found: boolean; record: RunRecord };

const events: RunEvent[] = [{ type: "message", role: "assistant", text: "ok" }];

const record = (): RunRecord => ({
  output: "",
  events,
  usage: { inputTokens: 10, outputTokens: 5, toolCalls: 2, costUsd: 0.5 },
  timings: { totalMs: 1_000 },
  errors: [],
});

const found: Check<Outcome> = { name: "found", passes: (outcome) => outcome.found, explain: () => "missed" };

const rubric: Rubric<Outcome> = [{ name: "done", passes: (outcome) => outcome.done }, found];

const outcome = (done: boolean, isFound: boolean): Outcome => ({ done, found: isFound, record: record() });

const graded = (outcomes: Outcome[]): EvalResult<Outcome> =>
  gradeRuns("reviewer/planted", outcomes, rubric, (entry) => entry.record);

describe("gradeRuns", () => {
  it("computes the pass rate and the per-check rates", () => {
    const result = graded([outcome(true, true), outcome(true, false)]);

    expect(result.passRate).toBe(0.5);
    expect(result.checkPassRates).toEqual({ done: 1, found: 0.5 });
  });
});

describe("expectPassRate", () => {
  it("passes a majority and fails an even split", () => {
    const atLeastHalf: PassThreshold = { atLeast: 0.5 };
    const split = graded([outcome(true, true), outcome(true, false)]);

    expect(() => expectPassRate(graded([outcome(true, true)]), MAJORITY)).not.toThrow();
    expect(() => expectPassRate(split, MAJORITY)).toThrow();
    expect(() => expectPassRate(split, atLeastHalf)).not.toThrow();
    expect(() => expectPassRate(split, MAJORITY, "done")).not.toThrow();
  });
});
