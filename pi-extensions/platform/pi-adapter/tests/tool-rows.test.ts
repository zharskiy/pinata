import {
  createBashToolDefinition,
  createEditToolDefinition,
  createReadToolDefinition,
  type ExtensionAPI,
  ToolExecutionComponent,
  type ToolRendererResolver,
  type ToolRenderers,
} from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { plainLines } from "../../../test/framework/index.ts";
import {
  initPiRenderTheme,
  piRenderContext,
  plainPiTheme,
  renderToolRows,
} from "../../../test/framework/pi/index.ts";
import type { ToolCallView, ToolRows } from "../index.ts";
import { abortedText, type RowParts, rowComponent } from "../tools/row-component.ts";
import type { PiToolRenderContext } from "../tools/tool-bridge.ts";
import { applyToolRows, rowRenderers, toolLabel, toolRowsHost } from "../tools/tool-rows.ts";

beforeAll(() => {
  initPiRenderTheme();
});

const context = (patch: Partial<PiToolRenderContext> = {}) =>
  piRenderContext({ args: { path: "a.ts" }, ...patch });

const views: ToolCallView[] = [];

const rows: ToolRows = (view) => {
  views.push(view);

  return {
    call: (_width, theme) => [`✓ ${theme.bold(view.name)}`],
    result: () => [`  ↳ done ${view.result?.text ?? ""}`.trimEnd()],
    piBody: true,
  };
};

const theme = () => plainPiTheme;

const editResult = { content: [{ type: "text", text: "ok" }], details: { diff: "-1 old line\n+1 new line" } };

describe("rowRenderers", () => {
  afterEach(() => {
    views.length = 0;
  });

  it("passes the call state and the result to the rows", () => {
    const renderers = rowRenderers(rows, "read", undefined);

    renderers?.renderResult?.(
      {
        content: [
          { type: "text", text: "body" },
          { type: "image", data: "x", mimeType: "image/png" },
        ],
      } as never,
      { expanded: true, isPartial: false },
      theme(),
      context({ isError: true, expanded: true, executionStarted: true }),
    );

    expect(views.at(-1)).toMatchObject({
      name: "read",
      args: { path: "a.ts" },
      started: true,
      isError: true,
      expanded: true,
      cwd: "/repo",
      result: { text: "body", images: 1 },
    });
  });

  it("shows pi's edit diff under the summary when expanded, and only the summary when collapsed", () => {
    const renderers = rowRenderers(rows, "edit", createEditToolDefinition("/repo") as ToolRenderers);
    const render = (expanded: boolean) =>
      plainLines(
        renderers
          ?.renderResult?.(
            editResult as never,
            { expanded, isPartial: false },
            theme(),
            context({ expanded }),
          )
          .render(60) ?? [],
      );

    expect(render(false)).toEqual(["   ↳ done ok"]);

    const expanded = render(true);

    expect(expanded[0]).toBe("   ↳ done ok");
    expect(expanded.slice(1).some((line) => line.includes("old line"))).toBe(true);
    expect(expanded.slice(1).some((line) => line.includes("new line"))).toBe(true);
    expect(expanded.slice(1).every((line) => line.startsWith(" ".repeat(5)))).toBe(true);
  });

  it("draws pi's own call and result when the rows throw", () => {
    const broken: ToolRows = () => ({
      call: () => {
        throw new Error("broken call");
      },
      result: () => {
        throw new Error("broken result");
      },
    });
    const base = createReadToolDefinition("/repo") as ToolRenderers;
    const renderers = rowRenderers(broken, "read", base);
    const result = { content: [{ type: "text", text: "line one" }] } as never;
    const options = { expanded: false, isPartial: false };
    const call = renderers?.renderCall?.({ path: "a.ts" }, theme(), context()).render(40) ?? [];
    const shown = renderers?.renderResult?.(result, options, theme(), context()).render(40) ?? [];
    const piCall = base.renderCall?.({ path: "a.ts" }, theme(), context()).render(40) ?? [];
    const piResult = base.renderResult?.(result, options, theme(), context()).render(40) ?? [];

    expect(call.length).toBeGreaterThan(0);
    expect(plainLines(call)).toEqual(plainLines(piCall));
    expect(plainLines(shown)).toEqual(plainLines(piResult));
  });
});

describe("toolRowsHost", () => {
  it("registers a resolver with pi and shares the rows with transcripts until it is released", () => {
    const resolvers: ToolRendererResolver[] = [];
    const api = {
      registerToolRenderer: (resolver: ToolRendererResolver) => {
        resolvers.push(resolver);
      },
    } as unknown as Pick<ExtensionAPI, "registerToolRenderer" | "getAllTools">;
    const host = toolRowsHost(api);

    host.registerToolRows(rows);

    expect(resolvers).toHaveLength(1);
    expect(resolvers[0]?.("read", () => undefined)?.renderShell).toBe("self");
    expect(applyToolRows("read", undefined)?.renderShell).toBe("self");

    host.release();

    expect(applyToolRows("read", undefined)).toBeUndefined();
  });
});

describe("row output", () => {
  const parts = (body: Text, header = "✓ read a.ts"): RowParts => ({
    lines: () => [header],
    pad: 1,
    body,
    lead: "  ↳ ",
  });

  it("redraws a row when the width, the body or the parts change, matching a fresh row", () => {
    const body = new Text("one\ntwo", 0, 0);
    const row = rowComponent(undefined, parts(body));

    row.render(40);

    const narrow = row.render(8);

    expect(narrow).toEqual(rowComponent(undefined, parts(body)).render(8));

    body.setText("one\ntwo\nthree");

    const grown = row.render(8);

    expect(grown).toEqual(rowComponent(undefined, parts(body)).render(8));
    expect(grown.length).toBeGreaterThan(narrow.length);

    const before = row.render(40);
    const updated = rowComponent(row, parts(body, "✓ read b.ts")).render(40);

    expect(updated).toEqual(rowComponent(undefined, parts(body, "✓ read b.ts")).render(40));
    expect(updated).not.toEqual(before);
  });
});

describe("rowRenderers for other tools", () => {
  it("keeps a non-built-in tool that renders itself on pi's default shell", () => {
    const own: ToolRenderers = { renderCall: () => new Text("own", 0, 0) };
    const result: ToolRenderers = { renderResult: () => new Text("own", 0, 0) };

    expect(rowRenderers(rows, "notes_search", own)).toBe(own);
    expect(rowRenderers(rows, "notes_search", result)).toBe(result);
    expect(rowRenderers(rows, "notes_search", undefined)?.renderShell).toBe("self");
    expect(rowRenderers(rows, "notes_search", { renderShell: "default" })?.renderShell).toBe("self");
  });
});

describe("rows through pi's tool component", () => {
  const stateRows: ToolRows = (view) => ({
    call: () => [
      `✓ ${view.name} ${view.started ? "" : "queued "}${view.isPartial ? "running" : view.isError ? "failed" : "done"}`,
    ],
    result: () => (view.expanded ? [] : [`  ↳ ${view.result?.text.split("\n")[0] ?? ""}`]),
    piBody: true,
  });

  const component = () =>
    new ToolExecutionComponent(
      "bash",
      "call-1",
      { command: "ls" },
      { outputPad: 1 },
      rowRenderers(stateRows, "bash", createBashToolDefinition("/repo") as ToolRenderers) as never,
      { requestRender: () => {} } as never,
      "/repo",
    );

  const shown = (tool: ToolExecutionComponent) => plainLines(tool.render(60));

  it("follows a call from queued to running to failed", () => {
    initPiRenderTheme();

    const tool = component();

    expect(shown(tool)).toEqual(["", " ✓ bash queued running"]);

    tool.markExecutionStarted();

    expect(shown(tool)).toEqual(["", " ✓ bash running"]);

    tool.updateResult({ content: [{ type: "text", text: "half" }], isError: false } as never, true);

    expect(shown(tool)).toEqual(["", " ✓ bash running", "   ↳ half"]);

    tool.updateResult({ content: [{ type: "text", text: "boom" }], isError: true } as never);

    expect(shown(tool)).toEqual(["", " ✓ bash failed", "   ↳ boom"]);
  });
});

describe("the call view sees the result", () => {
  const seen: ToolCallView[] = [];
  const titled: ToolRows = (view) => {
    seen.push(view);

    return {
      call: () => [`✓ ${view.name}${view.result ? ` · ${view.result.text.split("\n")[0]}` : ""}`],
      result: () => [],
      piBody: true,
      dropTiming: true,
    };
  };

  afterEach(() => {
    seen.length = 0;
  });

  it.each([
    ["read", "Operation aborted"],
    ["bash", "partial output\nCommand aborted"],
  ])("marks a %s call aborted for %j", (name, text) => {
    renderToolRows(titled, {
      name,
      args: { command: "ls", path: "a.ts" },
      result: text,
      isError: true,
      width: 60,
    });

    expect(seen.at(-1)?.aborted).toBe(true);
  });

  it("keeps a failed command, a read saying Command aborted and a success unaborted", () => {
    expect(abortedText("out\nCommand exited with code 1", "bash")).toBe(false);
    expect(abortedText("Command aborted", "read")).toBe(false);

    renderToolRows(titled, { name: "bash", args: { command: "ls" }, result: "Operation aborted", width: 60 });

    expect(seen.at(-1)?.aborted).toBe(false);
  });
});

describe("MCP labels", () => {
  it("names an MCP tool by its server alias and tool name from pi's tool list", () => {
    const tools = [
      {
        name: "mcp__notes_srv__search",
        sourceInfo: { source: "builtin", path: "builtin:mcp" },
        namespace: { name: "mcp__notes_srv", aliases: ["notes"] },
      },
    ];

    expect(toolLabel({ getAllTools: () => tools } as never, "mcp__notes_srv__search")).toBe("notes/search");
  });
});

describe("skill reads", () => {
  const seen: ToolRows = (view) => ({
    call: () => [JSON.stringify(view.skill ?? null), String("skill" in view)],
  });

  const drawn = (path: string) => {
    const renderers = rowRenderers(seen, "read", undefined);

    return plainLines(renderers?.renderCall?.({}, theme(), context({ args: { path } })).render(60) ?? []);
  };

  it("hands the skill name to the rows for a SKILL.md read", () => {
    expect(drawn("/repo/skills/tdd/SKILL.md")).toEqual([' {"name":"tdd"}', " true"]);
  });
});
