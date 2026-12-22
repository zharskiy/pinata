import { describe, expect, it } from "vitest";
import { BACK } from "../../../cli/prompt/types.ts";
import { KEY, pasted, pause, press, richPrompts } from "./fake-tty.ts";

const HOME = "/home/me";

const TREE: Record<string, string[]> = {
  [HOME]: ["Pictures", "Projects", "Public", ".config", "work"],
  [`${HOME}/Projects`]: ["app", "api"],
};

const readdir = (dir: string) => {
  const names = TREE[dir];

  if (names === undefined) {
    throw new Error("ENOENT");
  }

  return names;
};

const NAME = {
  title: "Name",
  home: HOME,
  readdir,
  collapsed: (value: string) => ({ title: "Name", text: value }),
};

const FOLDER = { ...NAME, title: "Add a folder", initial: "~/", enter: "add" };

describe("path", () => {
  it("pre-fills the initial value, places the cursor after it and submits on Enter", async () => {
    const { prompts, screen, input } = richPrompts();
    const reply = prompts.path({ ...NAME, initial: "box" });

    await pause();

    expect(screen.lines()).toEqual([
      "◆  Name",
      "│  › box",
      "│  tab completes · enter continue · esc back · ctrl-c cancel",
    ]);

    expect(screen.cursor()).toEqual({ row: 1, column: 8 });

    expect(screen.flags()).toEqual({ cursorHidden: false, paste: true });

    await press(input, KEY.enter);

    expect(await reply).toBe("box");

    expect(screen.lines()).toEqual(["◇  Name", "│  box", "│"]);

    expect(screen.flags()).toEqual({ cursorHidden: false, paste: false });
  });

  it("shows the validator's message after Enter and clears it on the next edit", async () => {
    const { prompts, screen, input } = richPrompts();
    const validate = (value: string) => (value === "~/" ? "Type the path of a folder." : undefined);
    const reply = prompts.path({ ...FOLDER, validate });

    await press(input, KEY.enter);

    expect(screen.lines()).toEqual([
      "◆  Add a folder",
      "│  › ~/",
      "│  ✖ Type the path of a folder.",
      "│  tab completes · enter add · esc back · ctrl-c cancel",
    ]);

    await press(input, "w");

    expect(screen.lines()).toEqual([
      "◆  Add a folder",
      "│  › ~/w",
      "│  tab completes · enter add · esc back · ctrl-c cancel",
    ]);

    await press(input, KEY.escape);

    expect(await reply).toBe(BACK);
  });

  it("inserts a one-line paste as one edit and strips control characters", async () => {
    const { prompts, input } = richPrompts();
    const reply = prompts.path({ ...NAME });

    await press(input, "a", pasted("b\x07c\td"), "e", KEY.enter);

    expect(await reply).toBe("abcde");
  });

  it("keeps only the first line of a paste and says so until the next edit", async () => {
    const { prompts, screen, input } = richPrompts();
    const reply = prompts.path({ ...NAME });

    await press(input, pasted("one\rtwo\r\nthree"));

    expect(screen.lines()).toContain("│  › one");

    expect(screen.lines()).toContain("│  ▲ Pasted text had several lines; only the first was kept.");

    await press(input, KEY.backspace);

    expect(screen.lines().join("\n")).not.toContain("Pasted text");

    await press(input, KEY.enter);

    expect(await reply).toBe("on");
  });

  it("unquotes a dragged path and turns backslash-space into a space", async () => {
    const { prompts, input } = richPrompts();
    const reply = prompts.path({ ...FOLDER, initial: "" });

    await press(
      input,
      pasted("'/Users/me/My Folder' "),
      KEY.ctrlU,
      pasted("/Users/me/My\\ Folder "),
      KEY.enter,
    );

    expect(await reply).toBe("/Users/me/My Folder");
  });

  it("deletes a whole path segment with ctrl-w in a path input", async () => {
    const { prompts, input } = richPrompts();
    const reply = prompts.path({ ...FOLDER, initial: "~/Projects/app" });

    await press(input, KEY.ctrlW, KEY.ctrlW, "x", KEY.enter);

    expect(await reply).toBe("~/x");
  });

  it("completes one match with a slash, a common prefix, and lists matches on a second Tab", async () => {
    const { prompts, screen, input } = richPrompts();
    const reply = prompts.path(FOLDER);

    await press(input, "w", KEY.tab);

    expect(screen.lines()).toContain("│  › ~/work/");

    await press(input, KEY.ctrlU, "~/P", KEY.tab);

    expect(screen.lines()).toContain("│  › ~/P");

    expect(screen.lines().join("\n")).not.toContain("~/Pictures/");

    await press(input, KEY.tab);

    expect(screen.lines()).toContain("│    ~/Pictures/   ~/Projects/   ~/Public/");

    await press(input, "r", KEY.tab);

    expect(screen.lines()).toContain("│  › ~/Projects/");

    expect(screen.lines().join("\n")).not.toContain("~/Pictures/");

    await press(input, KEY.tab, KEY.tab);

    expect(screen.lines()).toContain("│    ~/Projects/api/   ~/Projects/app/");

    await press(input, KEY.enter);

    expect(await reply).toBe("~/Projects/ap");
  });
});
