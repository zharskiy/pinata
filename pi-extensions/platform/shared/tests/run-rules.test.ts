import { describe, expect, it } from "vitest";
import { runRules } from "../runs/run-layout.ts";

describe("runRules", () => {
  it.each([
    [undefined, { links: [] }],
    [null, { links: [] }],
    [[], { links: [] }],
    ["text", { links: [] }],
    [{}, { links: [] }],
    [{ predecessorId: "p", successorId: "s" }, { links: ["p", "s"] }],
    [{ predecessorId: 7, successorId: null }, { links: [] }],
  ])("reads %j as %j", (manifest, rules) => {
    expect(runRules(manifest)).toEqual(rules);
  });
});
