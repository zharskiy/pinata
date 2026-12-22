import { describe, expect, it } from "vitest";
import { char, key, plainTheme } from "../../../test/framework/index.ts";
import type { KeyPress } from "../../pi-adapter/index.ts";
import { cursorKey, listKey, listLines } from "../list.ts";

const options = [
  { label: "Alpha", description: "first one" },
  { label: "Beta", mark: "✓" },
  { label: "Gamma", description: "third one" },
];

const rows = (selected: number) => listLines(plainTheme, options, selected, 40, { layout: "beside" });

const moved = (keyPress: KeyPress, from: number) => {
  const step = listKey(keyPress, from, options.length);

  return step ? rows(step.index) : undefined;
};

describe("listLines", () => {
  it("draws the numbered options with the pointer, marks and descriptions below the label", () => {
    expect(listLines(plainTheme, options, 0, 40)).toEqual([
      " › 1. Alpha",
      "      first one",
      "   2. Beta ✓",
      "   3. Gamma",
      "      third one",
    ]);
  });
});

describe("cursorKey", () => {
  it("moves by a page with Page Up and Page Down only when a page is given, and stops at both ends", () => {
    expect(cursorKey(key("pageDown"), 1, 10, 4)).toBe(5);
    expect(cursorKey(key("pageUp"), 1, 10, 4)).toBe(0);
    expect(cursorKey(key("pageDown"), 8, 10, 4)).toBe(9);
    expect(cursorKey(key("pageDown"), 1, 10)).toBeUndefined();
    expect(cursorKey(key("down"), 1, 10)).toBe(2);
  });
});

describe("listKey", () => {
  it("moves the pointer with the arrows, Home and End, and stops at both ends", () => {
    expect(moved(key("down"), 0)?.[1]).toBe(" › 2. Beta ✓");
    expect(moved(key("up"), 0)?.[0]).toBe(" › 1. Alpha  first one");
    expect(moved(key("down"), 2)?.[2]).toBe(" › 3. Gamma  third one");
    expect(moved(key("end"), 0)?.[2]).toBe(" › 3. Gamma  third one");
    expect(moved(key("home"), 2)?.[0]).toBe(" › 1. Alpha  first one");
  });

  it("picks the current row with Enter and a row by its digit, and ignores other keys", () => {
    expect(listKey(key("enter"), 1, 3)).toMatchObject({ index: 1, pick: true });
    expect(listKey(char("3"), 0, 3)).toMatchObject({ index: 2, pick: true });
    expect(listKey(char("4"), 0, 3)).toBeUndefined();
    expect(listKey(char("0"), 0, 3)).toBeUndefined();
    expect(listKey(key("tab"), 0, 3)).toBeUndefined();
  });
});
