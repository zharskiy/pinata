import { describe, expect, it } from "vitest";
import { homeRelative, isWithin, pathsOverlap } from "../index.ts";

describe("isWithin", () => {
  it("holds for the folder itself and anything below it, not for a sibling with the same prefix", () => {
    expect(isWithin("/work", "/work")).toBe(true);
    expect(isWithin("/work/repo", "/work")).toBe(true);
    expect(isWithin("/work/..repo", "/work")).toBe(true);
    expect(isWithin("/workshop", "/work")).toBe(false);
    expect(isWithin("/", "/work")).toBe(false);
  });
});

describe("homeRelative", () => {
  it("shortens paths under the home directory to ~ and leaves others alone", () => {
    expect(homeRelative("/home/me/.pi/agent/mcp.json", "/home/me")).toBe("~/.pi/agent/mcp.json");
    expect(homeRelative("/home/me", "/home/me")).toBe("~");
    expect(homeRelative("/home/meow/x", "/home/me")).toBe("/home/meow/x");
    expect(homeRelative("/home/me/x", "")).toBe("/home/me/x");
  });
});

describe("pathsOverlap", () => {
  it("holds when either path is within the other", () => {
    expect(pathsOverlap("/work", "/work/repo")).toBe(true);
    expect(pathsOverlap("/work/repo", "/work")).toBe(true);
    expect(pathsOverlap("/work/a", "/work/b")).toBe(false);
  });
});
