import { describe, expect, it } from "vitest";
import { plainTheme } from "../../../test/framework/index.ts";
import { initialForm } from "../ui/form.ts";
import { renderForm } from "../ui/render.ts";
import { questions, SCOPE } from "./support/questions.ts";

const rule = (width: number) => "─".repeat(width);

describe("renderForm", () => {
  it("draws a single question without a tab bar, with the pointer on the selection", () => {
    expect(renderForm(initialForm(questions(SCOPE)), plainTheme, 60)).toEqual([
      rule(60),
      " Which part should change?",
      "",
      " › 1. Frontend only",
      "   2. Backend only",
      "      Keep the UI as it is",
      "   3. Type something.",
      "",
      " ↑↓ to select · 1-9 to pick · enter to submit",
      " esc to cancel",
      rule(60),
    ]);
  });
});
