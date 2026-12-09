import { spawn } from "node:child_process";
import { errorMessage, isPlainObject } from "../../../shared/helpers/index.ts";
import { loadEffectiveConfig, type SandboxConfig } from "../../config/index.ts";
import { launcherEntry, readJsonObject, stateLayout } from "../../shared/index.ts";
import type { DailyInput } from "./daily-run.ts";
import { type CliDeps, hostAgentDirOf, pathsOf, warn } from "./deps.ts";
import { refuseSandboxWritable } from "./host-pi.ts";
import { writeOnce } from "./notices.ts";
import { launcherVersion } from "./versions.ts";

const TIMEOUT_MS = 5 * 60 * 1000;

const allowed = async (deps: CliDeps, config: SandboxConfig) => {
  const checks = config.daily.map((argv) =>
    refuseSandboxWritable(deps, config, "daily", argv).then(
      () => argv,
      (error: unknown) => {
        warn(deps, errorMessage(error));

        return undefined;
      },
    ),
  );

  return (await Promise.all(checks)).filter((argv) => argv !== undefined);
};

export const startDaily = async (deps: CliDeps, timeoutMs = TIMEOUT_MS) => {
  const config = await loadEffectiveConfig({ env: deps.env, home: deps.home }).then(
    (effective) => effective.config,
    () => undefined,
  );
  const commands = config === undefined ? [] : await allowed(deps, config);

  if (commands.length === 0) {
    return undefined;
  }

  const input: DailyInput = { commands, timeoutMs, cwd: deps.home };
  const child = spawn(
    process.execPath,
    [launcherEntry("cli/core/daily-main.ts"), "--state", pathsOf(deps).stateDir],
    {
      cwd: deps.home,
      detached: true,
      stdio: ["pipe", "ignore", "ignore"],
      env: {
        ...deps.env,
        PINATA_VERSION: await launcherVersion(),
        PI_CODING_AGENT_DIR: hostAgentDirOf(deps),
      },
    },
  );

  child.once("error", () => undefined);

  child.stdin?.on("error", () => undefined);

  child.stdin?.end(JSON.stringify(input));

  child.unref();

  return child.pid;
};

const failuresOf = (value: unknown) =>
  Array.isArray(value)
    ? value.flatMap((each) =>
        isPlainObject(each) && typeof each.command === "string" && typeof each.reason === "string"
          ? [`${each.command}: ${each.reason}`]
          : [],
      )
    : [];

export const reportDaily = async (deps: CliDeps) => {
  const stateDir = pathsOf(deps).stateDir;
  const files = stateLayout(stateDir).daily;
  const record = await readJsonObject(files.record).catch(() => undefined);
  const ranAt =
    typeof record?.ranAt === "number" ? new Date(record.ranAt).toISOString().slice(0, 10) : undefined;

  if (ranAt === undefined) {
    return;
  }

  const notices = failuresOf(record?.failures).map(
    (failure) => `daily command failed on ${ranAt}: ${failure} (see ${files.log})`,
  );

  await writeOnce(deps, stateDir, notices);
};
