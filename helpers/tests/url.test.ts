import { describe, expect, it } from "vitest";
import { parsedUrl } from "../index.ts";

describe("parsedUrl", () => {
  it("gives a URL for a parsable string and undefined for anything else", () => {
    expect(parsedUrl("https://example.test/a")?.pathname).toBe("/a");
    expect([parsedUrl("not a url"), parsedUrl(""), parsedUrl(42), parsedUrl(undefined)]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });
});
