import { stripVTControlCharacters } from "node:util";
import { initTheme, type Theme } from "@earendil-works/pi-coding-agent";
import type { Component } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { piRenderContext, plainPiTheme } from "../../../test/framework/pi/index.ts";
import type { ToolRenderState, ToolResult, ToolSpec } from "../index.ts";
import { type PiToolRenderContext, toPiTool } from "../tools/tool-bridge.ts";

initTheme("dark", false);

const theme = plainPiTheme;

const invalidate = () => {};

const context = (patch: Partial<PiToolRenderContext> = {}) => piRenderContext({ invalidate, ...patch });

type Renderers = {
  renderShell?: "self";
  renderCall(args: unknown, theme: Theme, context: PiToolRenderContext): Component;
  renderResult(
    result: unknown,
    options: { expanded: boolean; isPartial: boolean },
    theme: Theme,
    context: PiToolRenderContext,
  ): Component;
};

const piTool = <P, D>(spec: ToolSpec<P, D>) => toPiTool(spec) as unknown as Renderers;

const baseSpec = {
  name: "probe",
  label: "Probe",
  description: "probe",
  parameters: {},
  execute: async () => ({ text: "ok" }),
};

const piResult = (text: string, extra: object = {}) => ({ content: [{ type: "text", text }], ...extra });

const options = { expanded: false, isPartial: false };

describe("toPiTool render state", () => {
  it("passes pi's isError through the result and the state renderResult receives", () => {
    const seen: [ToolResult<unknown>, boolean][] = [];
    const tool = piTool({
      ...baseSpec,
      renderResult: (result, state) => {
        seen.push([result, state.isError]);
        return "";
      },
    });

    tool.renderResult(piResult("bad", { isError: true }), options, theme, context({ isError: true }));
    tool.renderResult(piResult("fine"), options, theme, context());

    expect(seen.map(([result, isError]) => [result.isError ?? false, isError])).toEqual([
      [true, true],
      [false, false],
    ]);
    expect(seen[0]?.[0].text).toBe("bad");
  });

  it("keeps string-only renderers working", () => {
    const tool = piTool<{ name?: string }, unknown>({
      ...baseSpec,
      renderCall: (params, style) => style.bold(`call ${params.name}`),
      renderResult: (result, state: { expanded: boolean; invalidate(): void }) =>
        `${result.text} ${state.expanded ? "open" : "closed"}`,
    });

    const call = tool.renderCall({ name: "x" }, theme, context());
    const result = tool.renderResult(piResult("out"), options, theme, context());

    expect(call.render(40)[0]?.trimEnd()).toBe("call x");
    expect(result.render(40)[0]?.trimEnd()).toBe("out closed");
  });
});

describe("toPiTool row shell", () => {
  it("hands pi a self shell, puts each line after the output pad and cuts it to the width", () => {
    const widths: number[] = [];
    const tool = piTool<unknown, unknown>({
      ...baseSpec,
      renderShell: "row",
      renderCall: () => (width) => {
        widths.push(width);
        return `✓ probe ${"x".repeat(width)}`;
      },
      renderResult: () => "",
    });

    expect(tool.renderShell).toBe("self");

    const padded = tool
      .renderCall({}, theme, context({ outputPad: 1 }))
      .render(30)
      .map(stripVTControlCharacters);
    const flush = tool
      .renderCall({}, theme, context({ outputPad: 0 }))
      .render(30)
      .map(stripVTControlCharacters);

    expect(widths).toEqual([29, 30]);
    expect(padded).toEqual([` ✓ probe ${"x".repeat(18)}...`]);
    expect(flush).toEqual([`✓ probe ${"x".repeat(19)}...`]);
    expect(tool.renderResult(piResult("x"), options, theme, context()).render(30)).toEqual([]);
  });

  it("lets the row call see the latest result, its duration and an abort when it is drawn", () => {
    const states: ToolRenderState[] = [];
    const tool = piTool<unknown, unknown>({
      ...baseSpec,
      renderShell: "row",
      renderCall: (_params, _theme, state) => {
        states.push(state);
        return `✓ probe${state.result ? ` · ${state.result.text}` : ""}`;
      },
      renderResult: () => "",
    });
    const shared = context({ state: {}, isError: true });
    const call = tool.renderCall({}, theme, shared);

    tool.renderResult(piResult("Operation aborted"), options, theme, shared);

    expect(call.render(40).map(stripVTControlCharacters)).toEqual([" ✓ probe · Operation aborted"]);
    expect(states.at(-1)).toMatchObject({
      aborted: true,
      result: { text: "Operation aborted" },
    });
  });
});

describe("toPiTool declaration fields", () => {
  it("forwards prompt guidelines and execution mode, and exposes a model-only tool as pi's model-only", () => {
    const tool = toPiTool({
      ...baseSpec,
      promptSnippet: "Probe things",
      promptGuidelines: ["Probe first."],
      executionMode: "sequential",
      modelOnly: true,
    });

    expect(tool).toMatchObject({
      promptSnippet: "Probe things",
      promptGuidelines: ["Probe first."],
      executionMode: "sequential",
      exposure: "model-only",
    });
  });
});
