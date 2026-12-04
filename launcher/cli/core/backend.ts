import { createEngine, type Engine, type EngineOptions, isSession, LABELS } from "../../engine/index.ts";
import type { CommandRunner } from "../../shared/index.ts";
import { createVm, type Vm, vmEngineOptions } from "../../vm/index.ts";

export interface Backend extends Engine {
  vm: Vm;
}

export interface BackendOptions {
  home: string;
  stateDir: string;
  runner: CommandRunner;
  socketPath?: string;
  timeouts?: EngineOptions["timeouts"];
}

export const createBackend = (options: BackendOptions): Backend => {
  const { home, stateDir, runner, socketPath, timeouts } = options;
  const engine = createEngine({ stateDir, runner, timeouts, ...vmEngineOptions(home, socketPath) });

  return { ...engine, vm: createVm({ home, stateDir, runner, detect: engine.detect }) };
};

export const reachableOrUndefined = async (backend: Backend | undefined) =>
  backend !== undefined && (await backend.detect()).available ? backend : undefined;

export const repoSessions = async (backend: Backend, repoHash: string) =>
  (await backend.findContainers({ [LABELS.repoHash]: repoHash })).filter((container) =>
    isSession(container.labels),
  );
