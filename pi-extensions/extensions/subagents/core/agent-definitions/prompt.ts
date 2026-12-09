import { replaceLiteral } from "../../../../../shared/helpers/index.ts";
import type { AgentDefinition } from "../model/agent-record.ts";

export const knowledgeText = (template: string, server: string | undefined) =>
  server === undefined
    ? undefined
    : replaceLiteral(template, "{{server}}", `mcp__${server.replaceAll("-", "_")}`);

const reachesMcp = (definition: AgentDefinition) =>
  definition.mcp !== false && !(Array.isArray(definition.tools) && definition.tools.length === 0);

export const assemblePromptAppend = (
  basePrompt: string,
  definition: AgentDefinition,
  knowledge?: string,
): string[] => {
  const agentSection = [`# Agent: ${definition.name}`, definition.prompt]
    .filter((part) => part.trim().length > 0)
    .join("\n\n");

  return knowledge !== undefined && reachesMcp(definition)
    ? [basePrompt, agentSection, knowledge]
    : [basePrompt, agentSection];
};
