import { describe, expect, it } from "vitest";
import { plainTheme } from "../../../../../test/framework/index.ts";
import { requestLines } from "../../../ui/agent-view/request-block.ts";

const payload = () => ({
  model: "provider/model",
  system: "You are explorer.",
  tools: [{ name: "read", parameters: { type: "object", properties: { path: { type: "string" } } } }],
});

const pretty = (value: unknown) => JSON.stringify(value, null, 2).split("\n");

describe("request block", () => {
  it("expands to the pretty-printed request at PAD + 2", () => {
    const value = payload();
    const lines = requestLines(value, false, true, 120, plainTheme);

    expect(lines[0]).toBe(` Request · ${pretty(value).length} lines (r to collapse, c to copy)`);
    expect(lines.slice(1)).toEqual(pretty(value).map((line) => `   ${line}`));
  });
});
