import { join } from "node:path";
import { reportSettingsErrors } from "../../../../platform/extension-manager/index.ts";
import { loadDefinitions } from "../../core/agent-definitions/loader.ts";
import { assemblePromptAppend, knowledgeText } from "../../core/agent-definitions/prompt.ts";
import type { AgentDefinitions } from "../../core/model/agent-record.ts";
import { resolutionProblem } from "../../core/model/model-resolution.ts";
import { NAMESPACE, readPrompt } from "../../core/model/paths.ts";
import type { Plugin } from "../../core/model/plugin.ts";
import { reloadSettings } from "../../core/model/settings.ts";

export const agentDefinitionsPlugin: Plugin = {
  id: "agent-definitions",
  enable: ({ host, runtime, services, settings, paths }) => {
    const basePrompt = readPrompt(paths.root, "base-system-prompt.md");
    const knowledgeTemplate = readPrompt(paths.root, "knowledge.md");
    const agentsDir = join(paths.root, "agents");
    const reported = new Set<string>();
    const reportSettings = reportSettingsErrors(host, NAMESPACE);

    let loaded = loadDefinitions(agentsDir);

    const notifyOnce = (message: string, level: "warning" | "info") => {
      if (!reported.has(message)) {
        reported.add(message);
        host.ui.notify(message, level);
      }
    };

    const modelChecker = () => {
      const problems = new Map<string, string | undefined>();

      return (model: string) => {
        if (!problems.has(model)) {
          const resolution = runtime.resolveModel(model);

          problems.set(model, resolution.kind === "resolved" ? undefined : resolutionProblem(resolution));
        }

        return problems.get(model);
      };
    };

    const load = () => {
      loaded = loadDefinitions(agentsDir, {
        overrides: settings.agents,
        skillNames: () => runtime.skillNames(),
        modelProblem: modelChecker(),
      });

      loaded.errors.forEach((error) => {
        notifyOnce(`${NAMESPACE}: invalid agent file ${error.path}: ${error.message}`, "warning");
      });

      loaded.warnings.forEach((warning) => {
        notifyOnce(`${NAMESPACE}: agent file ${warning.path}: ${warning.message}`, "warning");
      });

      reportSettings(loaded.notices);
    };

    const reload = () => {
      reloadSettings(settings, host.session(), runtime, reportSettings);
      load();
    };

    const knowledge = () =>
      knowledgeText(settings.customKnowledge ?? knowledgeTemplate, settings.knowledgeTool);

    const definitions: AgentDefinitions = {
      get: (name) => loaded.definitions.get(name),
      list: () =>
        Array.from(loaded.definitions.values()).sort((left, right) => left.name.localeCompare(right.name)),
      promptAppend: (definition) => assemblePromptAppend(basePrompt, definition, knowledge()),
      knowledge,
      reload,
    };

    services.provide("definitions", definitions);

    host.onSessionStart(load);
  },
};
