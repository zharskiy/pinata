import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { it } from "vitest";
import {
  knowledgePrompt,
  mainSessionPrompt,
  type RunAgentParams,
  recordingTools,
} from "../../../../extensions/subagents/tests/support/routing-session.ts";
import { tempDir } from "../../../../extensions/subagents/tests/support/subagents-harness.ts";
import {
  evalRunCount,
  expectPassRate,
  gradeRun,
  gradeRuns,
  type PassThreshold,
  type Rubric,
  type RunRecord,
  repeatRuns,
  reportEval,
  reportRun,
} from "../../../framework/eval-runs/index.ts";
import { fixtureMcpServerPath } from "../../../framework/index.ts";
import {
  describeLive,
  openPiSession,
  PI_DEFAULT_TOOLS,
  runUsage,
  sessionEvents,
} from "../../../framework/pi/live/index.ts";
import { KNOWLEDGE_ANSWER, KNOWLEDGE_SERVER, type KnowledgeCase, knowledgeCases } from "./knowledge-cases.ts";

type Outcome = { sequence: string[]; record: RunRecord };

type ToolResultEntry = { role?: string; toolName?: string; details?: { calls?: { name?: string }[] } };

const EVERY_RUN: PassThreshold = { atLeast: 1 };

const KNOWLEDGE_PREFIX = `mcp__${KNOWLEDGE_SERVER.replaceAll("-", "_")}__`;

const toolSequence = (messages: readonly unknown[]) =>
  (messages as ToolResultEntry[])
    .filter((message) => message.role === "toolResult")
    .flatMap((message) =>
      message.toolName === "codemode"
        ? (message.details?.calls ?? []).map((call) => call.name ?? "tool")
        : [message.toolName ?? "tool"],
    );

const knowledgeCalls = (outcome: Outcome) =>
  outcome.sequence.filter((name) => name.startsWith(KNOWLEDGE_PREFIX)).length;

const writeFiles = (cwd: string, files: Record<string, string>) => {
  Object.entries(files).forEach(([path, text]) => {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), text);
  });
};

const runOnce = async (entry: KnowledgeCase): Promise<Outcome> => {
  const root = tempDir("pi-knowledge-live-");
  const calls: RunAgentParams[] = [];
  const startedAt = Date.now();

  const session = await openPiSession({
    root,
    systemPrompt: `${mainSessionPrompt()}\n\n${knowledgePrompt(KNOWLEDGE_SERVER)}`,
    builtinTools: PI_DEFAULT_TOOLS,
    customTools: recordingTools(calls),
    mcpServers: {
      [KNOWLEDGE_SERVER]: {
        command: process.execPath,
        args: [fixtureMcpServerPath, KNOWLEDGE_ANSWER, "Searches the company knowledge base for a query."],
        description: "The company's internal knowledge base.",
      },
    },
  });

  writeFiles(session.cwd, entry.files);

  try {
    await session.ask(entry.request);

    const events = sessionEvents(session.session.messages);

    return {
      sequence: toolSequence(session.session.messages),
      record: {
        output: events.findLast((event) => event.type === "message")?.text ?? "",
        events,
        usage: runUsage(session.session),
        timings: { totalMs: Date.now() - startedAt },
        errors: [],
      },
    };
  } finally {
    await session.close();
  }
};

const rubricFor = (entry: KnowledgeCase): Rubric<Outcome> => [
  {
    name: "knowledge calls",
    passes: (outcome) =>
      knowledgeCalls(outcome) >= entry.calls.min && knowledgeCalls(outcome) <= entry.calls.max,
    explain: (outcome) =>
      `${knowledgeCalls(outcome)} knowledge calls, expected ${entry.calls.min} to ${entry.calls.max}; tools [${outcome.sequence.join(", ")}]`,
  },
];

const caseName = (entry: KnowledgeCase) => `subagents/knowledge ${entry.name}`;

const reportedRun = async (entry: KnowledgeCase, index: number, total: number) => {
  const outcome = await runOnce(entry);

  reportRun(caseName(entry), total, gradeRun(index, outcome, rubricFor(entry), outcome.record));

  return outcome;
};

describeLive("eval company knowledge", () => {
  it.each(knowledgeCases)("knowledge: $name", async (entry) => {
    const runs = evalRunCount();
    const outcomes = await repeatRuns(runs, (index) => reportedRun(entry, index, runs));
    const result = gradeRuns(caseName(entry), outcomes, rubricFor(entry), (outcome) => outcome.record);

    reportEval(result);
    expectPassRate(result, EVERY_RUN);
  });
});
