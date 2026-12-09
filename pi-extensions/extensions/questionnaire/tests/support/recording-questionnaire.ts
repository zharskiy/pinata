import type { AnyToolSpec } from "../../../../platform/pi-adapter/index.ts";
import { questionnaireDefinition } from "../../core/questionnaire.ts";
import {
  type Answer,
  normalizeQuestions,
  type QuestionInput,
  type QuestionnaireParams,
  questionInputs,
  resultText,
} from "../../core/questions.ts";

export type { QuestionInput } from "../../core/questions.ts";

const firstChoice = (question: ReturnType<typeof normalizeQuestions>[number]): Answer => {
  const option = question.options[0];

  return option
    ? { id: question.id, value: option.value, label: option.label, wasCustom: false, index: 1 }
    : { id: question.id, value: "yes", label: "yes", wasCustom: true };
};

export const recordingQuestionnaire = (asked: QuestionInput[][]): AnyToolSpec =>
  ({
    ...questionnaireDefinition,
    execute: async (params: QuestionnaireParams) => {
      const inputs = questionInputs(params);

      asked.push(inputs);

      const questions = normalizeQuestions(inputs);
      const details = { questions, answers: questions.map(firstChoice), cancelled: false };

      return { text: resultText(details), details };
    },
  }) as AnyToolSpec;
