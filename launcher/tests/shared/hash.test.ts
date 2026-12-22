import { describe, expect, it } from "vitest";
import { stableHash } from "../../shared/index.ts";

describe("stableHash", () => {
  it("ignores key order and undefined values at every depth", () => {
    expect(stableHash({ b: 1, a: { d: [1, 2], c: undefined } })).toBe(stableHash({ a: { d: [1, 2] }, b: 1 }));
  });
});
