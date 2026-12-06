import { statfs } from "node:fs/promises";
import { availableParallelism, homedir, totalmem } from "node:os";
import { GIB } from "../../helpers/index.ts";
import {
  ensureProxy,
  ensureTrustBundle,
  type JanitorCommand,
  readDenials,
  readProxy,
  stopProxy,
} from "../proxy/index.ts";
import { createProcessRunner, hostAgentDir, launcherEntry, PI_AGENT_DIR_VARIABLE } from "../shared/index.ts";
import { createBackend } from "./core/backend.ts";
import { type CliDeps, pathsOf } from "./core/deps.ts";
import { hostTerminal } from "./core/terminal.ts";
import { openDevTty } from "./prompt/terminal.ts";

const janitorCommand = (stateDir: string, home: string, env: NodeJS.ProcessEnv): JanitorCommand => ({
  command: process.execPath,
  args: [launcherEntry("cli/janitor.ts")],
  env: { PINATA_STATE_DIR: stateDir, [PI_AGENT_DIR_VARIABLE]: hostAgentDir(home, env) },
});

export const realDeps = (): CliDeps => {
  const env = process.env;
  const cwd = process.cwd();
  const runner = createProcessRunner();
  const home = homedir();
  const platform = process.platform;
  const { stateDir } = pathsOf({ env, home });

  return {
    runner,
    env,
    home,
    cwd,
    stdout: process.stdout,
    stderr: process.stderr,
    terminal: hostTerminal(),
    openTty: openDevTty,
    platform,
    machine: { cpus: availableParallelism(), memoryGiB: totalmem() / GIB },
    statfs: (path) => statfs(path),
    backend: () => createBackend({ home, stateDir, runner }),
    proxy: {
      ensure: (request) =>
        ensureProxy({ ...request, runner, janitor: janitorCommand(request.stateDir, home, env) }),
      read: readProxy,
      stop: stopProxy,
      denials: readDenials,
      trust: (stateDir, sources) =>
        ensureTrustBundle({ stateDir, runner, platform: process.platform, sources }),
    },
    now: () => Date.now(),
  };
};
