import { describe, expect, it } from "vitest";
import { plainTheme } from "../../../test/framework/index.ts";
import { prefixed } from "../../shared/index.ts";
import { framed, keyHints } from "../key-hints.ts";

describe("prefixed", () => {
  it("puts the prefix before the first line and indents the wrapped rest under it", () => {
    expect(prefixed(plainTheme, " > ", "one two three four", 12)).toEqual([
      " > one two",
      "   three",
      "   four",
    ]);
  });
});

describe("keyHints", () => {
  it("joins key-to-verb pairs with a dot", () => {
    const pairs = [
      ["enter", "to view"],
      ["x", "to stop"],
    ] as const;

    expect(keyHints(pairs, plainTheme)).toBe("enter to view · x to stop");
  });
});

describe("framed", () => {
  const hints = [
    ["↑↓", "to select"],
    ["enter", "to confirm"],
    ["esc", "to cancel"],
  ] as const;

  it("wraps the hints between rules by default", () => {
    expect(framed(plainTheme, 20, ["body"], hints)).toEqual([
      "─".repeat(20),
      "body",
      "",
      " ↑↓ to select",
      " enter to confirm",
      " esc to cancel",
      "─".repeat(20),
    ]);
  });
});
