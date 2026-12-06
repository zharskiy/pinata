import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { it } from "vitest";
import {
  type QuestionInput,
  recordingQuestionnaire,
} from "../../../../extensions/questionnaire/tests/support/recording-questionnaire.ts";
import {
  ambiguousModelReply,
  wakeFor,
} from "../../../../extensions/subagents/tests/support/question-session.ts";
import {
  mainSessionPrompt,
  type RunAgentParams,
  type RunAgentReply,
  recordingTools,
} from "../../../../extensions/subagents/tests/support/routing-session.ts";
import { tempDir } from "../../../../extensions/subagents/tests/support/subagents-harness.ts";
import {
  evalRunCount,
  expectPassRate,
  gradeRun,
  gradeRuns,
  MAJORITY,
  type Rubric,
  type RunEvent,
  type RunRecord,
  repeatRuns,
  reportEval,
  reportRun,
} from "../../../framework/eval-runs/index.ts";
import {
  describeLive,
  openPiSession,
  PI_DEFAULT_TOOLS,
  runUsage,
  sessionEvents,
} from "../../../framework/pi/live/index.ts";
import { type QuestionCase, questionCases } from "./question-context-cases.ts";

type Outcome = { forms: QuestionInput[]; prose: string; record: RunRecord };

const PROMPT_MAX = 350;

const DESCRIPTION_MAX = 160;

const PROSE_MAX = 900;

const UNSEEN_POINTER =
  /\babove\b|\bas (?:mentioned|noted|shown|described)\b|\bthe agent's (?:question|findings)\b/i;

const replyFor = (entry: QuestionCase): RunAgentReply | undefined => {
  const ambiguous = entry.ambiguous;

  if (ambiguous === undefined) {
    return undefined;
  }

  return (_params, call) =>
    call === 1 ? ambiguousModelReply(ambiguous.agent, ambiguous.request, ambiguous.refs) : undefined;
};

const lastTurnProse = (events: RunEvent[]) => {
  const start = events.findLastIndex((event) => event.type === "message" && event.role !== "assistant");

  return events
    .slice(start + 1)
    .flatMap((event) => (event.type === "message" ? [event.text] : []))
    .join("\n\n");
};

const writeFiles = (cwd: string, files: Record<string, string>) => {
  Object.entries(files).forEach(([path, text]) => {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), text);
  });
};

const runOnce = async (entry: QuestionCase): Promise<Outcome> => {
  const root = tempDir("pi-questions-live-");
  const calls: RunAgentParams[] = [];
  const asked: QuestionInput[][] = [];
  const startedAt = Date.now();

  const session = await openPiSession({
    root,
    systemPrompt: mainSessionPrompt(),
    builtinTools: PI_DEFAULT_TOOLS,
    customTools: [...recordingTools(calls, replyFor(entry)), recordingQuestionnaire(asked)],
  });

  writeFiles(session.cwd, entry.files);

  try {
    await session.ask(entry.request);

    const askedBefore = asked.length;

    if (entry.blocked) {
      const description = calls[0]?.agents[0]?.description ?? "make web and mobile log out alike";

      await session.wake(
        wakeFor({ id: "a1-1", agent: entry.blocked.agent, description, result: entry.blocked.result }),
      );
    }

    const forms = entry.blocked ? asked.slice(askedBefore) : asked;
    const events = sessionEvents(session.session.messages);

    return {
      forms: forms.flat(),
      prose: lastTurnProse(events),
      record: {
        output: events.findLast((event) => event.type === "message")?.text ?? "",
        events,
        usage: runUsage(session.session),
        timings: { totalMs: Date.now() - startedAt },
        errors: [],
      },
    };
  } finally {
    session.close();
  }
};

const formText = (question: QuestionInput) =>
  [
    question.prompt,
    ...question.options.map((option) => [option.label, option.description ?? ""].join(": ")),
  ].join("\n");

const shownText = (outcome: Outcome) =>
  outcome.forms.length > 0 ? outcome.forms.map(formText).join("\n\n") : outcome.prose;

const asked = (outcome: Outcome) => outcome.forms.length > 0 || outcome.prose.includes("?");

const unnamed = (entry: QuestionCase, outcome: Outcome) =>
  entry.mustName.filter((pattern) => !pattern.test(shownText(outcome)));

const lengthProblems = (outcome: Outcome) => {
  if (outcome.forms.length === 0) {
    return outcome.prose.length > PROSE_MAX ? [`prose ${outcome.prose.length} chars > ${PROSE_MAX}`] : [];
  }

  const prompts = outcome.forms
    .filter((question) => question.prompt.length > PROMPT_MAX)
    .map((question) => `prompt ${question.prompt.length} chars > ${PROMPT_MAX}`);

  const descriptions = outcome.forms
    .flatMap((question) => question.options)
    .filter((option) => (option.description ?? "").length > DESCRIPTION_MAX)
    .map(
      (option) => `"${option.label}" description ${option.description?.length} chars > ${DESCRIPTION_MAX}`,
    );

  return [...prompts, ...descriptions];
};

const unexplainedRecommendations = (outcome: Outcome) =>
  outcome.forms
    .flatMap((question) => question.options)
    .filter((option) => option.label.trim().endsWith("(Recommended)") && !option.description?.trim())
    .map((option) => `"${option.label}"`);

const quoted = (outcome: Outcome) => JSON.stringify(shownText(outcome));

const rubricFor = (entry: QuestionCase): Rubric<Outcome> => [
  {
    name: "asked",
    passes: asked,
    explain: (outcome) => `no questionnaire call and no question in the reply: ${quoted(outcome)}`,
  },
  {
    name: "names the items",
    passes: (outcome) => unnamed(entry, outcome).length === 0,
    explain: (outcome) => `missing ${unnamed(entry, outcome).join(", ")} in ${quoted(outcome)}`,
  },
  {
    name: "says what raised it",
    passes: (outcome) => entry.raisedBy.test(shownText(outcome)),
    explain: (outcome) => `no match for ${entry.raisedBy} in ${quoted(outcome)}`,
  },
  {
    name: "no pointer to unseen text",
    passes: (outcome) => !UNSEEN_POINTER.test(shownText(outcome)),
    explain: (outcome) => `points at text the user has not seen: ${quoted(outcome)}`,
  },
  {
    name: "recommendation has a reason",
    passes: (outcome) => unexplainedRecommendations(outcome).length === 0,
    explain: (outcome) => `no description on ${unexplainedRecommendations(outcome).join(", ")}`,
  },
  {
    name: "concise",
    passes: (outcome) => lengthProblems(outcome).length === 0,
    explain: (outcome) => lengthProblems(outcome).join("; "),
  },
];

const caseName = (entry: QuestionCase) => `subagents/questions ${entry.name}`;

const reportedRun = async (entry: QuestionCase, index: number, total: number) => {
  const outcome = await runOnce(entry);

  reportRun(caseName(entry), total, gradeRun(index, outcome, rubricFor(entry), outcome.record));

  return outcome;
};

describeLive("eval self-contained questions", () => {
  it.each(questionCases)("questions: $name", async (entry) => {
    const runs = evalRunCount();
    const outcomes = await repeatRuns(runs, (index) => reportedRun(entry, index, runs));
    const result = gradeRuns(caseName(entry), outcomes, rubricFor(entry), (outcome) => outcome.record);

    reportEval(result);
    expectPassRate(result, MAJORITY);
  });
});
