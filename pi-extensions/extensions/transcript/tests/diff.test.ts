import { describe, expect, it } from "vitest";
import type { ThemeLike } from "../../../platform/pi-adapter/index.ts";
import { plainTheme, tokenTaggingTheme } from "../../../test/framework/index.ts";
import { diffRows, parseDiff } from "../ui/diff.ts";

const tagged: ThemeLike = {
  ...tokenTaggingTheme(),
  bg: (token, text) => `<bg:${token}>${text}</bg>`,
  inverse: (text) => `<inv>${text}</inv>`,
};

const rows = (diff: string, width = 30, theme = tagged) => diffRows(parseDiff(diff) ?? [], width, theme);

const pad = (count: number) => " ".repeat(count);

const lead = (kind: "added" | "removed", gutter: string) =>
  `<bg:${kind}><${kind === "added" ? "success" : "error"}>${gutter[0]}</></bg><bg:${kind}><muted>${gutter.slice(1)}</></bg>`;

describe("diff rows on a theme with panels", () => {
  it("highlights the changed words of a changed line pair", () => {
    expect(rows("-3 let total = 1;\n+3 let total = 2;", 20)).toEqual([
      `${lead("removed", "-3 ")}<bg:removed>let total = </bg><bg:removedWord>1</bg><bg:removed>;${pad(3)}</bg>`,
      `${lead("added", "+3 ")}<bg:added>let total = </bg><bg:addedWord>2</bg><bg:added>;${pad(3)}</bg>`,
    ]);
  });

  it("expands tabs to three spaces and drops control characters", () => {
    expect(rows("+1 \tx", 12, plainTheme)).toEqual(["+1    x     "]);
    expect(rows(`+1 a${String.fromCharCode(7)}b\r`, 8, plainTheme)).toEqual(["+1 ab   "]);
  });

  it("keeps every row within the width, wide characters included", () => {
    [8, 12, 20].forEach((width) => {
      rows("-1 hello world 😀 日本語テキスト\n+1 hello world 😃 日本語テキスト", width, plainTheme).forEach(
        (row) => {
          expect(plainTheme.width(row)).toBeLessThanOrEqual(width);
        },
      );
    });
  });
});
