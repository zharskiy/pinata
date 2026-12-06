import type * as pi from "@earendil-works/pi-coding-agent";
import { describe, expect, it } from "vitest";
import { plainText } from "../../../test/framework/index.ts";
import { piKeyHints } from "../../../test/framework/pi/index.ts";
import { entryHost, padEntry } from "../tools/entry-renderers.ts";

const fakeApi = () => {
  const renderers = new Map<string, pi.EntryRenderer>();
  const messages = new Map<string, pi.MessageRenderer>();
  const api = {
    registerEntryRenderer: (type: string, renderer: pi.EntryRenderer) => {
      renderers.set(type, renderer);
    },
    registerMessageRenderer: (type: string, renderer: pi.MessageRenderer) => {
      messages.set(type, renderer);
    },
  } as unknown as Pick<pi.ExtensionAPI, "registerEntryRenderer" | "registerMessageRenderer">;

  return { api, renderers, messages };
};

describe("entryHost", () => {
  it("registers an entry renderer that passes pi's data, expanded flag, theme and the pad and cuts lines to the width after the pad", () => {
    const { api, renderers } = fakeApi();
    const seen: unknown[] = [];
    const theme = { fg: (token: string, text: string) => `${token}:${text}`, bold: (text: string) => text };

    entryHost(api, () => 1).registerEntryRenderer("x:entry", (data, width, expanded, themed, pad) => {
      seen.push({ data, width, expanded, pad });
      return [themed.fg("accent", "0123456789"), "ok"];
    });

    const component = renderers.get("x:entry")?.(
      { type: "custom", customType: "x:entry", data: { a: 1 }, id: "e", parentId: null, timestamp: "" },
      { expanded: true, ...piKeyHints },
      theme as unknown as pi.Theme,
    );

    expect(component?.render(12).map(plainText)).toEqual([" accent:0...", " ok"]);
    expect(seen).toEqual([{ data: { a: 1 }, width: 11, expanded: true, pad: 1 }]);
  });

  it("draws a flush entry renderer from the first column at the full width and gives it the pad to draw itself", () => {
    const { api, renderers } = fakeApi();
    const seen: unknown[] = [];
    const theme = { fg: (_token: string, text: string) => text, bold: (text: string) => text };

    entryHost(api, () => 2).registerEntryRenderer(
      "x:flush",
      (_data, width, _expanded, _themed, pad) => {
        seen.push({ width, pad });
        return [`${" ".repeat(pad)}hi`.padEnd(width, "#"), "x".repeat(20)];
      },
      { flush: true },
    );

    const component = renderers.get("x:flush")?.(
      { type: "custom", customType: "x:flush", data: {}, id: "e", parentId: null, timestamp: "" },
      { expanded: false, ...piKeyHints },
      theme as unknown as pi.Theme,
    );

    expect(component?.render(8).map(plainText)).toEqual(["  hi####", "xxxxx..."]);
    expect(seen).toEqual([{ width: 8, pad: 2 }]);
  });

  it("registers a message renderer that gets the message text and details inside pi's output pad", () => {
    const { api, messages } = fakeApi();
    const seen: unknown[] = [];
    const theme = { fg: (_token: string, text: string) => text, bold: (text: string) => text };

    entryHost(api).registerMessageRenderer("x:message", (message, width, expanded) => {
      seen.push({ message, width, expanded });
      return ["✓ Handoff", "x".repeat(40)];
    });

    const render = (outputPad: number) =>
      messages
        .get("x:message")?.(
          {
            role: "custom",
            customType: "x:message",
            content: [{ type: "text", text: "seed" }],
            details: { a: 1 },
            display: true,
            timestamp: 0,
          },
          { expanded: false, outputPad, ...piKeyHints },
          theme as unknown as pi.Theme,
        )
        ?.render(12)
        .map(plainText);

    expect(render(1)).toEqual([" ✓ Handoff", ` ${"x".repeat(8)}...`]);
    expect(render(0)).toEqual(["✓ Handoff", `${"x".repeat(9)}...`]);
    expect(seen[0]).toEqual({ message: { text: "seed", details: { a: 1 } }, width: 11, expanded: false });
  });

  it("returns the same lines while the drawn lines, width and pad stay, and draws them anew when one changes", () => {
    const { api, renderers } = fakeApi();
    const theme = { fg: (_token: string, text: string) => text, bold: (text: string) => text };
    let pad = 1;
    let text = "first line of the entry";
    const draw = (width: number) => [text.slice(0, width + 4), "ok"];

    entryHost(api, () => pad).registerEntryRenderer("x:cached", (_data, width) => draw(width));

    const component = renderers.get("x:cached")?.(
      { type: "custom", customType: "x:cached", data: {}, id: "e", parentId: null, timestamp: "" },
      { expanded: false, ...piKeyHints },
      theme as unknown as pi.Theme,
    );
    const first = component?.render(12);

    expect(component?.render(12)).toBe(first);
    expect(first).toEqual(padEntry(draw, 12, 1, false));

    const wider = component?.render(16);

    expect(wider).not.toBe(first);
    expect(wider).toEqual(padEntry(draw, 16, 1, false));

    pad = 2;

    const shifted = component?.render(16);

    expect(shifted).not.toBe(wider);
    expect(shifted).toEqual(padEntry(draw, 16, 2, false));

    text = "second line";

    const changed = component?.render(16);

    expect(changed).toEqual(padEntry(draw, 16, 2, false));
    expect(component?.render(16)).toBe(changed);
  });
});
