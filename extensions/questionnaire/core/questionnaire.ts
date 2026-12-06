import type { Host, RunMode, ToolSpec } from "../../../platform/pi-adapter/index.ts";
import { AWAITING_INPUT_CHANNEL } from "../../../platform/shared/index.ts";
import {
  errorResult,
  normalizeQuestions,
  type QuestionnaireDetails,
  type QuestionnaireParams,
  questionInputs,
  questionsError,
} from "./questions.ts";

export const NAMESPACE = "pi-questionnaire";

const DESCRIPTION = [
  "Ask the user a batch of mutually independent multiple-choice questions in one interactive form. Each question also accepts a typed answer unless allowOther is false, and the user may cancel. Interactive sessions only: it errors in non-interactive runs.",
  "Use it only when you are blocked on a decision that is genuinely the user's to make: one you cannot resolve from the request, the code, or sensible defaults. When a choice has a conventional default or the code can settle it, pick it, say so in your reply, and proceed.",
  "The user sees only the form: not your reasoning, not what tools or agents returned, and possibly not the text you wrote earlier in this turn. Make each question stand on its own: say in a clause what you found that raises it, and name the files, settings or behaviour you are asking about in the question itself. Keep it to one or two sentences; what each choice leads to goes in the option descriptions.",
].join("\n\n");

const PROMPT_SNIPPET = "Ask a batch of independent multiple-choice questions in one form";

const PROMPT_GUIDELINES = [
  "Use questionnaire for user decisions (concrete options; prefer over prose).",
  "Batch independent questions in one call; defer dependent questions to a later call.",
  "On cancel or non-interactive results, pick a sensible default or stop.",
  "The user sees neither your reasoning nor what tools and agents returned: any question to the user, in questionnaire or in prose, names what it is about and what raised it, in one or two sentences.",
];

const NOT_INTERACTIVE =
  "Error: questionnaire needs the interactive terminal; pick a sensible default or ask in prose.";

const PARAMETERS = {
  type: "object",
  properties: {
    questions: {
      type: "array",
      description:
        "One batch of mutually independent questions. Include every independent question you need now; omit any whose wording or options would change based on another answer in this batch.",
      items: {
        type: "object",
        properties: {
          id: { type: "string", description: "Unique identifier for this question" },
          label: {
            type: "string",
            description: "Short contextual label for tab bar, e.g. 'Scope', 'Priority' (defaults to Q1, Q2)",
          },
          prompt: {
            type: "string",
            description:
              'The complete question, readable on its own: what raised it and the exact items it is about, ending with a question mark. One or two sentences. Example: "`auth/session.ts` and `auth/token.ts` both refresh the token; which one should keep doing it?"',
          },
          options: {
            type: "array",
            description:
              "Available options to choose from: distinct choices. Add no 'other' option; the form already takes a typed answer unless allowOther is false.",
            items: {
              type: "object",
              properties: {
                value: { type: "string", description: "The value returned when selected" },
                label: {
                  type: "string",
                  description:
                    'Display label for the option: the choice itself in 1-5 words. Only when you have a reason to recommend one, put it first, end its label with "(Recommended)" and give the reason in its description.',
                },
                description: {
                  type: "string",
                  description:
                    "One short line on what choosing this leads to: the consequence or trade-off the label does not show. Omit only when the label says it all.",
                },
              },
              required: ["value", "label"],
              additionalProperties: false,
            },
          },
          allowOther: { type: "boolean", description: "Allow 'Type something' option (default: true)" },
        },
        required: ["id", "prompt", "options"],
        additionalProperties: false,
      },
    },
  },
  required: ["questions"],
  additionalProperties: false,
};

type ToolDefinition = Pick<
  ToolSpec<QuestionnaireParams, QuestionnaireDetails>,
  | "name"
  | "label"
  | "description"
  | "promptSnippet"
  | "promptGuidelines"
  | "parameters"
  | "executionMode"
  | "modelOnly"
>;

export const questionnaireDefinition: ToolDefinition = {
  name: "questionnaire",
  label: "Questionnaire",
  description: DESCRIPTION,
  promptSnippet: PROMPT_SNIPPET,
  promptGuidelines: PROMPT_GUIDELINES,
  parameters: PARAMETERS,
  executionMode: "sequential",
  modelOnly: true,
};

export const checkCall = (params: QuestionnaireParams, mode: () => RunMode) => {
  const questions = normalizeQuestions(questionInputs(params));

  if (mode() !== "tui") {
    return { questions, failure: errorResult(NOT_INTERACTIVE, questions) };
  }

  const invalid = questionsError(questions);

  return { questions, failure: invalid ? errorResult(invalid, questions) : undefined };
};

export const awaitingInput = (host: Host) => (waiting: boolean) =>
  host.publish(AWAITING_INPUT_CHANNEL, {
    source: NAMESPACE,
    waiting,
    title: "questionnaire",
  });
