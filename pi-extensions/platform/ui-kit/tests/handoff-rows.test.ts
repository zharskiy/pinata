import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { plainTheme } from "../../../test/framework/index.ts";
import type { ToolRender, ToolRenderState } from "../../pi-adapter/index.ts";
import { handoffRequestMessage, handoffSeedMessage, handoffToolRows } from "../handoff-rows.ts";

const seed = [
  "This session continues the previous session /s/main.jsonl, which reached its context limit. Its handoff follows.",
  "",
  "## Status",
  "partial",
  "",
  "## Outcome",
  "The parser is fixed.",
].join("\n");

const padded = (lines: string[]) => lines.map((line) => (line === "" ? "" : ` ${line}`));

const seedMessage = (details: unknown = { from: "session" }) => ({ text: seed, details });

const draw = (expanded: boolean, width: number, details: unknown = { from: "session" }, key = "ctrl+o") =>
  handoffSeedMessage(() => key)(seedMessage(details), width, expanded, plainTheme);

describe("handoff seed message", () => {
  it("shows the info marker, the title and the first sentence cut so the hint keeps its place", () => {
    expect(padded(draw(false, 79))).toEqual([
      " » handoff from the previous session",
      "   ↳ This session continues the previous session /s/main.j... (ctrl+o to expand)",
    ]);
  });

  it("shows the whole seed wrapped at column 4 without a hint when expanded", () => {
    const lines = draw(true, 40);

    expect(lines[0]).toBe("» handoff from the previous session");
    expect(lines[1]?.startsWith("  ↳ This session continues")).toBe(true);
    expect(lines).toContain("    ## Outcome");
    expect(lines.at(-1)).toBe("    The parser is fixed.");
    expect(lines.some((line) => line.includes("expand)"))).toBe(false);
  });
});

const state = (patch: Partial<ToolRenderState> = {}): ToolRenderState => ({
  aborted: false,
  expanded: false,
  isPartial: false,
  isError: false,
  args: {},
  invalidate: () => {},
  ...patch,
});

const drawn = (render: ToolRender | undefined) => (typeof render === "function" ? render(80) : render);

describe("handoff tool rows", () => {
  const rows = handoffToolRows(() => join(homedir(), "work", "handoff.md"));

  it("names the saved file under the home directory", () => {
    expect(drawn(rows.renderResult?.({ text: "Handoff saved" }, state(), plainTheme))).toBe(
      "  ↳ Saved ~/work/handoff.md",
    );
  });
});

describe("handoff request message", () => {
  const draw = (details: unknown) =>
    handoffRequestMessage(() => "ctrl+o")(
      { text: "Save the handoff now.\nThen stop.", details },
      200,
      false,
      plainTheme,
    );

  it("names the figures of a limit request and the command of a manual one", () => {
    expect(draw({ reason: "limit", tokens: 176_000, request: 175_000 })).toEqual([
      "» handoff requested · 176k of 175k tokens (ctrl+o to expand)",
    ]);
    expect(draw({ reason: "manual", command: "/hand-over" })[0]).toBe(
      "» handoff requested · /hand-over (ctrl+o to expand)",
    );
  });
});
