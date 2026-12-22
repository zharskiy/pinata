import { describe, expect, it } from "vitest";
import { char, key, plainTheme } from "../../../test/framework/index.ts";
import { typed } from "../../../test/framework/pi/index.ts";
import { type MultiState, multiKey, multiLines, scrolledLines } from "../multi-select.ts";

const initial = (count: number, checked: readonly boolean[] = []): MultiState => ({
  cursor: 0,
  checked: Array.from({ length: count }, (_, index) => checked[index] === true),
});

const ticked = (state: MultiState) => state.checked.flatMap((value, index) => (value ? [index] : []));

describe("multiKey", () => {
  it("keeps the pointer inside the list and leaves Enter, Escape and other keys to the caller", () => {
    const state = initial(3);

    expect(multiKey(key("up"), state)?.cursor).toBe(0);
    expect(multiKey(key("end"), state)?.cursor).toBe(2);
    expect(multiKey(key("down"), { ...state, cursor: 2 })?.cursor).toBe(2);
    expect(multiKey(key("enter"), state)).toBeUndefined();
    expect(multiKey(key("escape"), state)).toBeUndefined();
    expect(multiKey(char("x"), state)).toBeUndefined();
  });

  it("toggles the row under the pointer with Space and checks every row with a and none with n", () => {
    const state = initial(3, [false, true]);
    const toggled = multiKey(key("space"), { ...state, cursor: 2 }) ?? state;

    expect(ticked(toggled)).toEqual([1, 2]);
    expect(ticked(multiKey(char("a"), state) ?? state)).toEqual([0, 1, 2]);
    expect(ticked(multiKey(char("n"), toggled) ?? toggled)).toEqual([]);
  });

  it("checks every row with the a key and none with the n key in a Cyrillic layout", () => {
    const state = initial(3, [false, true]);

    expect(ticked(multiKey(typed("ф"), state) ?? state)).toEqual([0, 1, 2]);
    expect(ticked(multiKey(typed("т"), state) ?? state)).toEqual([]);
  });
});

describe("multiLines", () => {
  it("marks checked rows and shows descriptions beside the label", () => {
    const options = [{ label: "alpha", description: "first" }, { label: "beta" }];

    expect(multiLines(plainTheme, options, initial(2, [false, true]), 40, 2)).toEqual([
      "",
      " › [ ] alpha  first",
      "   [x] beta",
      "",
    ]);
  });
});

describe("scroll window", () => {
  const rows = (cursor: number, count = 12) =>
    scrolledLines(plainTheme, count, cursor, 4, 40, (index) => [`row ${index}`]);

  it("starts at the top, centres the pointer in the middle, stops at the bottom and counts the hidden rows", () => {
    expect(rows(0)).toEqual(["", "row 0", "row 1", "row 2", "row 3", " ↓ 8 more"]);
    expect(rows(6)).toEqual([" ↑ 4 more", "row 4", "row 5", "row 6", "row 7", " ↓ 4 more"]);
    expect(rows(11)).toEqual([" ↑ 8 more", "row 8", "row 9", "row 10", "row 11", ""]);
  });
});
