import { stripVTControlCharacters } from "node:util";
import { createCodemodeExtension } from "@earendil-works/pi-coding-agent";
import { describe, expect, it } from "vitest";
import { plainLines, plainText, plainTheme } from "../../../test/framework/index.ts";
import { initPiRenderTheme, renderPaneToolRows } from "../../../test/framework/pi/index.ts";
import type { AnyToolSpec, ToolCallView, TranscriptItem } from "../index.ts";
import { entryHost } from "../tools/entry-renderers.ts";
import { toolRowsHost } from "../tools/tool-rows.ts";
import { capturePiRenderers, createTranscriptPane } from "../tools/transcript.ts";
import { releaseLabel, storeLabel } from "../ui/thinking-label.ts";

initPiRenderTheme();

const visibleText = (lines: string[]) => plainText(lines.join("\n"));

const tui = { requestRender: () => {} } as never;

const assistantCall = (name: string, args: unknown, id = "call-1"): TranscriptItem => ({
  kind: "assistant",
  raw: {
    role: "assistant",
    content: [{ type: "toolCall", id, name, arguments: args }],
    stopReason: "toolUse",
    timestamp: 0,
  },
});

const toolResult = (name: string, text: string, details?: unknown, id = "call-1"): TranscriptItem => ({
  kind: "tool",
  toolCallId: id,
  raw: {
    role: "toolResult",
    toolCallId: id,
    toolName: name,
    content: [{ type: "text", text }],
    details,
    isError: false,
  },
});

describe("transcript pane spacing", () => {
  it("redraws the pane within the width when its content or width changes", () => {
    const pane = createTranscriptPane(tui, "/repo");

    pane.sync([{ kind: "user", text: "find the files" }]);
    pane.render(60);

    const narrow = pane.render(40);

    expect(visibleText(narrow)).toContain("find the files");
    expect(narrow.every((line) => plainText(line).length <= 40)).toBe(true);

    pane.sync([
      { kind: "user", text: "find the files" },
      { kind: "user", text: "and the tests" },
    ]);

    expect(visibleText(pane.render(40))).toContain("and the tests");
  });
});

describe("transcript pane rules", () => {
  const theme = () => plainTheme;

  it("draws a labelled rule at the pane width after other items", () => {
    const pane = createTranscriptPane(tui, "/repo", { theme });

    pane.sync([
      {
        kind: "assistant",
        raw: { role: "assistant", content: [{ type: "text", text: "found the files" }], stopReason: "stop" },
      },
      { kind: "rule", label: "handed off · context limit" },
    ]);

    const lines = pane.render(60).map((line) => stripVTControlCharacters(line));
    const rule = lines.at(-1) ?? "";

    expect(rule.trim().startsWith("── handed off · context limit ─")).toBe(true);
    expect(rule).toHaveLength(60);
    expect(lines.some((line) => line.includes("found the files"))).toBe(true);
  });
});

describe("pi renderers in the transcript pane", () => {
  it("leaves out a factory that throws or registers no renderer", () => {
    const captured = capturePiRenderers({
      codemode: createCodemodeExtension,
      broken: () => {
        throw new Error("boom");
      },
      silent: () => () => {},
    });

    expect(Object.keys(captured)).toEqual(["codemode"]);
  });

  it("renders a codemode call with pi's renderer in the transcript pane", () => {
    const pane = createTranscriptPane(tui, "/repo");
    const code = 'const hits = await tools.grep({ pattern: "login" });\nreturn hits;';

    pane.sync([
      assistantCall("codemode", { code }),
      toolResult("codemode", "src/auth/login.ts", {
        calls: [{ id: "n1", name: "grep", args: "{}", status: "ok", durationMs: 12 }],
      }),
    ]);

    const text = visibleText(pane.render(80));

    expect(text).toContain("codemode");
    expect(text).toContain("tools.grep");
    expect(text).toContain("✓ grep {} 12ms");
    expect(text).toContain("src/auth/login.ts");
    expect(text).not.toContain('"code"');
  });

  it("renders custom specs passed to createTranscript with their own renderers", () => {
    const spec = {
      name: "run_agent",
      label: "Run agent",
      description: "run",
      parameters: {},
      execute: async () => ({ text: "" }),
      renderCall: () => "RUN-AGENT-ROW",
      renderResult: (result: { text: string }) => `RESULT ${result.text}`,
    } as unknown as AnyToolSpec;
    const pane = createTranscriptPane(tui, "/repo", { tools: [spec] });

    pane.sync([assistantCall("run_agent", { agents: [] }), toolResult("run_agent", "ids")]);

    const text = visibleText(pane.render(80));

    expect(text).toContain("RUN-AGENT-ROW");
    expect(text).toContain("RESULT ids");
    expect(text).not.toContain('"agents"');
  });
});

const grepOutput = Array.from({ length: 40 }, (_, index) => `src/file.ts:${index}: line ${index}`).join("\n");

const grepPane = () => {
  const pane = createTranscriptPane(tui, "/repo");

  pane.sync([
    { kind: "user", text: "find the lines" },
    assistantCall("grep", { pattern: "line", path: "src" }, "g1"),
    toolResult("grep", grepOutput, {}, "g1"),
    assistantCall("grep", { pattern: "other", path: "src" }, "g2"),
  ]);

  return pane;
};

describe("transcript pane clicks", () => {
  it("expands one tool result on a click and collapses it on a second click", () => {
    const pane = grepPane();
    const collapsed = plainLines(pane.render(80));
    const row = collapsed.findIndex((line) => line.includes("line 3"));

    expect(collapsed.join("\n")).toContain("25 more lines");
    expect(pane.click(row, 4, 80)).toBe(true);

    const expanded = plainLines(pane.render(80));

    expect(expanded.length).toBeGreaterThan(collapsed.length);
    expect(expanded.join("\n")).toContain("line 39");
    expect(expanded.join("\n")).not.toContain("25 more lines");
    expect(pane.click(row, 4, 80)).toBe(true);
    expect(plainLines(pane.render(80))).toEqual(collapsed);
  });
});

describe("transcript pane tool rows", () => {
  const readRow = () => {
    const pane = createTranscriptPane(tui, "/repo");

    pane.sync([assistantCall("read", { path: "src/a.ts" }), toolResult("read", "one\ntwo")]);

    return visibleText(pane.render(60));
  };

  it("draws built-in tools with the registered rows, and with pi's renderers without them", () => {
    const host = toolRowsHost({ registerToolRenderer: () => {} } as never);

    expect(readRow()).toContain("read src/a.ts");

    host.registerToolRows((view) => ({
      call: () => [`✓ Read ${(view.args as { path: string }).path}`],
      result: () => [`  ↳ Read ${view.result?.text.split("\n").length} lines`],
    }));

    const rows = readRow();

    host.release();

    expect(rows).toContain(" ✓ Read src/a.ts\n   ↳ Read 2 lines");
    expect(readRow()).not.toContain("✓ Read");
  });
});

const glyph = (view: ToolCallView) => {
  if (view.aborted) {
    return "⊘";
  }

  return view.isError ? "✗" : "✓";
};

describe("transcript pane tool views", () => {
  const rows = (view: ToolCallView) => ({ call: () => [`${glyph(view)} ${view.name}`], result: () => [] });

  it("draws the open calls of an aborted turn stopped and of a failed turn failed", () => {
    const drawn = (stopReason: "aborted" | "error") =>
      renderPaneToolRows(rows, { name: "bash", args: { command: "ls" }, stopReason, width: 60 })[0];

    expect(drawn("aborted")).toBe(" ⊘ bash");
    expect(drawn("error")).toBe(" ✗ bash");
  });
});

describe("transcript pane messages", () => {
  it("draws user and assistant messages in pi's default look with the stored thinking label", () => {
    const owner = {};

    storeLabel("Thinking", owner);

    const pane = createTranscriptPane(tui, "/repo");

    pane.sync([
      { kind: "user", text: "find the files" },
      {
        kind: "assistant",
        raw: {
          role: "assistant",
          content: [
            { type: "thinking", thinking: "Looking around." },
            { type: "text", text: "Found them." },
          ],
          stopReason: "stop",
          timestamp: 0,
        },
      },
    ]);

    const text = visibleText(pane.render(60));

    releaseLabel(owner);

    expect(text).toContain(" find the files");
    expect(text).toContain(" Thinking");
    expect(text).toContain(" Found them.");
    expect(text).not.toContain("Looking around.");
    expect(text).not.toMatch(/[❯●∴]/);
  });
});

describe("transcript pane custom messages", () => {
  it("draws a custom message with a renderer another adapter copy registered", () => {
    const other = entryHost({ registerEntryRenderer: () => {}, registerMessageRenderer: () => {} } as never);
    const pane = createTranscriptPane(tui, "/repo");

    other.registerMessageRenderer("pi-handoff-request", (message) => [`REQUEST ${message.text}`]);
    pane.sync([
      {
        kind: "custom",
        raw: {
          role: "custom",
          customType: "pi-handoff-request",
          content: "the request",
          display: true,
          timestamp: 0,
        },
      },
    ]);

    expect(visibleText(pane.render(60))).toContain("REQUEST the request");

    other.release();
  });
});
