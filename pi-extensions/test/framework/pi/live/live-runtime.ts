import { createPiRuntime } from "../../../../platform/pi-adapter/child/child-runtime.ts";
import type { AgentRuntime, SkillInfo } from "../../../../platform/pi-adapter/index.ts";
import { liveModel } from "./live-model.ts";

export const PI_DEFAULT_TOOLS = ["read", "bash", "edit", "write"];

export type LiveParent = { cwd: string; trusted?: boolean; skillFiles?: SkillInfo[] };

export const createLiveAgentRuntime = (
  options: { namespace: string; exclude: string[] },
  parent: LiveParent,
): AgentRuntime => {
  const { model, registry, provider, thinking } = liveModel();

  const ctx = {
    model,
    modelRegistry: registry,
    scopedModels: [],
    cwd: parent.cwd,
    isProjectTrusted: () => parent.trusted === true,
    ui: { theme: {} },
  };

  return createPiRuntime(
    {
      ctx: () => ctx as never,
      settings: () => ({ defaultProvider: provider }) as never,
      thinking: () => thinking ?? "off",
      inventorySkillFiles: () => parent.skillFiles ?? [],
      sessionSkillFiles: () => parent.skillFiles ?? [],
      activeTools: () => PI_DEFAULT_TOOLS.map((name) => ({ name, path: `builtin:${name}` })),
      mcpDisabled: () => false,
      reportError: (message) => console.error(message),
    },
    options,
  );
};
