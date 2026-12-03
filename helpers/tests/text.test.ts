import { describe, expect, it } from "vitest";
import { splitGraphemes } from "../index.ts";

describe("splitGraphemes", () => {
  it("keeps combined characters and emoji sequences whole", () => {
    expect(splitGraphemes("aé👍🏽")).toEqual(["a", "é", "👍🏽"]);
    expect(splitGraphemes("")).toEqual([]);
  });
});
