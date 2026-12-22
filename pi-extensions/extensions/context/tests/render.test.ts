import { describe, expect, it } from "vitest";
import type { ThemeLike } from "../../../platform/pi-adapter/index.ts";
import { plainTheme, tokenTaggingTheme } from "../../../test/framework/index.ts";
import { renderSnapshot } from "../ui/render.ts";
import { breakdown, snapshot } from "./support/context-snapshots.ts";

const tokenTheme: ThemeLike = tokenTaggingTheme({ close: () => "" });

const render = (
  patch = {},
  options: Partial<{ width: number; expanded: boolean }> = {},
  theme = plainTheme,
) => renderSnapshot(theme, snapshot(patch), { width: 79, expanded: false, expandKey: "ctrl+o", ...options });

describe("renderSnapshot", () => {
  it("draws the grid beside the header, cache line and legend, then one summary per section and the count line", () => {
    expect(render()).toEqual([
      "» Context usage · 14:32",
      "    ■ ■ ■ ■ ■ ■ ■ ■ ■ ■   Test Model · 61.2k/200k tokens (31%)",
      "    ■ ■ ■ ■ ■ ■ ■ ■ ■ ■   Cache hit: last turn 87% · session 91%",
      "    ■ ■ ■ ■ ■ ■ ■ ■ ■ ■",
      "    ■ · · · · · · · · ·   Estimated usage by category",
      "    · · · · · · · · · ·   ■ System prompt: 4.1k tokens (2.1%)",
      "    · · · · · · · · · ·   ■ System tools: 5.3k tokens (2.6%)",
      "    · · · · · · · · · ·   ■ MCP tools: 1.8k tokens (0.9%)",
      "    · · · · · · · · · ·   ■ Extension tools: 2.6k tokens (1.3%)",
      "    · · · · · · · · · ·   ■ Memory files: 3.2k tokens (1.6%)",
      "    · · ░ ░ ░ ░ ░ ░ ░ ░   ■ Skills: 1.4k tokens (0.7%)",
      "                          ■ Messages: 42.8k tokens (21.4%)",
      "                          · Free space: 122.4k (61.2%)",
      "                          ░ Compaction reserve: 16.4k tokens (8.2%)",
      "",
      "    Memory files · AGENTS.md",
      "    ↳ 2 files · 3.2k tokens",
      "    Skills · /skill:<name>",
      "    ↳ 2 skills · 1.4k tokens",
      "    MCP tools · /mcp",
      "    ↳ 2 tools · 1.8k tokens · 1 loaded on demand",
      "    Extension tools",
      "    ↳ 1 tool · 2.6k tokens",
      "    Messages",
      "    ↳ 38 messages · tool results 31.0k · assistant 7.9k · user 2.1k · thinki...",
      "    ... (14 more items, ctrl+o to expand)",
    ]);
  });

  it("warns on a full window and errors once the context exceeds it", () => {
    const lines = render({ breakdown: breakdown({ total: 210_000 }) }, { width: 300 }, tokenTheme);

    expect(lines.some((line) => line.endsWith("<muted>· <warning>Free space: 0 (0%)"))).toBe(true);
    expect(lines).toContain("    <error>Context exceeds the window by 10.0k tokens · /compact");
  });

  it("keeps every line within the width", () => {
    [1, 5, 12, 39, 60, 79].forEach((width) => {
      render({}, { width }).forEach((line) => {
        expect(plainTheme.width(line)).toBeLessThanOrEqual(width);
      });
    });
  });
});
