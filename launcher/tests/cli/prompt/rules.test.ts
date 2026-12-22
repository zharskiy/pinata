import { describe, expect, it } from "vitest";
import { numberProblem } from "../../../cli/prompt/rules.ts";

describe("numberProblem", () => {
  const spec = { initial: 8, min: 1, max: 12, tooLow: "low", tooHigh: "high" };

  it("names the first problem of a typed number", () => {
    expect(numberProblem(spec, "")).toBe("Type a number.");

    expect(numberProblem(spec, "-1")).toBe("Type a whole number, like 8.");

    expect(numberProblem(spec, "0")).toBe("low");

    expect(numberProblem(spec, "13")).toBe("high");

    expect(numberProblem(spec, "012")).toBeUndefined();

    expect(numberProblem({ ...spec, tooHigh: undefined }, "13")).toBe("low");
  });
});
