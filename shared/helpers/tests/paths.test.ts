import { describe, expect, it } from "vitest";
import { isWithin, pathsOverlap } from "../index.ts";

describe("isWithin", () => {
  it("holds for the folder itself and anything below it, not for a sibling with the same prefix", () => {
    expect(isWithin("/work", "/work")).toBe(true);
    expect(isWithin("/work/repo", "/work")).toBe(true);
    expect(isWithin("/work/..repo", "/work")).toBe(true);
    expect(isWithin("/workshop", "/work")).toBe(false);
    expect(isWithin("/", "/work")).toBe(false);
  });
});

describe("pathsOverlap", () => {
  it("holds when either path is within the other", () => {
    expect(pathsOverlap("/work", "/work/repo")).toBe(true);
    expect(pathsOverlap("/work/repo", "/work")).toBe(true);
    expect(pathsOverlap("/work/a", "/work/b")).toBe(false);
  });
});
