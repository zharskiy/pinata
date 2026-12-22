import { KeybindingsManager, TUI_KEYBINDINGS } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { keyPress } from "../ui/key-events.ts";

const ESC = String.fromCharCode(27);

const bindings = (map: Record<string, string>) => ({
  matches: (data: string, id: string) => map[data] === id,
});

describe("keyPress", () => {
  it("names the arrows and the tools toggle through the keybindings manager", () => {
    const ctrlP = String.fromCharCode(16);
    const ctrlN = String.fromCharCode(14);
    const ctrlO = String.fromCharCode(15);
    const keys = bindings({
      [ctrlP]: "tui.editor.cursorUp",
      [ctrlN]: "tui.editor.cursorDown",
      [ctrlO]: "app.tools.expand",
      [`${ESC}[D`]: "tui.editor.cursorLeft",
      [`${ESC}[C`]: "tui.editor.cursorRight",
    });

    const names = [ctrlP, ctrlN, ctrlO, `${ESC}[D`, `${ESC}[C`, `${ESC}[A`, ESC, "\r", " ", "x"].map(
      (data) => keyPress(data, keys).name,
    );

    expect(names).toEqual([
      "up",
      "down",
      "toggleTools",
      "left",
      "right",
      "other",
      "escape",
      "enter",
      "space",
      "other",
    ]);
    expect(keyPress("x", keys).char).toBe("x");
  });

  it("keeps a Cyrillic letter as typed and names the QWERTY key under it as the shortcut", () => {
    const keys = { matches: () => false };

    expect(keyPress("ч", keys)).toEqual({ name: "other", char: "ч", shortcut: "x", raw: "ч" });
    expect(keyPress("Ч", keys)).toEqual({ name: "other", char: "Ч", shortcut: "X", raw: "Ч" });
    expect(["x", "X", "z", "1", "/"].map((data) => keyPress(data, keys).shortcut)).toEqual([
      "x",
      "X",
      "z",
      "1",
      "/",
    ]);
  });

  it("takes the shortcut from the base-layout key of a kitty key event", () => {
    const keys = { matches: () => false };

    expect(keyPress(`${ESC}[1095::120u`, keys)).toEqual({
      name: "other",
      char: "ч",
      shortcut: "x",
      raw: `${ESC}[1095::120u`,
    });
    expect(keyPress(`${ESC}[1095:1063:120;2u`, keys).shortcut).toBe("X");
    expect(keyPress(`${ESC}[1097::111;5u`, keys).shortcut).toBeUndefined();
  });

  it("types shifted characters sent as kitty or modifyOtherKeys sequences", () => {
    const keys = { matches: () => false };
    const sequences = [`${ESC}[97:65;2u`, `${ESC}[59:58;2u`, `${ESC}[27;2;65~`, `${ESC}[27;2;58~`];

    expect(sequences.map((data) => keyPress(data, keys).char)).toEqual(["A", ":", "A", ":"]);
  });

  it("types nothing for a ctrl- or alt-modified kitty or modifyOtherKeys sequence", () => {
    const keys = { matches: () => false };
    const sequences = [`${ESC}[120;5u`, `${ESC}[120;3u`, `${ESC}[27;5;120~`, `${ESC}[27;3;120~`];

    expect(sequences.map((data) => keyPress(data, keys).char)).toEqual(Array(4).fill(undefined));
  });

  it("names Shift+Backspace as Backspace through pi's keybindings", () => {
    const keys = new KeybindingsManager(TUI_KEYBINDINGS);

    expect(keyPress(`${ESC}[127;2u`, keys).name).toBe("backspace");
    expect(keyPress(`${ESC}[27;2;127~`, keys).name).toBe("backspace");
  });
});
