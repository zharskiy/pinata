import { describe, expect, it } from "vitest";
import type { ToolRender, ToolRenderState } from "../../../platform/pi-adapter/index.ts";
import { plainTheme } from "../../../test/framework/index.ts";
import { type QuestionnaireDetails, resultText } from "../core/questions.ts";
import { callText } from "../ui/summary.ts";
import { PRIORITY, questions, SCOPE } from "./support/questions.ts";

const state = (patch: Partial<ToolRenderState> = {}): ToolRenderState => ({
  aborted: false,
  expanded: false,
  isPartial: false,
  isError: false,
  args: {},
  invalidate: () => {},
  ...patch,
});

const drawn = (render: ToolRender, width = 80) => (typeof render === "function" ? render(width) : render);

describe("rendering", () => {
  it("marks a cancelled questionnaire as stopped", () => {
    const details: QuestionnaireDetails = {
      questions: questions(SCOPE, PRIORITY),
      answers: [{ id: "scope", value: "backend", label: "Backend only", wasCustom: false, index: 2 }],
      cancelled: true,
    };
    const cancelled = state({ result: { text: resultText(details), details } });

    expect(drawn(callText({ questions: [SCOPE, PRIORITY] }, plainTheme, cancelled))).toBe(
      "⊘ questionnaire · cancelled",
    );
  });
});
