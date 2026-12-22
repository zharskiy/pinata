import { describe, expect, it } from "vitest";
import { tokenTaggingTheme } from "../../../test/framework/index.ts";
import type { ThemeLike } from "../../pi-adapter/index.ts";
import { cacheHitPercent, reportedCache, sessionCacheHit } from "../../shared/index.ts";
import { cachePercentText } from "../cache-tone.ts";

const tokenTheme: ThemeLike = tokenTaggingTheme({ close: () => "" });

describe("cache hit", () => {
  it("is the cache read share of the whole prompt, input, reads and writes", () => {
    expect(cacheHitPercent({ input: 10, cacheRead: 80, cacheWrite: 10 })).toBe(80);
    expect(cacheHitPercent({ input: 0, cacheRead: 0, cacheWrite: 0 })).toBeUndefined();
  });

  it("stays unknown until the usage reports cache reads or writes", () => {
    expect(reportedCache({ input: 100, cacheRead: 0, cacheWrite: 0 })).toBe(false);
    expect(sessionCacheHit({ input: 100, cacheRead: 0, cacheWrite: 0 })).toBeUndefined();
    expect(sessionCacheHit({ input: 50, cacheRead: 0, cacheWrite: 50 })).toBe(0);
  });

  it("prints the rounded percentage in the colour of its rate", () => {
    expect(cachePercentText(tokenTheme, 91.4)).toBe("<success>91%");
  });
});
