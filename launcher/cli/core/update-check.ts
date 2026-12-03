import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { MAX_WRITE_BACK_CHARS } from "../../config/index.ts";
import type { HostPi } from "../../hostpi/index.ts";
import { signalGroup } from "../../proxy/index.ts";
import {
  errorMessage,
  isControlChar,
  isJsonObject,
  type JsonObject,
  stateLayout,
  writeFileAtomic,
} from "../../shared/index.ts";
import type { LaunchContext } from "./context.ts";
import { type CliDeps, isTerminal } from "./deps.ts";
import { refuseSandboxWritable } from "./host-pi.ts";
import { launcherVersion } from "./versions.ts";

interface CheckResult {
  status: string;
  message?: string;
  changelog?: { id: string; markdown: string; title?: string };
}

const TIMEOUT_MS = 30_000;

const MAX_BYTES = 32 * 1024;

const STATUSES = ["current", "available", "required"];

export interface UpdateCheck {
  notice(changelog: boolean): string;
  failure(): string | undefined;
  stop(): void;
  done(): Promise<void>;
}

const NO_CHECK: UpdateCheck = {
  notice: () => "",
  failure: () => undefined,
  stop: () => undefined,
  done: () => Promise.resolve(),
};

const isText = (value: unknown): value is string => typeof value === "string";

const fits = (value: unknown, required: string[], optional: string[]): value is JsonObject =>
  isJsonObject(value) &&
  required.every((key) => isText(value[key])) &&
  optional.every((key) => value[key] === undefined || isText(value[key]));

const stripped = (text: string) =>
  Array.from(text)
    .filter((char) => char === "\t" || char === "\n" || !isControlChar(char))
    .join("");

const picked = (value: JsonObject, keys: string[]) =>
  Object.fromEntries(
    keys.flatMap((key) => {
      const text = value[key];

      return isText(text) ? [[key, stripped(text)]] : [];
    }),
  );

const jsonOf = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const parse = (value: unknown) => {
  const log = isJsonObject(value) ? value.changelog : undefined;

  if (!fits(value, ["status"], ["message"]) || !STATUSES.includes(String(value.status))) {
    return undefined;
  }

  if (log !== undefined && !fits(log, ["id", "markdown"], ["title"])) {
    return undefined;
  }

  const result = picked(value, ["status", "message"]);
  const changelog = log === undefined ? undefined : picked(log, ["id", "markdown", "title"]);
  const kept = changelog !== undefined && String(changelog.id).length <= MAX_WRITE_BACK_CHARS;

  return (kept ? { ...result, changelog } : result) as CheckResult;
};

const interactive = (deps: CliDeps) => isTerminal(deps.terminal.stdin) && isTerminal(deps.terminal.stdout);

const failureLine = (reason: string) => `update.check failed: ${reason} (run it by hand to see why)`;

export const startUpdateCheck = async (
  deps: CliDeps,
  context: LaunchContext,
  pi: HostPi,
  timeoutMs = TIMEOUT_MS,
): Promise<UpdateCheck> => {
  const argv = context.effective.config.update.check;

  if (argv === undefined || !interactive(deps)) {
    return NO_CHECK;
  }

  const refusal = await refuseSandboxWritable(deps, context.effective.config, "update.check", argv).then(
    () => undefined,
    (error: unknown) => errorMessage(error),
  );

  if (refusal !== undefined) {
    return { ...NO_CHECK, failure: () => refusal };
  }

  const pinata = await launcherVersion();
  const file = stateLayout(context.stateDir).update;
  const [command = "", ...args] = argv;
  const child = spawn(command, args, {
    detached: true,
    stdio: ["ignore", "pipe", "ignore"],
    cwd: deps.home,
    env: { ...deps.env, PINATA_VERSION: pinata, PINATA_PI_VERSION: pi.version },
  });
  const run: { settled: boolean; exited: boolean; result?: CheckResult; failed?: string } = {
    settled: false,
    exited: false,
  };
  const kill = () => {
    if (!run.exited) {
      signalGroup(child.pid, "SIGKILL");
    }
  };
  const settle = (result: CheckResult | undefined, failed?: string) => {
    if (run.settled) {
      return;
    }

    Object.assign(run, { settled: true, result, failed });

    clearTimeout(timer);
  };
  const fail = (reason: string) => {
    settle(undefined, failureLine(reason));

    kill();
  };
  const timer = setTimeout(() => fail("timed out"), timeoutMs).unref();
  const chunks: Buffer[] = [];
  let bytes = 0;

  child.stdout?.on("data", (chunk: Buffer) => {
    chunks.push(chunk);

    bytes += chunk.length;

    if (bytes > MAX_BYTES) {
      fail("invalid output");
    }
  });

  child.stdout?.on("error", () => fail("invalid output"));

  child.on("error", () => fail("not started"));

  let saving = Promise.resolve();

  child.on("close", (code, signal) => {
    kill();

    run.exited = true;

    if (run.settled) {
      return;
    }

    if (code !== 0) {
      settle(undefined, failureLine(code === null ? `killed by ${signal}` : `exit ${code}`));

      return;
    }

    const result = parse(jsonOf(Buffer.concat(chunks).toString()));

    if (result === undefined) {
      settle(undefined, failureLine("invalid output"));

      return;
    }

    settle(result);

    saving = writeFileAtomic(file, JSON.stringify({ pinata, pi: pi.version, result })).catch(() => undefined);
  });

  const last = () => {
    try {
      const saved = JSON.parse(readFileSync(file, "utf8"));

      return saved.pinata === pinata && saved.pi === pi.version ? parse(saved.result) : undefined;
    } catch {
      return undefined;
    }
  };

  return {
    notice: (changelog: boolean) => {
      const result = run.result ?? last();

      if (result === undefined) {
        return "";
      }

      return JSON.stringify(changelog ? result : { ...result, changelog: undefined });
    },
    failure: () => run.failed,
    stop: () => {
      settle(undefined);

      kill();
    },
    done: () => saving,
  };
};
