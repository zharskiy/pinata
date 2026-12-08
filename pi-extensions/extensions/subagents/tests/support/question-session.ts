import type { ToolResult } from "../../../../platform/pi-adapter/index.ts";
import { resolutionError } from "../../core/run-agent/model-text.ts";
import { wakeMessage } from "../../core/run-agent/outbox.ts";
import { batchMessage } from "../../core/run-agent/result.ts";
import { agentRecord } from "./agent-records.ts";

export type FinishedAgent = { id: string; agent: string; description: string; result: string };

const INLINE_LIMIT = 8_000;

export const wakeFor = (finished: FinishedAgent) => {
  const record = agentRecord({
    id: finished.id,
    agent: finished.agent,
    description: finished.description,
    depth: 1,
    batchId: "b1",
    state: "done",
    endedAt: 94_000,
    turns: 6,
    toolCalls: 14,
    tokens: 41_000,
    cost: 0.12,
    resultText: finished.result,
    statusLine: true,
  });

  return wakeMessage([batchMessage("b1", [record], INLINE_LIMIT)]);
};

export const ambiguousModelReply = (agent: string, request: string, refs: string[]): ToolResult => {
  const candidates = refs.map((ref) => ({ ref, contextWindow: 200_000, cost: { input: 3, output: 15 } }));

  const problem = resolutionError(agent, { kind: "ambiguous", request, candidates });

  return { text: `${problem}\n\nNothing was started.`, isError: true };
};
