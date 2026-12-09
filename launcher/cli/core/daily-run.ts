import { spawn } from "node:child_process";
import { closeSync, openSync, statSync, writeSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import {
  errorMessage,
  inSequence,
  isPlainObject,
  MIB,
  PRIVATE_DIR_MODE,
  PRIVATE_FILE_MODE,
} from "../../../shared/helpers/index.ts";
import { signalGroup, stateLayout, withFileLockIfFree, writeJsonFile } from "../../shared/index.ts";

const DAILY_LOG_LIMIT = MIB;

export interface DailyInput {
  commands: string[][];
  timeoutMs: number;
  cwd: string;
}

interface DailyFailure {
  command: string;
  reason: string;
}

export const isDailyInput = (value: unknown): value is DailyInput =>
  isPlainObject(value) &&
  Array.isArray(value.commands) &&
  value.commands.every(
    (argv) => Array.isArray(argv) && argv.length > 0 && argv.every((item) => typeof item === "string"),
  ) &&
  typeof value.timeoutMs === "number" &&
  typeof value.cwd === "string";

const sizeOrZero = (file: string) => {
  try {
    return statSync(file).size;
  } catch {
    return 0;
  }
};

const openLog = async (file: string) => {
  await mkdir(dirname(file), { recursive: true, mode: PRIVATE_DIR_MODE });

  return openSync(file, sizeOrZero(file) > DAILY_LOG_LIMIT ? "w" : "a", PRIVATE_FILE_MODE);
};

const runOne = (argv: string[], input: DailyInput, log: number) =>
  new Promise<string | undefined>((settle) => {
    const [command = "", ...args] = argv;
    const child = spawn(command, args, { cwd: input.cwd, detached: true, stdio: ["ignore", log, log] });
    const timer = setTimeout(() => {
      signalGroup(child.pid, "SIGKILL");
    }, input.timeoutMs);
    const done = (reason: string | undefined) => {
      clearTimeout(timer);

      settle(reason);
    };

    child.once("error", (error) => {
      done(errorMessage(error));
    });

    child.once("exit", (code, signal) => {
      if (signal !== null) {
        done(signal === "SIGKILL" ? `killed after ${input.timeoutMs / 1000} seconds` : `killed by ${signal}`);

        return;
      }

      done(code === 0 ? undefined : `exit ${code}`);
    });
  });

const runAll = async (input: DailyInput, log: number) => {
  const failures: DailyFailure[] = [];

  await inSequence(input.commands, async (argv) => {
    const command = argv.join(" ");

    writeSync(log, `${new Date().toISOString()} $ ${command}\n`);

    const reason = await runOne(argv, input, log);

    writeSync(log, `${new Date().toISOString()} ${reason ?? "ok"}\n`);

    if (reason !== undefined) {
      failures.push({ command, reason });
    }
  });

  return failures;
};

export const runDaily = async (stateDir: string, input: DailyInput) => {
  const files = stateLayout(stateDir).daily;

  return withFileLockIfFree(files.lock, async () => {
    const log = await openLog(files.log);

    try {
      const failures = await runAll(input, log);

      await writeJsonFile(files.record, { ranAt: Date.now(), failures });

      return failures;
    } finally {
      closeSync(log);
    }
  });
};
