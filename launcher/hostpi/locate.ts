import { basename, delimiter, dirname, isAbsolute, join, resolve } from "node:path";
import { isDirectory, isPlainObject, isWithin, readTextOrUndefined } from "../../shared/helpers/index.ts";
import { type CommandRunner, isSafeVersion, readJsonObject, realOrResolved } from "../shared/index.ts";
import { findOnPath, isExecutable } from "./path-search.ts";
import type { HostPi } from "./types.ts";

interface PiManifest {
  version?: unknown;
  bin?: unknown;
}

type Accept = (path: string, real: string) => Promise<boolean>;

interface NpmPiInput {
  runner: CommandRunner;
  env: Record<string, string | undefined>;
  home: string;
  accept: Accept;
}

const PI_PACKAGE = "@earendil-works/pi-coding-agent";

const PI_BIN = "pi";

const MANAGED_KIND = "pi-managed-install";

const MANAGED_SCHEMA = 1;

const MANAGED_LAYOUT = "releases-v1";

const NPM_TIMEOUT_MS = 10_000;

const binOf = (manifest: PiManifest) => {
  if (typeof manifest.bin === "string") {
    return manifest.bin;
  }

  const named = isPlainObject(manifest.bin) ? manifest.bin[PI_BIN] : undefined;

  return typeof named === "string" ? named : undefined;
};

const piPackageAt = async (packageDir: string) => {
  const manifest: PiManifest = (await readJsonObject(join(packageDir, "package.json"))) ?? {};
  const bin = binOf(manifest);

  if (typeof manifest.version !== "string" || !isSafeVersion(manifest.version) || bin === undefined) {
    return undefined;
  }

  const entry = resolve(packageDir, bin);

  return entry !== packageDir && isWithin(entry, packageDir)
    ? { version: manifest.version, entry }
    : undefined;
};

const isManagedMarker = (marker: unknown) =>
  isPlainObject(marker) &&
  marker.kind === MANAGED_KIND &&
  marker.schemaVersion === MANAGED_SCHEMA &&
  marker.layout === MANAGED_LAYOUT;

const currentRelease = async (installDir: string) => {
  const text = (await readTextOrUndefined(join(installDir, "current-version"))) ?? "";
  const release = text.trim();

  return isSafeVersion(release) ? release : undefined;
};

export const locateManagedPi = async (agentDir: string): Promise<HostPi | undefined> => {
  const installDir = join(agentDir, "install");

  if (!isManagedMarker(await readJsonObject(join(installDir, "managed-install.json")))) {
    return undefined;
  }

  const release = await currentRelease(installDir);

  if (release === undefined) {
    return undefined;
  }

  const packageDir = join(installDir, "releases", release, "node_modules", PI_PACKAGE);
  const found = await piPackageAt(packageDir);
  const wrapper = join(agentDir, "bin", PI_BIN);

  if (found === undefined || !(await isExecutable(wrapper))) {
    return undefined;
  }

  return {
    command: [process.execPath, found.entry],
    hostJob: [wrapper],
    version: found.version,
    packageDir,
    location: wrapper,
  };
};

const npmGlobalRoot = async (input: NpmPiInput) => {
  const npm = await findOnPath(input.env, "npm", [], input.accept);

  if (npm === undefined) {
    return undefined;
  }

  const result = await input.runner
    .run(npm, ["root", "--global"], {
      cwd: input.home,
      env: { PATH: [dirname(npm), input.env.PATH ?? ""].join(delimiter) },
      timeoutMs: NPM_TIMEOUT_MS,
    })
    .catch(() => undefined);
  const root = result?.code === 0 ? result.stdout.trim() : "";

  return isAbsolute(root) && basename(root) === "node_modules" ? root : undefined;
};

const isAccepted = async (accept: Accept, path: string) => accept(path, await realOrResolved(path));

const isGuarded = async (packageDir: string, entry: string, accept: Accept) => {
  const [realPackage, realEntry] = await Promise.all([packageDir, entry].map(realOrResolved));

  if (!isWithin(realEntry, realPackage)) {
    return false;
  }

  const accepted = await Promise.all([packageDir, entry].map((path) => isAccepted(accept, path)));

  return accepted.every(Boolean);
};

const packagePiAt = async (packageDir: string, accept: Accept): Promise<HostPi | undefined> => {
  const found = await piPackageAt(packageDir);

  if (found === undefined || !(await isGuarded(packageDir, found.entry, accept))) {
    return undefined;
  }

  const command = [process.execPath, found.entry];

  return { command, hostJob: command, version: found.version, packageDir, location: packageDir };
};

export const locateNpmPi = async (input: NpmPiInput): Promise<HostPi | undefined> => {
  const root = await npmGlobalRoot(input);

  if (root === undefined) {
    return undefined;
  }

  const packageDir = join(root, PI_PACKAGE);
  const [realRoot, realPackage] = await Promise.all([root, packageDir].map(realOrResolved));

  return isWithin(realPackage, realRoot) ? packagePiAt(packageDir, input.accept) : undefined;
};

const nodeModulesOf = (dir: string): string[] => {
  const parent = dirname(dir);
  const own = basename(dir) === "node_modules" ? [] : [join(dir, "node_modules")];

  return parent === dir ? own : [...own, ...nodeModulesOf(parent)];
};

export const locatePiBeside = async (packageDir: string, accept: Accept): Promise<HostPi | undefined> => {
  const candidates = nodeModulesOf(await realOrResolved(packageDir)).map((dir) => join(dir, PI_PACKAGE));
  const present = await Promise.all(candidates.map(isDirectory));
  const piDir = candidates.find((_, index) => present[index]);

  return piDir === undefined ? undefined : packagePiAt(piDir, accept);
};
