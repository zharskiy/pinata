import { stripVTControlCharacters } from "node:util";
import { initTheme, type Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { plainPiTheme } from "../../../test/framework/pi/index.ts";
import type { ThemeToken } from "../index.ts";
import { themeLike } from "../ui/theme-bridge.ts";

initTheme("dark", false);

const theme = plainPiTheme;

describe("themeLike colours", () => {
  it("paints every role token with pi's theme colour of the same name", async () => {
    const recording = { fg: (token: string, text: string) => `<${token}>${text}` } as unknown as Theme;
    const like = themeLike(recording);
    const live = themeLike((await themeModule()).theme);
    const tokens = Object.keys({
      accent: true,
      muted: true,
      dim: true,
      success: true,
      warning: true,
      error: true,
      text: true,
      thinkingOff: true,
      thinkingMinimal: true,
      thinkingLow: true,
      thinkingMedium: true,
      thinkingHigh: true,
      thinkingXhigh: true,
      thinkingMax: true,
      customMessageLabel: true,
      customMessageText: true,
      userMessageText: true,
    } satisfies Record<ThemeToken, true>) as ThemeToken[];

    expect(tokens.map((token) => like.fg(token, "x"))).toEqual(tokens.map((token) => `<${token}>x`));
    expect(tokens.map((token) => stripVTControlCharacters(live.fg(token, "x")))).toEqual(
      tokens.map(() => "x"),
    );
  });
});

const themeModule = async () =>
  (await import(
    new URL("modes/interactive/theme/theme.js", import.meta.resolve("@earendil-works/pi-coding-agent")).href
  )) as { theme: Theme };

describe("themeLike text metrics", () => {
  it("measures and truncates with pi-tui", () => {
    const like = themeLike(theme);

    expect(like.width("日本")).toBe(visibleWidth("日本"));
    expect(like.truncate("Map the auth module", 8)).toBe("Map t...");
  });

  it("wraps with pi-tui at word boundaries and keeps at least one column", () => {
    const like = themeLike(theme);
    const painted = "\x1b[31mMap the auth module and its callers\x1b[0m";

    expect(like.wrap(painted, 10)).toEqual(wrapTextWithAnsi(painted, 10));
    expect(like.wrap("ab", 0)).toEqual(wrapTextWithAnsi("ab", 1));
  });
});
