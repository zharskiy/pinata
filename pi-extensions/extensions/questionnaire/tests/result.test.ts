import { describe, expect, it } from "vitest";
import { type QuestionnaireDetails, questionsError, resultText } from "../core/questions.ts";
import { PRIORITY, questions, SCOPE } from "./support/questions.ts";

const cancelled: QuestionnaireDetails = {
  questions: questions(SCOPE, PRIORITY),
  answers: [{ id: "scope", value: "backend", label: "Backend only", wasCustom: false, index: 2 }],
  cancelled: true,
};

describe("questionsError", () => {
  it("rejects an empty batch, duplicate ids and unanswerable questions", () => {
    expect(questionsError([])).toBe("Error: No questions provided");
    expect(questionsError(questions(SCOPE, SCOPE))).toContain('duplicate question id "scope"');
    expect(questionsError(questions({ ...PRIORITY, options: [] }))).toContain(
      'question "priority" has no options',
    );
    expect(questionsError(questions({ ...SCOPE, options: [] }))).toBeUndefined();
    expect(questionsError(questions(SCOPE, PRIORITY))).toBeUndefined();
  });
});

describe("resultText", () => {
  it("reports a cancel with the answers given so far and a fallback instruction", () => {
    expect(resultText(cancelled)).toBe(
      [
        "User cancelled the questionnaire",
        "Answered before cancelling:",
        "Scope (scope): selected 2. Backend only [value: backend]",
        "Pick a sensible default for anything unanswered, or stop.",
      ].join("\n"),
    );
    expect(resultText({ ...cancelled, answers: [] })).toBe(
      ["User cancelled the questionnaire", "Pick a sensible default for anything unanswered, or stop."].join(
        "\n",
      ),
    );
  });
});
