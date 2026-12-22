import { CustomEditor, type ExtensionContext, type Theme } from "@earendil-works/pi-coding-agent";
import {
  type EditorTheme,
  KeybindingsManager,
  type TUI,
  TUI_KEYBINDINGS,
  visibleWidth,
} from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createEditorHooks } from "../editor/editor.ts";
import type { EditorFrame, KeyPress } from "../index.ts";

type Factory = Parameters<ExtensionContext["ui"]["setEditorComponent"]>[0];

const userEntry = (content: string | { type: string; text?: string }[]) => ({
  type: "message",
  message: { role: "user", content },
});

const frameTheme = {
  fg: (token: string, text: string) => `<${token}:${text}>`,
  bold: (text: string) => text,
} as unknown as Theme;

const fakeCtx = (existing?: Factory, entries: object[] = []) => {
  const ui = { factory: existing, sets: 0, idle: true };
  const ctx = {
    isIdle: () => ui.idle,
    sessionManager: { buildContextEntries: () => entries },
    ui: {
      theme: frameTheme,
      getEditorComponent: () => ui.factory,
      setEditorComponent: (factory: Factory) => {
        ui.factory = factory;
        ui.sets += 1;
      },
    },
  } as unknown as ExtensionContext;

  return { ctx, ui };
};

const tui = { terminal: { rows: 40 }, requestRender: () => {} } as unknown as TUI;
const theme = { borderColor: (text: string) => `<${text}>`, selectList: {} } as unknown as EditorTheme;

const frame: EditorFrame = {
  chrome: 6,
  minWidth: 14,
  decorate: (lines, { bottom, scrolled }, paint) =>
    lines.map((line, index) => {
      if (index > bottom) {
        return `    ${line}`;
      }

      return `${paint("|")}${index === 1 && !scrolled ? ">" : " "}  ${line} ${paint("|")}`;
    }),
};

const ESC = String.fromCharCode(27);
const LEFT = `${ESC}[D`;
const DOWN = `${ESC}[B`;
const UP = `${ESC}[A`;
const JUMP = String.fromCharCode(29);

const bindings = (map: Record<string, string>) => ({
  matches: (data: string, id: string) => map[data] === id,
});

const keybindings = bindings({
  [LEFT]: "tui.editor.cursorLeft",
  [DOWN]: "tui.editor.cursorDown",
  [UP]: "tui.editor.cursorUp",
  [ESC]: "app.interrupt",
});

const editor = (factory: Factory, keys: object = keybindings) =>
  factory?.(tui, theme, keys as never) as unknown as CustomEditor;

const createEditorFrame = (tuiCtx: () => ExtensionContext | undefined) =>
  createEditorHooks(tuiCtx).setEditorFrame;

const render = (factory: Factory, width: number) => editor(factory)?.render(width) ?? [];

const EDITOR_KEY = Symbol.for("pinata.editor-hooks");

const piKeys = () => new KeybindingsManager(TUI_KEYBINDINGS);

const adapterCopy = async () => {
  vi.resetModules();

  const copy = await import("../editor/editor.ts");

  return copy.createEditorHooks;
};

afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[EDITOR_KEY];
});

describe("createEditorHooks", () => {
  it("renders the editor narrower and decorates it with the border colour", () => {
    const { ctx, ui } = fakeCtx();

    createEditorFrame(() => ctx)(frame);

    const lines = render(ui.factory, 20);

    expect(ui.sets).toBe(1);
    expect(lines[0]).toBe(`<|>   <${"─".repeat(14)}> <|>`);
    expect(lines[1]?.startsWith("<|>>  ")).toBe(true);
    expect(lines.every((line) => line.startsWith("<|>") && line.endsWith("<|>"))).toBe(true);
  });

  it("draws pi's working status in the framed top rule and keeps a plain rule otherwise", () => {
    const { ctx, ui } = fakeCtx();

    createEditorFrame(() => ctx)(frame);

    const framed = editor(ui.factory);
    const plain = framed.render(40);

    framed.setWorkingStatusIndicator({
      renderInBorder: () => "⠹ Working",
      renderSpinnerInBorder: () => "⠹",
    } as never);

    const working = framed.render(40);

    expect(plain[0]).not.toContain("Working");
    expect(working[0]).toContain("⠹ Working");
  });

  it("falls back to the plain editor below the minimum width", () => {
    const { ctx, ui } = fakeCtx();

    createEditorFrame(() => ctx)(frame);

    expect(render(ui.factory, 13)[0]).toBe(`<${"─".repeat(13)}>`);
  });

  it("keeps every line as wide as the terminal while scrolled", () => {
    const { ctx, ui } = fakeCtx();
    const plainTheme = { borderColor: (text: string) => text, selectList: {} } as unknown as EditorTheme;

    createEditorFrame(() => ctx)(frame);

    const framed = ui.factory?.(tui, plainTheme, {} as never) as unknown as CustomEditor;

    framed.setText(Array.from({ length: 20 }, (_, index) => `line ${index}`).join("\n"));

    const lines = framed.render(30);

    expect(lines[0]).toContain("↑");
    expect(lines.every((line) => visibleWidth(line) === 30)).toBe(true);
  });

  it("does not replace an editor another extension set", () => {
    const { ctx, ui } = fakeCtx(() => ({}) as never);

    createEditorFrame(() => ctx)(frame);

    expect(ui.sets).toBe(0);
  });

  it("fires the empty-left hook only for cursorLeft on an empty editor without autocomplete and consumes the key", () => {
    const { ctx, ui } = fakeCtx();
    let fired = 0;

    createEditorHooks(() => ctx).onEmptyEditorLeft(() => {
      fired += 1;
    });

    const hooked = editor(ui.factory);

    hooked.setText("a");
    hooked.handleInput(LEFT);

    expect(fired).toBe(0);
    expect(hooked.getCursor()).toEqual({ line: 0, col: 0 });

    hooked.setText("");

    const before = hooked.getCursor();

    hooked.handleInput(LEFT);

    expect(fired).toBe(1);
    expect(hooked.getCursor()).toEqual(before);
  });

  it("fires the empty-down hook on an empty editor with pi's keybindings and consumes the key", () => {
    const { ctx, ui } = fakeCtx();
    let fired = 0;

    createEditorHooks(() => ctx).onEmptyEditorDown(() => {
      fired += 1;
    });

    const hooked = editor(ui.factory, piKeys());
    const reached = vi.spyOn(CustomEditor.prototype, "handleInput");

    try {
      hooked.handleInput(DOWN);

      expect(fired).toBe(1);
      expect(reached).not.toHaveBeenCalled();
    } finally {
      reached.mockRestore();
    }
  });

  it("lets down browse input history back to the empty draft before it fires", () => {
    const { ctx, ui } = fakeCtx();
    let fired = 0;

    createEditorHooks(() => ctx).onEmptyEditorDown(() => {
      fired += 1;
    });

    const hooked = editor(ui.factory, piKeys());

    hooked.addToHistory("first");
    hooked.addToHistory("second");
    hooked.handleInput(UP);
    hooked.handleInput(UP);

    expect(hooked.getText()).toBe("first");

    hooked.handleInput(DOWN);

    expect(hooked.getText()).toBe("second");

    hooked.handleInput(DOWN);

    expect(hooked.getText()).toBe("");
    expect(fired).toBe(0);

    hooked.handleInput(DOWN);

    expect(fired).toBe(1);
  });

  it("lets down reach the editor while autocomplete is open or a jump target is pending", () => {
    const { ctx, ui } = fakeCtx();
    let fired = 0;

    createEditorHooks(() => ctx).onEmptyEditorDown(() => {
      fired += 1;
    });

    const hooked = editor(ui.factory, piKeys());
    const autocomplete = vi.spyOn(hooked, "isShowingAutocomplete").mockReturnValue(true);
    const reached = vi.spyOn(CustomEditor.prototype, "handleInput").mockImplementation(() => {});

    try {
      hooked.handleInput(DOWN);

      expect(reached).toHaveBeenCalledWith(DOWN);
    } finally {
      reached.mockRestore();
    }

    autocomplete.mockReturnValue(false);
    hooked.handleInput(JUMP);
    hooked.handleInput(DOWN);

    expect(fired).toBe(0);

    hooked.handleInput(DOWN);

    expect(fired).toBe(1);
  });

  it("consumes the interrupt key on an empty idle editor only when an escape hook takes it", () => {
    const { ctx, ui } = fakeCtx();
    const answers = [false, true];
    let asked = 0;

    createEditorHooks(() => ctx).onEmptyEditorEscape(() => {
      asked += 1;

      return answers.shift() ?? false;
    });

    const hooked = editor(ui.factory);
    const reached = vi.spyOn(CustomEditor.prototype, "handleInput").mockImplementation(() => {});

    try {
      hooked.handleInput(ESC);

      expect(asked).toBe(1);
      expect(reached).toHaveBeenCalledTimes(1);

      hooked.handleInput(ESC);

      expect(asked).toBe(2);
      expect(reached).toHaveBeenCalledTimes(1);
    } finally {
      reached.mockRestore();
    }
  });

  it("leaves the interrupt key to pi with a draft, with autocomplete open or while pi is busy", () => {
    const { ctx, ui } = fakeCtx();
    let asked = 0;

    createEditorHooks(() => ctx).onEmptyEditorEscape(() => {
      asked += 1;

      return true;
    });

    const hooked = editor(ui.factory);
    const reached = vi.spyOn(CustomEditor.prototype, "handleInput").mockImplementation(() => {});
    const autocomplete = vi.spyOn(hooked, "isShowingAutocomplete");

    try {
      hooked.setText("draft");
      hooked.handleInput(ESC);
      hooked.setText("");
      autocomplete.mockReturnValue(true);
      hooked.handleInput(ESC);
      autocomplete.mockReturnValue(false);
      ui.idle = false;
      hooked.handleInput(ESC);

      expect(asked).toBe(0);
      expect(reached).toHaveBeenCalledTimes(3);
    } finally {
      reached.mockRestore();
      autocomplete.mockRestore();
    }
  });

  it("routes keys to the capture, swallows consumed ones and lets a released key reach the editor", () => {
    const { ctx, ui } = fakeCtx();
    const seen: KeyPress[] = [];
    let escapes = 0;

    createEditorHooks(() => ctx).captureEditorKeys((key) => {
      seen.push(key);

      return key.name === "escape" ? "consumed" : "release";
    });

    const hooked = editor(ui.factory);

    hooked.onEscape = () => {
      escapes += 1;
    };

    hooked.handleInput(ESC);

    expect(escapes).toBe(0);
    expect(hooked.getText()).toBe("");

    hooked.handleInput("a");
    hooked.handleInput("b");

    expect(seen.map((key) => key.name)).toEqual(["escape", "other"]);
    expect(hooked.getText()).toBe("ab");

    hooked.handleInput(ESC);

    expect(escapes).toBe(1);
  });

  it.each([
    ["the frame first", true],
    ["the hook first", false],
  ])("shares one editor between two adapter copies with %s", async (_, frameFirst) => {
    const { ctx, ui } = fakeCtx();
    const composer = (await adapterCopy())(() => ctx);
    const subagents = (await adapterCopy())(() => ctx);
    let fired = 0;

    const hook = () =>
      subagents.onEmptyEditorDown(() => {
        fired += 1;
      });

    if (frameFirst) {
      composer.setEditorFrame(frame);
      hook();
    } else {
      hook();
      composer.setEditorFrame(frame);
    }

    const hooked = editor(ui.factory, piKeys());

    hooked.handleInput(DOWN);

    expect(ui.sets).toBe(1);
    expect(fired).toBe(1);
    expect(hooked.render(20)[1]?.startsWith("<|>>  ")).toBe(true);
  });

  it("keeps the hooks of the new extensions after a reload", async () => {
    const { ctx, ui } = fakeCtx();
    const old = (await adapterCopy())(() => ctx);
    let fired = "";

    old.onEmptyEditorLeft(() => {
      fired += "old";
    });
    old.release();

    let current: ExtensionContext | undefined;
    const fresh = (await adapterCopy())(() => current);

    fresh.onEmptyEditorLeft(() => {
      fired += "new";
    });
    current = ctx;
    fresh.sync("reload");
    editor(ui.factory, piKeys()).handleInput(LEFT);

    expect(fired).toBe("new");
  });

  it("keeps input history when pi rebuilds the editor after a reload", async () => {
    const { ctx, ui } = fakeCtx();
    const first = createEditorHooks(() => ctx);

    first.setEditorFrame(frame);

    const before = editor(ui.factory, piKeys());

    before.addToHistory("first");
    before.addToHistory("second");
    first.release();
    ui.factory = undefined;

    const second = (await adapterCopy())(() => ctx);

    second.setEditorFrame(frame);

    const after = editor(ui.factory, piKeys());

    after.handleInput(UP);

    expect(after.getText()).toBe("second");

    after.handleInput(UP);

    expect(after.getText()).toBe("first");
  });

  it("adds the resumed session's user messages to the input history", async () => {
    const prior = fakeCtx();
    const first = createEditorHooks(() => prior.ctx);

    first.setEditorFrame(frame);
    editor(prior.ui.factory, piKeys()).addToHistory("prior");
    first.release();

    const { ctx, ui } = fakeCtx(undefined, [
      userEntry("one"),
      { type: "message", message: { role: "assistant", content: [{ type: "text", text: "reply" }] } },
      { type: "custom", customType: "note" },
      userEntry([{ type: "text", text: "tw" }, { type: "image" }, { type: "text", text: "o" }]),
    ]);
    let current: ExtensionContext | undefined;
    const fresh = (await adapterCopy())(() => current);

    fresh.setEditorFrame(frame);
    current = ctx;
    fresh.sync("resume");

    const resumed = editor(ui.factory, piKeys());

    resumed.handleInput(UP);

    expect(resumed.getText()).toBe("two");

    resumed.handleInput(UP);

    expect(resumed.getText()).toBe("one");

    resumed.handleInput(UP);

    expect(resumed.getText()).toBe("prior");
  });
});
