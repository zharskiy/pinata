import { getCurrentSystemMessage, type SystemMessage } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ToolInfo } from "@earendil-works/pi-coding-agent";
import { toolSourceOf } from "../tools/tool-source.ts";
import type { ContextSection, ContextTool } from "../types/context.ts";
import type { PromptTool } from "../types/messages.ts";

export type PromptApi = Pick<ExtensionAPI, "getAllTools" | "getActiveTools">;

const PROMPT_SECTIONS: readonly string[] = ["project_context", "skills"];

const ON_DEMAND: readonly string[] = ["deferred", "codemode"];

const UNDECLARED: readonly string[] = ["hidden", ...ON_DEMAND];

const promptToolOf = (tool: {
  name: string;
  description?: string;
  parameters: PromptTool["parameters"];
}): PromptTool => ({
  name: tool.name,
  description: tool.description ?? "",
  parameters: tool.parameters,
});

const charsOf = (tool: PromptTool) => JSON.stringify(tool).length;

const sectionText = (prompt: string, name: string) =>
  new RegExp(`<${name}>\\n[\\s\\S]*?\\n</${name}>`).exec(prompt)?.[0];

const sectionsOfPrompt = (prompt: string): ContextSection[] => {
  const found = PROMPT_SECTIONS.map((name) => ({ name, text: sectionText(prompt, name) })).filter(
    (section): section is ContextSection => section.text !== undefined,
  );

  const rest = found.reduce((text, section) => text.replace(section.text, ""), prompt);

  return [...found, { name: "prompt", text: rest }];
};

const activeDeclarations = (pi: PromptApi, all: readonly ToolInfo[]) => {
  const active = new Set(pi.getActiveTools());

  return all.filter((tool) => active.has(tool.name) && !UNDECLARED.includes(tool.exposure)).map(promptToolOf);
};

const toolFacts = (declared: readonly PromptTool[], all: readonly ToolInfo[]): ContextTool[] => {
  const sources = new Map(all.map((tool) => [tool.name, tool.sourceInfo]));
  const names = new Set(declared.map((tool) => tool.name));

  const loaded = declared.map((tool) => ({
    name: tool.name,
    source: toolSourceOf(sources.get(tool.name)),
    onDemand: false,
    chars: charsOf(tool),
  }));

  const waiting = all
    .filter((tool) => !names.has(tool.name) && ON_DEMAND.includes(tool.exposure))
    .map((tool) => ({
      name: tool.name,
      source: toolSourceOf(tool.sourceInfo),
      onDemand: true,
      chars: charsOf(promptToolOf(tool)),
    }));

  return [...loaded, ...waiting];
};

const currentSystemMessage = (messages: readonly unknown[]) =>
  getCurrentSystemMessage(
    (messages as SystemMessage[])
      .filter((message) => message.role === "system")
      .map((message) => ({ ...message, content: message.content ?? "", timestamp: message.timestamp ?? 0 })),
  );

export const promptFacts = (pi: PromptApi, messages: readonly unknown[], prompt: () => string) => {
  const { sections = {}, toolsAdded = [] } = currentSystemMessage(messages) ?? {};
  const replayed = Object.keys(sections).length > 0 || toolsAdded.length > 0;
  const all = pi.getAllTools();

  if (!replayed) {
    return { sections: sectionsOfPrompt(prompt()), tools: toolFacts(activeDeclarations(pi, all), all) };
  }

  return {
    sections: Object.entries(sections).map(([name, text]) => ({ name, text: text ?? "" })),
    tools: toolFacts(toolsAdded.map(promptToolOf), all),
  };
};
