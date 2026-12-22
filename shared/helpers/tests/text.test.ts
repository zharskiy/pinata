import { describe, expect, it } from "vitest";
import { replaceLiteral } from "../index.ts";

describe("replaceLiteral", () => {
  it("puts the replacement at every match as written, with no $ patterns", () => {
    expect(replaceLiteral("a-b-a", "a", "$&$$$`$'$1")).toBe("$&$$$`$'$1-b-$&$$$`$'$1");
  });
});
