import { describe, expect, it } from "vitest";
import { key, plainTheme } from "../../../test/framework/index.ts";
import { groupedTabBar, tabBar, tabStep } from "../tabs.ts";

const TABS = [
  { label: "One", done: true },
  { label: "Two", done: false },
];

describe("tabStep", () => {
  it("moves forward with Tab and →, back with Shift+Tab and ←, and wraps at both ends", () => {
    expect(tabStep(key("tab"), 0, 3)).toBe(1);
    expect(tabStep(key("right"), 2, 3)).toBe(0);
    expect(tabStep(key("backTab"), 0, 3)).toBe(2);
    expect(tabStep(key("left"), 1, 3)).toBe(0);
  });

  it("leaves other keys to the form", () => {
    expect(tabStep(key("up"), 0, 3)).toBeUndefined();
    expect(tabStep(key("enter"), 0, 3)).toBeUndefined();
  });
});

describe("tabBar", () => {
  it("shows a filled box for done tabs, an empty one otherwise, and the submit tab last", () => {
    expect(tabBar(plainTheme, TABS, 1, false)).toBe("← ■ One  □ Two  ✓ Submit →");
  });
});

const GROUPS = [
  { label: "Leads", tabs: TABS },
  { label: "Chores", tabs: [{ label: "Three", done: false }] },
];

describe("groupedTabBar", () => {
  it("renders one labelled row per group with submit closing the last row", () => {
    expect(groupedTabBar(plainTheme, GROUPS, 0, false, 80)).toEqual([
      "Leads   ■ One  □ Two",
      "Chores  □ Three  ✓ Submit",
    ]);
  });
});
