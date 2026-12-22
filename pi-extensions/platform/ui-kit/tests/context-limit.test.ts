import { describe, expect, it } from "vitest";
import { tokenTaggingTheme } from "../../../test/framework/index.ts";
import { limitLevel } from "../../shared/index.ts";
import { handoffNotice, limitLine } from "../context-limit.ts";

const theme = tokenTaggingTheme({ bold: true });

const limit = { request: 100_000, warn: 80_000 };

const level = (tokens: number) => limitLevel(tokens, limit);

describe("working context", () => {
  it("paints the whole phrase with a dim label", () => {
    expect(limitLine(theme, level(100_500), 100_500, 100_000)).toBe(
      "<dim>working context</> <b><error>100.5k</></b> <error>of 100k</>",
    );
  });
});

describe("handoff notice", () => {
  it("names the handoff point and the tokens used, in the warning colour, from the soft level on", () => {
    expect(handoffNotice(level(142_300), 142_300, 100_000)).toEqual({
      token: "warning",
      text: "» handoff at 100k tokens · 142.3k used",
    });
    expect(handoffNotice(level(85_000), 85_000, 100_000)?.text).toBe("» handoff at 100k tokens · 85.0k used");
    expect(handoffNotice(level(50_000), 50_000, 100_000)).toBeUndefined();
  });
});
