import { describe, expect, it } from "vitest";
import { hrefWithoutUserinfo, parsedUrl } from "../index.ts";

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

describe("hrefWithoutUserinfo", () => {
  it("gives the URL text without its user and password", () => {
    expect(hrefWithoutUserinfo(new URL("https://user:secret@example.test:8443/a?b#c"))).toBe(
      "https://example.test:8443/a?b#c",
    );
    expect(hrefWithoutUserinfo(new URL("mailto:user@example.test"))).toBe("mailto:user@example.test");
  });
});
