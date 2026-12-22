import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchToolPlugin } from "../../../api/plugins/fetch-tool.ts";
import { createHarness } from "../../support/subagents-harness.ts";

const html = (body: string) =>
  new Response(`<html><head><title>Docs</title></head><body>${body}</body></html>`, {
    status: 200,
    statusText: "OK",
    headers: { "content-type": "text/html; charset=utf-8" },
  });

const stubFetch = (respond: () => Response | Promise<Response>) => {
  const stub = vi.fn(async () => respond());

  vi.stubGlobal("fetch", stub);

  return stub;
};

const setup = (overrides = {}) => {
  const harness = createHarness([fetchToolPlugin], { overrides });

  return { ...harness, tool: harness.services.require("fetchTool").tool() as never as FetchTool };
};

type FetchTool = {
  execute(
    params: { url: string },
    ctx: { signal?: AbortSignal },
  ): Promise<{ text: string; isError?: boolean }>;
};

const run = (tool: FetchTool, url: string) => tool.execute({ url }, {});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetch-tool plugin", () => {
  it("returns url, status, title and fetched lines, then the text", async () => {
    stubFetch(() => html("<p>Hello world</p>"));

    const { tool } = setup();
    const result = await run(tool, "https://example.com/a");
    const lines = result.text.split("\n");

    expect(result.isError).toBeUndefined();
    expect(lines[0]).toBe("URL: https://example.com/a");
    expect(lines[1]).toBe("Status: 200 OK");
    expect(lines[2]).toBe("Title: Docs");
    expect(lines[3]).toMatch(/^Fetched: \d{4}-\d{2}-\d{2}T/);
    expect(result.text).toContain("\n\nHello world");
    expect(result.text).not.toContain("Truncated:");
  });

  it("adds a Truncated line only when the page was cut", async () => {
    stubFetch(() => html(`<p>${"word ".repeat(1000)}</p>`));

    const { tool } = setup({ fetchMaxChars: 1000 });
    const result = await run(tool, "https://example.com/long");

    expect(result.text).toMatch(/^Truncated: 1000 of \d+ chars$/m);
  });

  it("adds a Truncated line when the body was cut at the byte cap", async () => {
    stubFetch(() => html(`<p>${"word ".repeat(1000)}</p>`));

    const { tool } = setup({ fetchMaxBytes: 500 });
    const result = await run(tool, "https://example.com/big");

    expect(result.text).toMatch(/^Truncated: body cut at 500 bytes$/m);
  });

  it("returns failures as error text with the url and reason", async () => {
    stubFetch(() => {
      throw new TypeError("fetch failed");
    });

    const { tool } = setup();
    const failed = await run(tool, "https://example.com/down");

    expect(failed).toEqual({
      text: expect.stringMatching(/^Fetch failed: https:\/\/example\.com\/down: .+/),
      isError: true,
    });
  });
});
