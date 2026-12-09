import { statfs } from "node:fs/promises";
import { availableParallelism, homedir, totalmem } from "node:os";
import { basename } from "node:path";
import { GIB } from "../../shared/helpers/index.ts";
import { ensureProxy, ensureTrustBundle, readDenials, readProxy, stopProxy } from "../proxy/index.ts";
import { createProcessRunner } from "../shared/index.ts";
import { createBackend } from "./core/backend.ts";
import { type CliDeps, onClosedOutput, pathsOf } from "./core/deps.ts";
import { hostTerminal } from "./core/terminal.ts";
import { runPinata } from "./pinata/run.ts";
import { openDevTty } from "./prompt/index.ts";
import { exitCodeOf, run } from "./run.ts";

const realDeps = (): CliDeps => {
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
      ensure: (request) => ensureProxy({ ...request, runner }),
      read: readProxy,
      stop: stopProxy,
      denials: readDenials,
      trust: (stateDir, sources) =>
        ensureTrustBundle({ stateDir, runner, platform: process.platform, sources }),
    },
    now: () => Date.now(),
  };
};

const flushed = (stream: NodeJS.WritableStream) =>
  new Promise<void>((resolve) => stream.write("", () => resolve()));

const exitWith = async (code: number) => {
  await Promise.all([flushed(process.stdout), flushed(process.stderr)]);

  process.exit(code);
};

onClosedOutput([process.stdout, process.stderr], () => process.emit("SIGTERM"));

const isPinata = basename(process.argv[1] ?? "").startsWith("pinata");

const main = () => {
  const args = process.argv.slice(2);

  return exitCodeOf(process.stderr, () => (isPinata ? runPinata(args, realDeps()) : run(args, realDeps())));
};

await exitWith(await main());
