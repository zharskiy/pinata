import { describe, expect, it } from "vitest";
import { BACK, Cancelled } from "../../../cli/prompt/types.ts";
import { KEY, outcome, pause, press, richPrompts } from "./fake-tty.ts";

const CHOICES = [
  { value: "apply", label: "Apply" },
  { value: "folders", label: "Change project folders" },
  { value: "vm", label: "Change VM size" },
  { value: "cancel", label: "Cancel" },
];

const HUB = {
  title: "Review",
  detail: ["When you apply:", "  • create the config file"],
  choices: CHOICES,
  escape: "cancel",
  collapsed: (value: string) => ({
    title: "Review",
    text: CHOICES.find((choice) => choice.value === value)?.label ?? "",
  }),
};

describe("select", () => {
  it("draws the frame with the detail, the pointer on the first item and the key hints", async () => {
    const { prompts, screen, input } = richPrompts();
    const reply = prompts.select(HUB);

    await pause();

    expect(screen.lines()).toEqual([
      "◆  Review",
      "│  When you apply:",
      "│    • create the config file",
      "│",
      "│  › Apply",
      "│    Change project folders",
      "│    Change VM size",
      "│    Cancel",
      "│",
      "│  ↑↓ move · enter choose · esc/ctrl-c cancel",
    ]);

    await press(input, KEY.enter);

    expect(await reply).toBe("apply");
  });

  it("moves with the arrows and ctrl-p/ctrl-n, wraps at both ends, and jumps with Home and End", async () => {
    const { prompts, input } = richPrompts();
    const reply = prompts.select(HUB);

    await press(input, KEY.up, KEY.up, KEY.ctrlN, KEY.ctrlP, KEY.home, KEY.down, KEY.end, KEY.down, KEY.down);

    await press(input, KEY.enter);

    expect(await reply).toBe("folders");
  });

  it("starts on the initial value and collapses to the chosen label", async () => {
    const { prompts, screen, input } = richPrompts();
    const reply = prompts.select({ ...HUB, initial: "vm" });

    await press(input, KEY.enter);

    expect(await reply).toBe("vm");

    expect(screen.lines()).toEqual(["◇  Review", "│  Change VM size", "│"]);
  });

  it("returns BACK on Esc and leaves no frame behind", async () => {
    const { prompts, screen, input } = richPrompts();
    const reply = prompts.select(HUB);

    await press(input, KEY.escape);

    expect(await reply).toBe(BACK);

    expect(screen.lines()).toEqual([]);
  });

  it("rejects with Cancelled interrupt on ctrl-c, and with end on ctrl-d and on input end", async () => {
    const interrupted = richPrompts();
    const first = outcome(interrupted.prompts.select(HUB));

    await press(interrupted.input, KEY.ctrlC);

    expect((await first).error).toEqual(new Cancelled("interrupt"));

    const ended = richPrompts();
    const second = outcome(ended.prompts.select(HUB));

    await press(ended.input, KEY.ctrlD);

    expect((await second).error).toMatchObject({ cause: "end" });

    const closed = richPrompts();
    const third = outcome(closed.prompts.select(HUB));

    closed.input.end();

    expect((await third).error).toMatchObject({ cause: "end" });
  });

  it("never draws a live frame taller than the screen, and keeps the pointer in it", async () => {
    const { prompts, screen, input } = richPrompts({ rows: 10 });
    const detail = Array.from({ length: 20 }, (_, index) => `detail line ${index + 1}`);
    const choices = ["a", "b", "c", "d"].map((value) => ({ value, label: `item ${value}` }));
    const reply = prompts.select({ collapsed: () => undefined, title: "Pick", detail, choices });

    await pause();

    expect(screen.lines()).toHaveLength(9);
    expect(screen.lines()[0]).toBe("◆  Pick");
    expect(screen.lines()).toContain("│  › item a");

    await press(input, KEY.down, KEY.down);

    expect(screen.lines()).toHaveLength(9);
    expect(screen.lines()).toContain("│  › item c");

    await press(input, KEY.enter);

    expect(await reply).toBe("c");
  });

  it("escapes control characters in labels so a crafted name cannot move the cursor", async () => {
    const { prompts, screen, input } = richPrompts();
    const reply = prompts.select({
      collapsed: () => undefined,
      title: "Pick",
      choices: [{ value: 1, label: "evil\x1b[2Jname" }],
    });

    await pause();

    expect(screen.lines()).toContain("│  › evil\\u001B[2Jname");

    await press(input, KEY.enter);

    expect(await reply).toBe(1);
  });
});
