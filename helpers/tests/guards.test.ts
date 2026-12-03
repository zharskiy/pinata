import { describe, expect, it } from "vitest";
import { isFiniteNumber, isPlainObject, isStringArray } from "../index.ts";

describe("guards", () => {
  it("accepts objects that are neither null nor arrays", () => {
    expect([{}, { a: 1 }, new Date()].every(isPlainObject)).toBe(true);
    expect([null, [], "x", 1, undefined].some(isPlainObject)).toBe(false);
  });

  it("accepts arrays holding only strings", () => {
    expect([[], ["a", "b"]].every(isStringArray)).toBe(true);
    expect([["a", 1], "a", {}].some(isStringArray)).toBe(false);
  });

  it("accepts finite numbers only", () => {
    expect([0, -1.5].every(isFiniteNumber)).toBe(true);
    expect([Number.NaN, Number.POSITIVE_INFINITY, "1"].some(isFiniteNumber)).toBe(false);
  });
});
