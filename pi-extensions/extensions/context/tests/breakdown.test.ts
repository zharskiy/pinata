import { describe, expect, it } from "vitest";
import { plainTheme } from "../../../test/framework/index.ts";
import { apportion } from "../core/breakdown.ts";
import { renderSnapshot } from "../ui/render.ts";
import { breakdown, snapshot } from "./support/context-snapshots.ts";

const render = (patch = {}) =>
  renderSnapshot(plainTheme, snapshot(patch), { width: 120, expanded: false, expandKey: "ctrl+o" });

const legend = (lines: string[]) =>
  lines
    .map((line) => /[■·░] ([^:]+): ([\d.]+k?)/.exec(line.slice(26)))
    .filter((match) => match !== null)
    .map((match) => `${match[1]} ${match[2]}`);

const grid = (lines: string[]) =>
  lines
    .slice(1, 11)
    .map((line) => line.slice(4, 23))
    .join(" ");

describe("usage model", () => {
  it("scales the estimates down to the measured total when they exceed it, leaving no messages row", () => {
    const lines = render({ breakdown: breakdown({ total: 920 }) });
    const rows = legend(lines).filter((row) => !row.startsWith("Free") && !row.startsWith("Compaction"));

    expect(lines[1]).toContain("920/200k tokens (0%)");
    expect(rows).toEqual([
      "System prompt 205",
      "System tools 265",
      "MCP tools 90",
      "Extension tools 130",
      "Memory files 160",
      "Skills 70",
    ]);
    expect(rows.reduce((sum, row) => sum + Number(row.split(" ").at(-1)), 0)).toBe(920);
  });

  it("shows a zero free row once the window is full, with no overflow while it is within the window", () => {
    const full = render({ breakdown: breakdown({ total: 190_000 }) });

    expect(full).toContain("                          · Free space: 0 (0%)");
    expect(full.some((line) => line.includes("exceeds"))).toBe(false);
  });
});

describe("grid", () => {
  it("never lets used cells eat the reserve", () => {
    const cells = grid(render({ breakdown: breakdown({ total: 400_000 }) }));

    expect(cells.match(/░/g)).toHaveLength(8);
    expect(cells).not.toContain("·");
  });

  it("is all free without a known window", () => {
    expect(grid(render({ breakdown: breakdown({ window: 0 }) }))).not.toMatch(/[■░]/);
  });
});

describe("apportion", () => {
  it("splits a total by largest remainder, ties to the earlier weight", () => {
    expect(apportion([1, 1, 1], 10)).toEqual([4, 3, 3]);
    expect(apportion([2.5, 2.5], 3)).toEqual([2, 1]);
    expect(apportion([4_100, 5_300], 0)).toEqual([0, 0]);
    expect(apportion([0, 0], 5)).toEqual([0, 0]);
  });
});
