import { describe, expect, it } from "vitest";
import { runLinks } from "../runs/run-layout.ts";

describe("runLinks", () => {
  it.each([
    [undefined, []],
    [null, []],
    [[], []],
    ["text", []],
    [{}, []],
    [{ predecessorId: "p", successorId: "s" }, ["p", "s"]],
    [{ predecessorId: 7, successorId: null }, []],
  ])("reads %j as %j", (manifest, links) => {
    expect(runLinks(manifest)).toEqual(links);
  });
});
