import { describe, expect, it } from "vitest";
import { BACK, Cancelled } from "../../../cli/prompt/types.ts";
import { KEY, outcome, pause, plainPrompts, press, richPrompts } from "./fake-tty.ts";

const CHOICES = [
  { value: "claude", label: "Claude Code" },
  { value: "cursor", label: "Cursor" },
  { value: "codex", label: "Codex" },
  { value: "nothing", label: "Nothing" },
];

const SOURCES = {
  title: "Import MCP servers from",
  choices: CHOICES,
  initial: ["claude", "cursor", "codex"],
  alone: "nothing",
  escape: "cancel",
  collapsed: (values: string[]) => ({ title: "Import MCP servers from", text: values.join(", ") }),
};

const answer = async (input: ReturnType<typeof plainPrompts>["input"], line: string) => {
  await pause();

  await press(input, `${line}\r`);

  await pause();
};

describe("checklist", () => {
  it("draws a box per row, ticked for the initial values, and keeps them on Enter", async () => {
    const { prompts, screen, input } = richPrompts();
    const reply = prompts.checklist(SOURCES);

    await pause();

    expect(screen.lines()).toEqual([
      "◆  Import MCP servers from",
      "│  › ◼ Claude Code",
      "│    ◼ Cursor",
      "│    ◼ Codex",
      "│    ◻ Nothing",
      "│  ↑↓ move · space ticks · enter confirm · esc/ctrl-c cancel",
    ]);

    await press(input, KEY.enter);

    expect(await reply).toEqual(["claude", "cursor", "codex"]);
    expect(screen.lines()).toEqual(["◇  Import MCP servers from", "│  claude, cursor, codex", "│"]);
  });

  it("unticks with space and returns the ticked values in list order", async () => {
    const { prompts, input } = richPrompts();
    const reply = prompts.checklist({ ...SOURCES, initial: ["codex"] });

    await press(input, KEY.space, KEY.down, KEY.down, KEY.space, KEY.up, KEY.space, KEY.enter);

    expect(await reply).toEqual(["claude", "cursor"]);
  });

  it("clears the others when the lone value is ticked, and clears it when another is", async () => {
    const { prompts, screen, input } = richPrompts();
    const reply = prompts.checklist(SOURCES);

    await press(input, KEY.end, KEY.space);

    expect(screen.lines().slice(1, 5)).toEqual([
      "│    ◻ Claude Code",
      "│    ◻ Cursor",
      "│    ◻ Codex",
      "│  › ◼ Nothing",
    ]);

    await press(input, KEY.home, KEY.space, KEY.enter);

    expect(await reply).toEqual(["claude"]);
  });

  it("confirms an empty list when nothing is ticked", async () => {
    const { prompts, input } = richPrompts();
    const reply = prompts.checklist({ ...SOURCES, initial: ["claude"] });

    await press(input, KEY.space, KEY.enter);

    expect(await reply).toEqual([]);
  });

  it("draws ASCII boxes without Unicode", async () => {
    const { prompts, screen, input } = richPrompts({ env: { LANG: "C" } });
    const reply = prompts.checklist(SOURCES);

    await pause();

    expect(screen.lines().slice(1, 5)).toEqual([
      "|  > [x] Claude Code",
      "|    [x] Cursor",
      "|    [x] Codex",
      "|    [ ] Nothing",
    ]);

    await press(input, KEY.enter);

    await reply;
  });

  it("goes back on Esc and is cancelled by ctrl-c", async () => {
    const first = richPrompts();
    const back = first.prompts.checklist(SOURCES);

    await press(first.input, KEY.escape);

    expect(await back).toBe(BACK);

    const second = richPrompts();
    const interrupted = outcome(second.prompts.checklist(SOURCES));

    await press(second.input, KEY.ctrlC);

    const { error } = await interrupted;

    expect(error).toBeInstanceOf(Cancelled);
    expect((error as Cancelled).cause).toBe("interrupt");
  });
});

describe("plain checklist", () => {
  it("numbers the rows with their boxes, takes the initial values on Enter", async () => {
    const { prompts, screen, input } = plainPrompts();
    const reply = prompts.checklist(SOURCES);

    await answer(input, "");

    expect(await reply).toEqual(["claude", "cursor", "codex"]);
    expect(screen.lines()).toEqual([
      "Import MCP servers from",
      "  1) [x] Claude Code",
      "  2) [x] Cursor",
      "  3) [x] Codex",
      "  4) [ ] Nothing",
      "Choose numbers [1 2 3]:",
      "Import MCP servers from: claude, cursor, codex",
    ]);
  });

  it("takes numbers separated by spaces or commas, in list order", async () => {
    const { prompts, input } = plainPrompts();
    const reply = prompts.checklist(SOURCES);

    await answer(input, "3, 1");

    expect(await reply).toEqual(["claude", "codex"]);
  });

  it("re-asks for a number out of range and for the lone value with others", async () => {
    const { prompts, screen, input } = plainPrompts();
    const reply = prompts.checklist({ ...SOURCES, initial: [] });

    await answer(input, "5");

    await answer(input, "1 4");

    await answer(input, "4");

    expect(await reply).toEqual(["nothing"]);
    expect(screen.lines().slice(5, 10)).toEqual([
      "Choose numbers [none]: 5",
      "Error: Type numbers from 1 to 4, separated by spaces.",
      "Choose numbers [none]: 1 4",
      "Error: Choose Nothing on its own.",
      "Choose numbers [none]: 4",
    ]);
  });

  it("re-asks for an answer of separators only", async () => {
    const { prompts, screen, input } = plainPrompts();
    const reply = prompts.checklist({ ...SOURCES, initial: [] });

    await answer(input, ",");

    await answer(input, ", ,");

    await answer(input, "4");

    expect(await reply).toEqual(["nothing"]);
    expect(screen.lines().slice(5, 10)).toEqual([
      "Choose numbers [none]: ,",
      "Error: Type numbers from 1 to 4, separated by spaces.",
      "Choose numbers [none]: , ,",
      "Error: Type numbers from 1 to 4, separated by spaces.",
      "Choose numbers [none]: 4",
    ]);
  });
});
