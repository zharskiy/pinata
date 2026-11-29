import type { EntryRenderer, ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { describe, expect, it } from "vitest";
import { initPiRenderTheme, livePiTheme, piKeyHints } from "../../../test/framework/pi/index.ts";
import { plainText } from "../../../test/framework/rendered-text.ts";
import { createPiHost } from "../runtime/host.ts";
import type { Banner } from "../types/host-ui.ts";
import { BANNER_TYPE } from "../ui/banner.ts";

type Handler = (event: unknown, ctx: unknown) => unknown;

const fakeCtx = (mode: string) => ({
  mode,
  cwd: "/project",
  modelRegistry: { isUsingOAuth: () => false },
  sessionManager: {
    getSessionId: () => "s1",
    getSessionFile: () => undefined,
    getHeader: () => undefined,
  },
  isProjectTrusted: () => true,
  ui: { setWidget: () => {}, getEditorComponent: () => undefined },
});

const start = async (mode: string) => {
  const handlers = new Map<string, Handler[]>();
  const renderers = new Map<string, EntryRenderer>();
  const appended: { customType: string; data: unknown }[] = [];

  const pi = {
    on: (event: string, handler: Handler) => {
      handlers.set(event, [...(handlers.get(event) ?? []), handler]);
    },
    registerEntryRenderer: (customType: string, renderer: EntryRenderer) => {
      renderers.set(customType, renderer);
    },
    registerMessageRenderer: () => {},
    appendEntry: (customType: string, data: unknown) => {
      appended.push({ customType, data });
    },
    getSettings: () => ({}),
    events: { emit: () => {}, on: () => () => {} },
  };

  const host = createPiHost(pi as unknown as ExtensionAPI, { tools: new Map() });

  await Promise.all(
    (handlers.get("session_start") ?? []).map((handler) => handler({ reason: "startup" }, fakeCtx(mode))),
  );

  const draw = (data: unknown) => {
    initPiRenderTheme();

    const component = renderers.get(BANNER_TYPE)?.(
      { type: "custom", customType: BANNER_TYPE, data, id: "entry", parentId: null, timestamp: "" },
      { expanded: false, ...piKeyHints },
      livePiTheme,
    );

    return component?.render(40).map((line) => plainText(line).trimEnd());
  };

  const shown = (banner: Banner) => {
    host.ui.showBanner(banner);

    return draw(appended.at(-1)?.data);
  };

  return { host, appended, draw, shown };
};

const RULE = "─".repeat(40);

describe("banner", () => {
  it("draws a warning banner as border, title, body and border", async () => {
    const { shown } = await start("tui");

    expect(shown({ tone: "warning", title: "Update Available", markdown: "Run the update." })).toEqual([
      RULE,
      " Update Available",
      "",
      " Run the update.",
      RULE,
    ]);
  });

  it("draws a plain banner with a blank line before the closing border", async () => {
    const { shown } = await start("tui");

    expect(shown({ tone: "plain", title: "Team Changelog", markdown: "- new tool" })).toEqual([
      RULE,
      " Team Changelog",
      "",
      " - new tool",
      "",
      RULE,
    ]);
  });

  it("leaves out the body without markdown", async () => {
    const { shown } = await start("tui");

    expect(shown({ tone: "warning", title: "Update Required" })).toEqual([RULE, " Update Required", RULE]);
    expect(shown({ tone: "plain", title: "Team Changelog" })).toEqual([RULE, " Team Changelog", RULE]);
  });

  it("draws nothing for an entry from another process", async () => {
    const { draw } = await start("tui");

    expect(draw({ nonce: "other", tone: "plain", title: "Team Changelog" })).toBeUndefined();
  });

  it("appends nothing outside the tui", async () => {
    const { host, appended } = await start("print");

    host.ui.showBanner({ tone: "warning", title: "Update Available" });

    expect(appended).toEqual([]);
  });
});
