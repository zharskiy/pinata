import { describe, expect, it } from "vitest";
import { plainTheme, visibleWidth } from "../../../test/framework/index.ts";
import { createFrame } from "../ui/frame.ts";

const plain = (text: string) => text;
const layout = { bottom: 2, scrolled: false };

describe("createFrame", () => {
  it("draws two full-width rules and puts the chevron only on the first content line", () => {
    const lines = createFrame().decorate(
      ["──────", "abcdef", "ghijkl", "──────"],
      { bottom: 3, scrolled: false },
      plain,
      plainTheme,
    );

    expect(lines).toEqual(["─────────", " › abcdef", "   ghijkl", "─────────"]);
  });

  it("keeps every line as wide as the given width", () => {
    const frame = createFrame();
    const width = 12;
    const lines = frame.decorate(
      [
        "─".repeat(width - frame.chrome),
        "abcd".padEnd(width - frame.chrome),
        "─".repeat(width - frame.chrome),
      ],
      layout,
      plain,
      plainTheme,
    );

    expect(lines.map(visibleWidth)).toEqual([width, width, width]);
  });
});
