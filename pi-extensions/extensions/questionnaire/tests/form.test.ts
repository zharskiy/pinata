import { describe, expect, it } from "vitest";
import type { KeyPress } from "../../../platform/pi-adapter/index.ts";
import { char, key, plainTheme } from "../../../test/framework/index.ts";
import { type FormOutcome, type FormState, initialForm, pressKey } from "../ui/form.ts";
import { renderForm } from "../ui/render.ts";
import { PRIORITY, questions, SCOPE } from "./support/questions.ts";

const NOTES = {
  id: "notes",
  label: "Notes",
  prompt: "Anything else?",
  options: [{ value: "none", label: "None" }],
};

const press = (state: FormState, ...keys: KeyPress[]) =>
  keys.reduce<FormOutcome>((outcome, next) => pressKey(outcome.state, next), { state });

const lines = (state: FormState) => renderForm(state, plainTheme, 80, ["[input]"]);

const pointer = (state: FormState) => lines(state).find((line) => line.startsWith(" ›"));

describe("single question", () => {
  it("submits at once on Enter, with the option number", () => {
    const outcome = press(initialForm(questions(SCOPE)), key("down"), key("enter"));

    expect(outcome.done).toBe("submit");
    expect(outcome.state.answers).toEqual([
      { id: "scope", value: "backend", label: "Backend only", wasCustom: false, index: 2 },
    ]);
  });

  it("ignores Enter until answers are armed, but still moves the selection", () => {
    const moved = pressKey(initialForm(questions(SCOPE)), key("down"), { armed: false }).state;

    expect(pointer(moved)).toBe(" › 2. Backend only");

    const early = pressKey(moved, key("enter"), { armed: false });

    expect([early.done, early.state.answers]).toEqual([undefined, []]);
    expect(pressKey(moved, key("enter")).state.answers[0]?.value).toBe("backend");
  });
});

describe("several questions", () => {
  const form = () => initialForm(questions(SCOPE, PRIORITY, NOTES));

  it("submits from the Submit tab only when every question is answered", () => {
    const partial = press(form(), char("1"), key("tab"), key("tab")).state;

    expect(lines(partial)).toContain(" Unanswered: Priority, Notes");
    expect(pressKey(partial, key("enter")).done).toBeUndefined();
    expect(pressKey(partial, char("1")).state.answers).toEqual(partial.answers);

    const complete = press(form(), char("1"), char("1"), char("1"));

    expect(complete.done).toBeUndefined();
    expect(pressKey(complete.state, key("enter")).done).toBe("submit");
  });

  it("changes an answer without duplicating it", () => {
    const changed = press(form(), char("1"), key("backTab"), char("2")).state;

    expect(changed.answers).toEqual([
      { id: "scope", value: "backend", label: "Backend only", wasCustom: false, index: 2 },
    ]);
  });
});
