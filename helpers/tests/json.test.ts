import { describe, expect, it } from "vitest";
import { parseJsonOrUndefined } from "../index.ts";

describe("parseJsonOrUndefined", () => {
  it("parses JSON and gives undefined for anything else", () => {
    expect(parseJsonOrUndefined('{"a":[1]}')).toEqual({ a: [1] });
    expect(parseJsonOrUndefined("null")).toBeNull();
    expect(parseJsonOrUndefined("")).toBeUndefined();
    expect(parseJsonOrUndefined("{")).toBeUndefined();
  });
});
