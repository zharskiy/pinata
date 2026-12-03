import type { CommandRunner } from "../../shared/index.ts";
import type { Backend } from "../types.ts";
import { createEngine } from "./engine.ts";
import type { EngineTimeouts } from "./engine-client.ts";
import { vmEngineOptions } from "./profile.ts";
import { createVm } from "./vm.ts";

export interface BackendOptions {
  home: string;
  stateDir: string;
  runner: CommandRunner;
  socketPath?: string;
  timeouts?: EngineTimeouts;
}

export const createBackend = (options: BackendOptions): Backend => {
  const { home, stateDir, runner, socketPath, timeouts } = options;
  const engine = createEngine({ stateDir, runner, timeouts, ...vmEngineOptions(home, socketPath) });

  return { ...engine, vm: createVm({ home, stateDir, runner, detect: engine.detect }) };
};
