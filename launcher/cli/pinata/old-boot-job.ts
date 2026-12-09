import { LauncherError } from "../../shared/index.ts";
import { type CliDeps, isTerminal } from "../core/deps.ts";
import { runQuietly, type Steps } from "../core/steps.ts";
import { isSet } from "../prompt/index.ts";

const SUDO = "/usr/bin/sudo";

const LABEL = "local.pinata.maxfiles";

const BOOT_JOB = `/Library/LaunchDaemons/${LABEL}.plist`;

const READ_TIMEOUT_MS = 10_000;

const readOutput = async (deps: CliDeps, file: string, args: string[]) => {
  const read = await deps.runner
    .run(file, args, { cwd: deps.home, timeoutMs: READ_TIMEOUT_MS })
    .catch(() => undefined);

  return read?.code === 0 ? read.stdout : undefined;
};

const readMaxFiles = async (deps: CliDeps) => {
  const text = (await readOutput(deps, "/usr/sbin/sysctl", ["-n", "kern.maxfiles"]))?.trim() ?? "";

  return /^\d+$/.test(text) ? text : undefined;
};

const failureOf = (error: unknown) => {
  if (error instanceof LauncherError) {
    return error.message;
  }

  throw error;
};

const removeWithSudo = async (deps: CliDeps, remove: string[]) => {
  const code = await deps.runner.spawnInteractive(SUDO, ["-v"], { cwd: deps.home }).catch(failureOf);

  if (typeof code === "string") {
    return code;
  }

  if (code !== 0) {
    return `sudo exited with code ${code}`;
  }

  return runQuietly(deps, remove).then(() => undefined, failureOf);
};

/** @deprecated Remove after 2027-06-09: removing the `kern.maxfiles` boot job that `pinata install` wrote before it stopped raising the value. */
export const removeOldBootJob = async (deps: CliDeps, steps: Steps) => {
  if (deps.platform !== "darwin" || (await readOutput(deps, "/bin/cat", [BOOT_JOB])) === undefined) {
    return;
  }

  const remove = [SUDO, "/bin/rm", "-f", BOOT_JOB];
  const bootout = [SUDO, "/bin/launchctl", "bootout", `system/${LABEL}`];
  const canAsk = isTerminal(deps.terminal.stdin) && !isSet(deps.env.CI);

  if (!canAsk) {
    return steps.warn(
      `Left the boot job ${BOOT_JOB}, since removing it needs sudo on a terminal; run ${remove.join(" ")} and ${bootout.join(" ")}`,
    );
  }

  steps.note("Removing the boot job that raises kern.maxfiles runs with sudo:");

  [remove, bootout].forEach((command) => {
    steps.note(`  ${command.join(" ")}`);
  });

  const failure = await removeWithSudo(deps, remove);

  if (failure !== undefined) {
    return steps.warn(`Could not remove the boot job ${BOOT_JOB}: ${failure}`);
  }

  await runQuietly(deps, bootout).catch(() => undefined);

  const current = await readMaxFiles(deps);

  steps.done(
    `Removed the boot job ${BOOT_JOB}; kern.maxfiles stays at ${current ?? "its raised value"} until the Mac restarts`,
  );
};
