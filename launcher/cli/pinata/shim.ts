import { mkdir, readlink, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { readTextOrUndefined } from "../../../helpers/index.ts";
import { isExecutable, locateManagedPi } from "../../hostpi/index.ts";
import { LauncherError, lstatOrUndefined, realOrResolved } from "../../shared/index.ts";
import { type CliDeps, hostAgentDirOf, pathsOf } from "../core/deps.ts";
import { type Steps, tilde } from "../core/steps.ts";
import { PACKAGE } from "./host.ts";

const linkPath = async (deps: CliDeps, name: string) =>
  join(await realOrResolved(join(deps.home, ".local", "bin")), name);

export const shimPath = (deps: CliDeps) => linkPath(deps, "pi");

const SHIM_MARKER =
  "# pinata's pi script: starts pi in pinata's sandbox; pinata install writes it, pinata uninstall removes it";

const shellQuoted = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;

export const shimScript = (target: string) =>
  [
    "#!/bin/sh",
    SHIM_MARKER,
    `target=${shellQuoted(target)}`,
    'if [ -x "$target" ]; then',
    '  exec "$target" "$@"',
    "fi",
    `printf 'pinata: %s is gone, so pi did not start\\n' "$target" >&2`,
    `printf '%s\\n' ${shellQuoted(`  hint: install ${PACKAGE} globally under the Node version you use now if it is not there yet, then run pinata install`)} >&2`,
    "exit 127",
    "",
  ].join("\n");

export const piLauncherOf = async (packageDir: string) =>
  join(
    packageDir,
    "launcher",
    "bin",
    (await lstatOrUndefined(join(packageDir, ".git"))) === undefined ? "pi.js" : "pi-dev.js",
  );

const scriptAt = async (path: string) =>
  (await lstatOrUndefined(path))?.isFile() === true ? ((await readTextOrUndefined(path)) ?? "") : "";

export const isCurrentShim = async (path: string, target: string) =>
  (await scriptAt(path)) === shimScript(target) && (await isExecutable(path));

const recordOf = (deps: CliDeps) => join(pathsOf(deps).stateDir, "replaced-pi-link");

const PI_ENTRY_LINK = /\/launcher\/bin\/pi(-dev)?\.js$/;

const PINATA_ENTRY_LINK = /\/launcher\/bin\/pinata-dev\.js$/;

const isOurs = async (path: string) => {
  const target = await readlink(path).catch(() => undefined);

  return target === undefined
    ? (await scriptAt(path)).split("\n")[1] === SHIM_MARKER
    : PI_ENTRY_LINK.test(target);
};

const isPinataLink = async (path: string) => {
  const target = await readlink(path).catch(() => undefined);

  return target !== undefined && PINATA_ENTRY_LINK.test(target);
};

const isManaged = async (deps: CliDeps, path: string) =>
  (await realpath(path).catch(() => "")) ===
    (await realOrResolved(join(hostAgentDirOf(deps), "bin", "pi"))) &&
  (await locateManagedPi(hostAgentDirOf(deps))) !== undefined;

export const inspectShim = async (deps: CliDeps) => {
  const path = await shimPath(deps);
  const found = (await lstatOrUndefined(path)) !== undefined;
  const ours = found && (await isOurs(path));
  const managed = found && !ours && (await isManaged(deps, path));

  if (found && !ours && !managed) {
    throw new LauncherError(
      `${path} is neither pinata's pi script nor pi's managed install in ${hostAgentDirOf(deps)}`,
      "move it away and run this again",
    );
  }

  return { path, managed };
};

export const installShim = async (
  deps: CliDeps,
  steps: Steps,
  shim: { path: string; managed: boolean },
  target: string,
) => {
  if (await isCurrentShim(shim.path, target)) {
    return;
  }

  if (shim.managed) {
    await mkdir(pathsOf(deps).stateDir, { recursive: true });

    await writeFile(recordOf(deps), await readlink(shim.path));
  }

  await rm(shim.path, { force: true });

  await mkdir(dirname(shim.path), { recursive: true });

  await writeFile(shim.path, shimScript(target), { mode: 0o755 });

  steps.done(`Made pi start in the sandbox (${tilde(deps, shim.path)})`);
};

export const removeShim = async (deps: CliDeps, steps: Steps) => {
  const path = await shimPath(deps);
  const recorded = ((await readTextOrUndefined(recordOf(deps))) ?? "").trim();
  const ours = await isOurs(path);

  if (ours) {
    await rm(path);
  }

  if (recorded === "" || (await readlink(path).catch(() => "")) === recorded) {
    if (ours) {
      steps.done(`Removed pinata's pi command (${tilde(deps, path)})`);
    }

    return;
  }

  if ((await lstatOrUndefined(path)) !== undefined) {
    steps.warn(
      `Could not put pi's own link back, since ${tilde(deps, path)} is taken; once it is free, run ln -s '${recorded}' '${path}'`,
    );

    return;
  }

  await symlink(recorded, path);

  steps.done(`Restored pi's own link (${tilde(deps, path)})`);
};

export const inspectPinataLink = async (deps: CliDeps) => {
  const path = await linkPath(deps, "pinata");

  if ((await lstatOrUndefined(path)) !== undefined && !(await isPinataLink(path))) {
    throw new LauncherError(`${path} is not pinata's link`, "move it away and run this again");
  }

  return path;
};

export const installPinataLink = async (deps: CliDeps, steps: Steps, target: string) => {
  const path = await inspectPinataLink(deps);

  if ((await readlink(path).catch(() => "")) === target) {
    return;
  }

  await rm(path, { force: true });

  await mkdir(dirname(path), { recursive: true });

  await symlink(target, path);

  steps.done(`Linked pinata to this checkout (${tilde(deps, path)})`);
};

export const removePinataLink = async (deps: CliDeps, steps: Steps) => {
  const path = await linkPath(deps, "pinata");

  if (await isPinataLink(path)) {
    await rm(path);

    steps.done(`Removed the pinata command (${tilde(deps, path)})`);
  }
};
