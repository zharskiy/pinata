import { describe, expect, it } from "vitest";
import { plainTheme } from "../../../test/framework/index.ts";
import { CHILD_COLUMN, type ThemeLike } from "../../pi-adapter/index.ts";
import { cutStart } from "../../shared/index.ts";
import { countLine, expandHint } from "../key-hints.ts";
import { type MarkedRow, preview, row, type TitleParts, wrapChild } from "../row.ts";

const read = (patch: Partial<TitleParts> = {}): Omit<TitleParts, "mark"> => ({
  verb: "Read",
  target: { text: "src/auth/session.ts", cut: "start" },
  ...patch,
});

const at = (spec: MarkedRow, width: number, theme: ThemeLike = plainTheme) => row(spec)(width - 1, theme);

describe("row", () => {
  it("draws the five read states of S2 at 80 columns", () => {
    const enoent = "ENOENT: no such file or directory, access '/home/dev/proj/src/auth/sesion.ts'";

    expect(
      at(
        {
          mark: "success",
          title: read({ target: { text: "src/auth/session.ts", cut: "start", tail: ":5-14" } }),
          children: ["10 lines"],
        },
        80,
      ),
    ).toEqual(["✓ Read src/auth/session.ts:5-14", "  ↳ 10 lines"]);
    expect(at({ mark: "pending", title: { verb: "Read" } }, 80)).toEqual(["◌ Read"]);
    expect(at({ mark: "pending", title: read() }, 80)).toEqual(["◌ Read src/auth/session.ts"]);
    expect(
      at(
        {
          mark: "error",
          title: read({
            target: { text: "src/auth/sesion.ts", cut: "start" },
            reason: { text: "file not found" },
          }),
        },
        80,
      ),
    ).toEqual(["✗ Read src/auth/sesion.ts · file not found"]);
    expect(
      at(
        {
          mark: "error",
          title: read({ target: { text: "src/auth/sesion.ts", cut: "start" } }),
          children: [wrapChild(enoent, 79, CHILD_COLUMN, plainTheme).join("\n")],
        },
        80,
      ),
    ).toEqual([
      "✗ Read src/auth/sesion.ts",
      "  ↳ ENOENT: no such file or directory, access",
      "    '/home/dev/proj/src/auth/sesion.ts'",
    ]);
  });

  it("nests rows with the glyph at column 4, the text at 6 and the title's next line at 6", () => {
    const agent = (name: string, status: string): MarkedRow => ({
      mark: "pending",
      title: `${name}  Map the auth module · model-a:low\n${status}`,
    });

    expect(
      at(
        {
          mark: "pending",
          title: "3 agents (↓ to manage, ← to list)",
          children: [agent("scout", "Running"), agent("worker", "Queued"), agent("reviewer", "Starting")],
        },
        80,
      ),
    ).toEqual([
      "◌ 3 agents (↓ to manage, ← to list)",
      "  ↳ ◌ scout  Map the auth module · model-a:low",
      "      Running",
      "    ◌ worker  Map the auth module · model-a:low",
      "      Queued",
      "    ◌ reviewer  Map the auth module · model-a:low",
      "      Starting",
    ]);
  });

  it.each(Array.from({ length: 12 }, (_, index) => index + 1))(
    "draws no line wider than %i columns",
    (width) => {
      const long = "word ".repeat(20);
      const lines = row({
        mark: "error",
        title: read({ reason: { text: "file not found" }, duration: "12s" }),
        children: [long, { mark: "pending", title: long, children: [long] }, ""],
        hint: expandHint("ctrl+o"),
        hintCuts: true,
        body: () => [long],
      })(width, plainTheme);

      expect(lines.filter((line) => plainTheme.width(line) > width)).toEqual([]);
    },
  );
});

describe("cutStart", () => {
  it("keeps the end of the text after an ASCII ellipsis, by graphemes", () => {
    expect(cutStart("src/auth/session.ts", 12, plainTheme)).toBe("...ession.ts");
    expect(cutStart("short", 10, plainTheme)).toBe("short");
    expect(cutStart("a/日本語.ts", 8, plainTheme)).toBe("...語.ts");
    expect(cutStart("abcdef", 2, plainTheme)).toBe("..");
  });
});

describe("expandHint", () => {
  it("names the key in pi's in-row form and nothing when the key is unset", () => {
    const hint = expandHint("ctrl+o");

    expect(typeof hint === "function" ? hint(plainTheme) : hint).toBe("(ctrl+o to expand)");
    expect(expandHint("")).toBeUndefined();
  });
});

describe("countLine", () => {
  it("groups the thousands of a long output", () => {
    expect(countLine({ hidden: 12000, end: "more", noun: "line", key: "ctrl+o" }, 79, plainTheme)).toBe(
      "... (12,000 more lines, ctrl+o to expand)",
    );
  });
});

describe("preview", () => {
  it("keeps the head or the tail and counts the hidden lines", () => {
    const lines = ["1", "2", "3", "4", "5"];

    expect(preview(lines, { keep: "head" })).toEqual({ shown: ["1", "2", "3"], hidden: 2 });
    expect(preview(lines, { keep: "tail" })).toEqual({ shown: ["3", "4", "5"], hidden: 2 });
    expect(preview(["1"], { keep: "tail", max: 3 })).toEqual({ shown: ["1"], hidden: 0 });
  });
});
