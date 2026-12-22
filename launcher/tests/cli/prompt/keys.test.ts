import { describe, expect, it } from "vitest";
import { keyOf } from "../../../cli/prompt/keys.ts";

describe("keyOf", () => {
  it("maps keypress events that no prompt test presses to keys", () => {
    expect(keyOf("é", { sequence: "é" })).toEqual({ kind: "text", text: "é" });

    expect(keyOf("\n", { sequence: "\n", name: "enter" })).toEqual({ kind: "enter" });

    expect(keyOf(" ", { sequence: " ", name: "space" })).toEqual({ kind: "space" });

    expect(keyOf(undefined, { sequence: "\x1b[3~", name: "delete" })).toEqual({ kind: "delete" });
  });
});
