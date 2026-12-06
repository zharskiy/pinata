import { type ChildProcess, type StdioOptions, spawn } from "node:child_process";
import { constants } from "node:os";
import { hasErrorCode, signalExitCode } from "../../helpers/index.ts";
import { LauncherError } from "./errors.ts";

interface InteractiveOptions {
  cwd?: string;
  env?: Record<string, string>;
}

export interface RunOptions extends InteractiveOptions {
  input?: string;
  timeoutMs?: number;
  detached?: boolean;
  stopWith?: AbortSignal;
}

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
  timedOut?: true;
}

export interface CommandRunner {
  run(file: string, args: string[], options?: RunOptions): Promise<RunResult>;
  spawnInteractive(file: string, args: string[], options?: InteractiveOptions): Promise<number>;
}

const TIMEOUT_EXIT_CODE = 124;

const exitCode = (code: number | null, signal: NodeJS.Signals | null) => {
  if (code !== null) {
    return code;
  }

  return signal !== null && constants.signals[signal] !== undefined ? signalExitCode(signal) : 1;
};

const launchError = (file: string, error: NodeJS.ErrnoException) =>
  hasErrorCode(error, "ENOENT")
    ? new LauncherError(`${file}: command not found`, `install ${file} or add it to PATH`)
    : new LauncherError(`${file}: ${error.message}`);

export interface ProcessRunnerOptions {
  baseEnv?: Record<string, string>;
}

const start = (
  file: string,
  args: string[],
  stdio: StdioOptions,
  options: RunOptions,
  baseEnv: NodeJS.ProcessEnv,
) =>
  spawn(file, args, {
    cwd: options.cwd,
    env: options.env === undefined ? baseEnv : { ...baseEnv, ...options.env },
    stdio,
    detached: options.detached === true,
  });

const settle = (file: string, child: ChildProcess) =>
  new Promise<number>((resolve, reject) => {
    child.once("error", (error) => reject(launchError(file, error)));
    child.once("close", (code, signal) => resolve(exitCode(code, signal)));
  });

const expiry = (child: ChildProcess, timeoutMs: number | undefined) => {
  const timer = { handle: undefined as NodeJS.Timeout | undefined };
  const expired = new Promise<"expired">((resolve) => {
    if (timeoutMs === undefined) {
      return;
    }

    timer.handle = setTimeout(() => {
      child.kill("SIGKILL");
      child.stdout?.destroy();
      child.stderr?.destroy();
      resolve("expired");
    }, timeoutMs);
  });

  return { expired, clear: () => clearTimeout(timer.handle) };
};

const stopGroup = (pid: number) => {
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    return;
  }
};

const stopping = (child: ChildProcess, options: RunOptions) => {
  const signal = options.stopWith;
  const pid = child.pid;

  if (signal === undefined || options.detached !== true || pid === undefined) {
    return () => undefined;
  }

  const stop = () => stopGroup(pid);

  if (signal.aborted) {
    stop();

    return () => undefined;
  }

  signal.addEventListener("abort", stop, { once: true });

  return () => signal.removeEventListener("abort", stop);
};

const runWith =
  (baseEnv: NodeJS.ProcessEnv) =>
  async (file: string, args: string[], options: RunOptions = {}): Promise<RunResult> => {
    const stdin = options.input === undefined ? "ignore" : "pipe";
    const child = start(file, args, [stdin, "pipe", "pipe"], options, baseEnv);
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];

    child.stdout?.on("data", (chunk: Buffer) => stdout.push(chunk));
    child.stderr?.on("data", (chunk: Buffer) => stderr.push(chunk));
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(options.input);

    const timeout = expiry(child, options.timeoutMs);
    const unstop = stopping(child, options);
    const outcome = await Promise.race([settle(file, child), timeout.expired]).finally(() => {
      timeout.clear();

      unstop();
    });
    const output = {
      stdout: Buffer.concat(stdout).toString("utf8"),
      stderr: Buffer.concat(stderr).toString("utf8"),
    };

    return outcome === "expired"
      ? { code: TIMEOUT_EXIT_CODE, timedOut: true, ...output }
      : { code: outcome, ...output };
  };

const spawnInteractiveWith =
  (baseEnv: NodeJS.ProcessEnv) =>
  (file: string, args: string[], options: InteractiveOptions = {}) =>
    settle(file, start(file, args, "inherit", options, baseEnv));

export const createProcessRunner = (options: ProcessRunnerOptions = {}): CommandRunner => {
  const baseEnv = options.baseEnv ?? process.env;

  return { run: runWith(baseEnv), spawnInteractive: spawnInteractiveWith(baseEnv) };
};

export const withResolvedCommand = (
  runner: CommandRunner,
  name: string,
  resolve: () => Promise<string | undefined>,
): CommandRunner => {
  const found: { pending?: Promise<string | undefined> } = {};
  const fileOf = async (file: string) => {
    if (file !== name) {
      return file;
    }

    found.pending ??= resolve();

    const path = await found.pending;

    if (path === undefined) {
      throw new LauncherError(`${name}: command not found`, `install ${name} or add it to PATH`);
    }

    return path;
  };

  return {
    run: async (file, args, options) => runner.run(await fileOf(file), args, options),
    spawnInteractive: async (file, args, options) =>
      runner.spawnInteractive(await fileOf(file), args, options),
  };
};
