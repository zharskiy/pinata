import { describe, expect, it } from "vitest";
import { char, key, plainTheme } from "../../../test/framework/index.ts";
import type { KeyPress, ThemeLike } from "../../pi-adapter/index.ts";
import { type SelectOption, selectForm } from "../select.ts";

const OPTIONS = [
  { value: "a", label: "Alpha", description: "first one" },
  { value: "b", label: "Beta", mark: "✓" },
  { value: "c", label: "Gamma", description: "third one" },
];

const open = ({
  selected,
  options = OPTIONS,
  theme = plainTheme,
}: {
  selected?: number;
  options?: SelectOption<string>[];
  theme?: ThemeLike;
} = {}) => {
  const results: (string | undefined)[] = [];

  const view = selectForm({ title: "Pick", options, selected })({
    theme,
    requestRender: () => {},
    done: (result) => {
      results.push(result);
    },
    createTextInput: () => {
      throw new Error("no text input");
    },
  });

  const press = (...keys: KeyPress[]) => {
    keys.forEach((pressed) => {
      view.handleKey(pressed);
    });
  };

  const pointer = () => view.render(60).find((line) => line.startsWith(" ›"));

  return { view, results, press, pointer };
};

describe("selectForm", () => {
  it("renders the title, the list with descriptions beside the labels from the preselected row and the hints", () => {
    expect(open({ selected: 1 }).view.render(60)).toEqual([
      "─".repeat(60),
      " Pick",
      "",
      "   1. Alpha  first one",
      " › 2. Beta ✓",
      "   3. Gamma  third one",
      "",
      " ↑↓ to select · 1-9 to pick · enter to choose",
      " esc to cancel",
      "─".repeat(60),
    ]);
  });

  it("returns the value picked with Enter after moving", () => {
    const form = open();

    form.press(key("down"), key("down"), key("enter"));

    expect(form.results).toEqual(["c"]);
  });

  it("returns the value of a digit, ignores a digit past the list and returns nothing on Escape", () => {
    const picked = open();
    const cancelled = open({ selected: 2 });

    picked.press(char("7"), char("2"));
    cancelled.press(key("escape"));

    expect(picked.results).toEqual(["b"]);
    expect(cancelled.results).toEqual([undefined]);
  });
});
