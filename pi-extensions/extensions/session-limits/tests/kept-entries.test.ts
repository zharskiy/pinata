import { describe, expect, it } from "vitest";
import { plainTheme } from "../../../test/framework/index.ts";
import { renderPiEntry, renderPiUserMessage } from "../../../test/framework/pi/index.ts";
import { keptMessage, keptRule } from "../ui/kept-entries.ts";

describe("kept message", () => {
  it("draws the same rows as pi's own user message through the adapter", () => {
    [1, 2].forEach((pad) => {
      expect(
        renderPiEntry(keptMessage, { text: "hello there", images: 0 }, { width: 24, pad, flush: true }),
      ).toEqual(renderPiUserMessage("hello there", { width: 24, pad }));
    });
  });

  it("draws nothing for data it does not know", () => {
    expect(keptMessage({ text: 1 }, 10, false, plainTheme, 1)).toEqual([]);
    expect(keptRule({ state: "other" }, 10, false, plainTheme, 1)).toEqual([]);
  });
});
