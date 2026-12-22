import { describe, expect, it } from "vitest";
import { sessionEvents } from "../pi/live/index.ts";

describe("sessionEvents", () => {
  it("turns user, assistant and tool result messages into run events", () => {
    const events = sessionEvents([
      { role: "user", content: "Find the bug" },
      {
        role: "assistant",
        content: [
          { type: "text", text: "Looking" },
          { type: "toolCall", id: "c1", name: "grep", arguments: { pattern: "bug" } },
        ],
      },
      { role: "toolResult", toolName: "grep", content: [{ type: "text", text: "a.ts:1" }], isError: false },
      {
        role: "assistant",
        content: [{ type: "toolCall", id: "c2", name: "read", arguments: { path: "a.ts" } }],
      },
    ]);

    expect(events).toEqual([
      { type: "message", role: "user", text: "Find the bug" },
      { type: "message", role: "assistant", text: "Looking" },
      { type: "tool_call", name: "grep", arguments: { pattern: "bug" } },
      { type: "tool_result", name: "grep", text: "a.ts:1", isError: false },
      { type: "tool_call", name: "read", arguments: { path: "a.ts" } },
    ]);
  });
});
