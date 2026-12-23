import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { AnyToolSpec, ToolResult } from "../../../../platform/pi-adapter/index.ts";
import { loadDefinitions } from "../../core/agent-definitions/loader.ts";
import { knowledgeText } from "../../core/agent-definitions/prompt.ts";
import { grantedSubagents } from "../../core/model/agent-record.ts";
import { defaultSettings } from "../../core/model/settings.ts";
import {
  describeRunAgent,
  messageAgentTool,
  type RunAgentParams,
  runAgentTool,
} from "../../core/run-agent/tools.ts";
import { PACKAGE_ROOT } from "./subagents-harness.ts";

export type { RunAgentParams } from "../../core/run-agent/tools.ts";

const prompt = (file: string) => readFileSync(join(PACKAGE_ROOT, "prompts", file), "utf8").trim();

export const mainSessionPrompt = () => prompt("main-session.md");

export const knowledgePrompt = (server: string) => knowledgeText(prompt("knowledge.md"), server) ?? "";

const runAgentDescription = () => {
  const settings = defaultSettings();
  const loaded = loadDefinitions(join(PACKAGE_ROOT, "agents")).definitions;
  const list = () => Array.from(loaded.values());
  const definitions = { get: (name: string) => loaded.get(name), list };
  const roster = list()
    .sort((left, right) => left.name.localeCompare(right.name))
    .map((agent) => ({
      ...agent,
      subagents: grantedSubagents(definitions, agent.name, 2, settings.maxDepth),
    }));

  return describeRunAgent(
    roster,
    {
      callerDepth: 1,
      maxDepth: settings.maxDepth,
      maxConcurrent: settings.maxConcurrent,
    },
    prompt("delegating.md"),
  );
};

const startedText = (params: RunAgentParams, batch: number) => {
  const list = params.agents
    .map((item, index) => `- a${batch}-${index + 1} (${item.agent}, model n/a)`)
    .join("\n");

  return `Started batch b${batch}:\n${list}\nYou will be woken once when all agents are done. End your turn now.`;
};

export type RunAgentReply = (params: RunAgentParams, call: number) => ToolResult | undefined;

export const recordingTools = (calls: RunAgentParams[], reply?: RunAgentReply): AnyToolSpec[] => {
  const runAgent = {
    ...runAgentTool({} as never, runAgentDescription()),
    execute: async (params: RunAgentParams) => {
      calls.push(params);

      return reply?.(params, calls.length) ?? { text: startedText(params, calls.length) };
    },
  };

  const messageAgent = {
    ...messageAgentTool({} as never),
    execute: async () => ({ text: "Message delivered." }),
  };

  return [runAgent, messageAgent] as AnyToolSpec[];
};
