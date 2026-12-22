import { describe, expect, it } from "vitest";
import { plainTheme } from "../../../test/framework/index.ts";
import {
  initPiRenderTheme,
  piEditDiff,
  renderPaneEditDiff,
  renderPaneToolRows,
  renderToolRows,
} from "../../../test/framework/pi/index.ts";
import { parseDiff } from "../ui/diff.ts";
import { numbered, rows } from "./support/transcript-rows.ts";

const diff = "  1 keep\n- 2 let total = 1;\n+ 2 let total = 2;\n+ 3 log(total);\n    ...\n 30 tail";

describe("diff rows through pi", () => {
  it("parses the diff pi's edit tool returns", async () => {
    const lines = Array.from({ length: 20 }, (_value, index) => `line ${index + 1}`);
    const edited = await piEditDiff(`${lines.join("\n")}\n`, [
      { oldText: "line 2\n", newText: "line 2 changed\n" },
      { oldText: "line 18\n", newText: "line 18 changed\n" },
    ]);

    expect(parseDiff(edited)?.map((line) => line.kind)).toContain("gap");
  });

  it("draws an expanded edit in the agent view's transcript", () => {
    initPiRenderTheme();

    const text = renderPaneEditDiff(rows, "-1 old line\n+1 new line", 60).join("\n");

    expect(text).toContain(" ✓ edit a.ts\n   ↳ Added 1 line, removed 1 line\n     -1 old line");
    expect(text).toContain("     +1 new line");
  });
});

describe("skill reads through pi", () => {
  const skillRead = {
    name: "read",
    args: { path: "/repo/skills/tdd/SKILL.md" },
    result: numbered(10),
    width: 80,
  };

  it("draws the collapsed read as the skill line", () => {
    const { lines } = renderToolRows(rows, skillRead);

    expect(lines[0]?.trim()).toBe("[skill] tdd (ctrl+o to expand)");
  });

  it("draws the expanded read as the read row with pi's body", () => {
    const { lines } = renderToolRows(rows, { ...skillRead, expanded: true });

    expect(lines[0]?.trim()).toBe("✓ read skills/tdd/SKILL.md");
    expect(lines[1]?.trim()).toBe("↳ 10 lines");
    expect(lines[2]?.trim()).toBe("out 1");
  });
});

describe("pi's bodies under the rows", () => {
  it("hangs pi's read body at column 4 under the line count", () => {
    const { lines } = renderToolRows(rows, {
      name: "read",
      args: { path: "/repo/a.ts" },
      result: numbered(10),
      expanded: true,
      width: 80,
    });

    expect(lines.slice(0, 4).map((line) => line.trimEnd())).toEqual([
      " ✓ read a.ts",
      "   ↳ 10 lines",
      "     out 1",
      "     out 2",
    ]);
  });

  it("hangs pi's bash body at column 4 without its timing line, the duration on the title", () => {
    const { lines } = renderToolRows(rows, {
      name: "bash",
      args: { command: "ls" },
      result: numbered(5),
      expanded: true,
      durationMs: 6000,
      width: 80,
    });

    expect(lines.map((line) => line.trimEnd()).filter((line) => line !== "")).toEqual([
      " ✓ bash ls · 6s",
      "   ↳ out 1",
      "     out 2",
      "     out 3",
      "     out 4",
      "     out 5",
    ]);
  });

  it("keeps every rendered line within the width at 40 and 12 columns", () => {
    const inputs = [
      { name: "read", args: { path: "/repo/src/auth/middleware/session.ts" }, result: numbered(10) },
      {
        name: "bash",
        args: { command: "npm test -- --run" },
        result: `${numbered(9)}\n\nCommand exited with code 1`,
        isError: true,
      },
      { name: "edit", args: { path: "/repo/a.ts" }, result: "ok", details: { diff }, expanded: true },
      { name: "grep", args: { pattern: "TODO", path: "/repo/src" }, result: numbered(4), expanded: true },
    ];

    [40, 12].forEach((width) => {
      inputs.forEach((input) => {
        renderToolRows(rows, { ...input, width }).painted.forEach((line) => {
          expect(plainTheme.width(line)).toBeLessThanOrEqual(width);
        });
      });
    });
  });
});

describe("finished rows pi replays without a start", () => {
  const trimmed = (lines: string[]) => lines.map((line) => line.trimEnd());

  it("marks a resumed read and bash done", () => {
    expect(
      trimmed(
        renderToolRows(rows, {
          name: "read",
          args: { path: "/repo/a.ts" },
          result: "one\ntwo",
          durationMs: 7_000,
          started: false,
          width: 60,
        }).lines,
      ),
    ).toEqual([" ✓ read a.ts · 7s", "   ↳ 2 lines"]);
    expect(
      trimmed(
        renderToolRows(rows, {
          name: "bash",
          args: { command: "ls" },
          result: "a.ts",
          durationMs: 7_000,
          started: false,
          width: 60,
        }).lines,
      ),
    ).toEqual([" ✓ bash ls · 7s", "   ↳ a.ts"]);
  });

  it("marks a call of an aborted turn stopped, without pi's abort text as output", () => {
    expect(
      trimmed(
        renderToolRows(rows, {
          name: "bash",
          args: { command: "npm run dev" },
          result: "Operation aborted",
          isError: true,
          started: false,
          width: 60,
        }).lines,
      ),
    ).toEqual([" ⊘ bash npm run dev · stopped"]);
  });

  it("marks a call of a failed turn failed", () => {
    expect(
      renderToolRows(rows, {
        name: "read",
        args: { path: "/repo/a.ts" },
        result: "Error",
        isError: true,
        started: false,
        width: 60,
      }).lines[0]?.trimEnd(),
    ).toBe(" ✗ read a.ts · Error");
  });

  it("marks the open calls of an aborted or failed agent turn stopped or failed in the pane", () => {
    expect(
      trimmed(
        renderPaneToolRows(rows, {
          name: "bash",
          args: { command: "npm run dev" },
          stopReason: "aborted",
          width: 60,
        }),
      ),
    ).toEqual([" ⊘ bash npm run dev · stopped"]);
    expect(
      renderPaneToolRows(rows, {
        name: "read",
        args: { path: "/repo/a.ts" },
        stopReason: "error",
        width: 60,
      })[0]?.trimEnd(),
    ).toBe(" ✗ read a.ts · Error");
  });
});
