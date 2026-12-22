import { describe, expect, it } from "vitest";
import { char, key } from "../../../../../test/framework/index.ts";
import { typed as pressed } from "../../../../../test/framework/pi/index.ts";
import { initialSetup, setupChanges } from "../../../ui/agent-setup/form.ts";
import { context, PATHS, press, proposedContext, render } from "../../support/setup-context.ts";

const toSkills = [key("down"), key("down"), key("enter")];

const skillRows = (lines: string[]) => lines.filter((line) => line.includes("[x]") || line.includes("[ ]"));

const typed = (text: string) => [...text].map((letter) => char(letter));

const pickerTitle = (lines: string[]) => lines.find((line) => / {2}\/ /.test(line));

describe("agent setup form", () => {
  it("applies the previous settings with Enter, then the suggested ones, and edits either afterwards", () => {
    const ctx = proposedContext();
    const previous = press(ctx, initialSetup(ctx), key("down"), key("down"), key("down"), key("enter"));

    expect(render(ctx, previous.state)).toContain(
      " Tools: all; fixed per agent; /agents create makes your own",
    );
    expect(setupChanges(ctx, previous.state)).toEqual([]);
    expect(render(ctx, previous.state)).toContain(" › Previous  all · acme/big · high (in use)");
    expect(render(ctx, previous.state)).toContain("   Suggested search, docs · acme/big · high");

    const suggested = press(ctx, previous.state, key("down"), key("enter"));

    expect(render(ctx, suggested.state)).toEqual(
      expect.arrayContaining([
        "   Model     acme/big",
        "   Thinking  high",
        "   Skills    search, docs (changed)",
      ]),
    );
    expect(setupChanges(ctx, suggested.state)).toEqual([
      { name: "lead", patch: { skills: ["search", "docs"] } },
    ]);
    expect(render(ctx, suggested.state)).toContain(" › Suggested search, docs · acme/big · high (in use)");

    const edited = press(
      ctx,
      suggested.state,
      key("home"),
      key("down"),
      key("enter"),
      key("home"),
      key("enter"),
    );

    expect(setupChanges(ctx, edited.state)).toEqual([
      { name: "lead", patch: { thinking: "off", skills: ["search", "docs"] } },
    ]);
    expect(render(ctx, edited.state).some((line) => line.includes("(in use)"))).toBe(false);

    const restored = press(ctx, edited.state, key("end"), key("up"), key("enter"));

    expect(setupChanges(ctx, restored.state)).toEqual([]);
  });

  it("narrows the skills by typing, hides the all row and clears with Backspace, then Escape", () => {
    const ctx = proposedContext();
    const opened = press(ctx, initialSetup(ctx), ...toSkills);
    const narrowed = press(ctx, opened.state, ...typed("SE"));

    expect(skillRows(render(ctx, narrowed.state))).toEqual([" › [x] search"]);

    const widened = press(ctx, narrowed.state, key("backspace"));

    expect(skillRows(render(ctx, widened.state))).toEqual([" › [x] search", "   [x] docs  Writes docs"]);

    const cleared = press(ctx, widened.state, key("escape"));

    expect(pickerTitle(render(ctx, cleared.state))).toBe(" Skills  / type to filter");
    expect(skillRows(render(ctx, cleared.state))).toHaveLength(4);
    expect(pickerTitle(render(ctx, press(ctx, cleared.state, key("escape")).state))).toBeUndefined();
  });

  it("types a Cyrillic letter into the filter as it is", () => {
    const ctx = context();
    const { state } = press(ctx, initialSetup(ctx), ...toSkills, pressed("ч"), pressed("ф"));

    expect(pickerTitle(render(ctx, state))?.trimEnd()).toMatch(/^ Skills {2}\/ чф▏/);
  });

  it("keeps hidden checked skills and confirms in the order shown without a filter", () => {
    const ctx = proposedContext();
    const { state } = press(ctx, initialSetup(ctx), ...toSkills, ...typed("li"), key("space"), key("enter"));

    expect(setupChanges(ctx, state)).toEqual([
      { name: "lead", patch: { skills: ["search", "docs", "lint"] } },
    ]);
  });

  it("filters the models and picks only a visible one", () => {
    const ctx = context();
    const opened = press(ctx, initialSetup(ctx), key("enter"), ...typed("small"));

    expect(setupChanges(ctx, press(ctx, opened.state, key("enter")).state)).toEqual([
      { name: "lead", patch: { model: "acme/small", thinking: undefined } },
    ]);

    const missing = press(ctx, opened.state, ...typed("zzq"), key("enter"));

    expect(pickerTitle(render(ctx, missing.state))).toMatch(
      /^ Model \(models with credentials\) {2}\/ smallzzq▏/,
    );
    expect(setupChanges(ctx, missing.state)).toEqual([]);
  });

  it("drops a thinking level the newly chosen model does not accept and keeps one it does", () => {
    const ctx = context();
    const small = press(ctx, initialSetup(ctx), key("enter"), key("end"), key("enter"));

    expect(render(ctx, small.state)).toEqual(
      expect.arrayContaining([" › Model     acme/small (changed)", "   Thinking  default (changed)"]),
    );
    expect(setupChanges(ctx, small.state)).toEqual([
      { name: "lead", patch: { model: "acme/small", thinking: undefined } },
    ]);

    const inherit = press(ctx, initialSetup(ctx), key("enter"), key("home"), key("enter"));

    expect(render(ctx, inherit.state)).toContain("   Thinking  high");
    expect(setupChanges(ctx, inherit.state)).toEqual([{ name: "lead", patch: { model: "inherit" } }]);
  });

  it("opens all with its row ticked, and ticking a skill or all clears the other", () => {
    const ctx = context();
    const opened = press(ctx, initialSetup(ctx), ...toSkills);

    expect(skillRows(render(ctx, opened.state))).toEqual([
      " › [x] all  every skill of the agent's caller",
      "   [ ] docs  Writes docs",
      "   [ ] search",
    ]);
    expect(setupChanges(ctx, press(ctx, opened.state, key("enter")).state)).toEqual([]);

    const docs = press(ctx, opened.state, key("down"), key("space"));

    expect(skillRows(render(ctx, docs.state))).toEqual([
      "   [ ] all  every skill of the agent's caller",
      " › [x] docs  Writes docs",
      "   [ ] search",
    ]);
    expect(setupChanges(ctx, press(ctx, docs.state, key("enter")).state)).toEqual([
      { name: "lead", patch: { skills: ["docs"] } },
    ]);

    const back = press(ctx, docs.state, key("up"), key("space"));

    expect(skillRows(render(ctx, back.state))).toEqual([
      " › [x] all  every skill of the agent's caller",
      "   [ ] docs  Writes docs",
      "   [ ] search",
    ]);
    expect(setupChanges(ctx, press(ctx, back.state, key("enter")).state)).toEqual([]);
    expect(setupChanges(ctx, press(ctx, opened.state, key("space"), key("enter")).state)).toEqual([
      { name: "lead", patch: { skills: [] } },
    ]);
  });

  it("opens a list grant with the all row unticked and confirms the ticked skills", () => {
    const ctx = context();
    const opened = press(ctx, initialSetup(ctx), key("tab"), ...toSkills);

    expect(skillRows(render(ctx, opened.state))).toEqual([
      " › [ ] all  every skill of the agent's caller",
      "   [x] docs  Writes docs",
      "   [ ] search",
    ]);
    expect(setupChanges(ctx, press(ctx, opened.state, key("space"), key("enter")).state)).toEqual([
      { name: "helper", patch: { skills: "all" } },
    ]);
  });

  it("never changes a chore's skills: the cursor skips the fixed Skills row and offers only Previous", () => {
    const ctx = context();
    const thinking = press(ctx, initialSetup(ctx), key("tab"), key("tab"), key("down"));
    const chore = press(ctx, thinking.state, key("down"), key("down"));

    expect(pickerTitle(render(ctx, press(ctx, thinking.state, key("enter")).state))).toBe(
      " Thinking level  / type to filter",
    );
    expect(render(ctx, chore.state)).toContain("   Skills    none · fixed for chores");
    expect(render(ctx, chore.state)).toContain(" › Previous  gone/old · default (in use)");
    expect(render(ctx, chore.state).some((line) => line.includes("Suggested"))).toBe(false);
    expect(pickerTitle(render(ctx, press(ctx, chore.state, key("enter")).state))).toBeUndefined();
    expect(setupChanges(ctx, chore.state)).toEqual([]);
  });

  it("shows the changes and both files on the submit tab and saves with Enter", () => {
    const ctx = context();
    const { state } = press(
      ctx,
      initialSetup(ctx),
      key("tab"),
      key("tab"),
      key("down"),
      key("enter"),
      key("end"),
    );
    const changed = press(ctx, state, key("enter"), key("tab"));
    const lines = render(ctx, changed.state);

    expect(lines).toContain(" chore: thinking max (was default)");
    expect(lines).toContain(` › 1. This project  ${PATHS.project}`);
    expect(lines).toContain(`   2. User  ${PATHS.user}`);
    expect(press(ctx, changed.state, key("enter")).done).toBe("save");
  });
});
