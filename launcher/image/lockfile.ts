import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  errorMessage,
  isPlainObject,
  parseJsonOrUndefined,
  readTextIfExists,
} from "../../shared/helpers/index.ts";
import { expandHome, LauncherError } from "../shared/index.ts";

interface LockScan {
  path: string;
  piVersion: string;
}

interface LockedImage {
  lockfile?: string;
  npmGlobal?: string[];
}

interface Entry {
  name: string;
  resolved: boolean;
}

interface ScanState {
  keys: Set<string>;
  version?: string;
  section?: string;
  entry?: Entry;
  piVersions: Set<string>;
}

export const PI_PACKAGE = "@earendil-works/pi-coding-agent";

export const LOCK_DIR = "lock";

const LOCKFILE = "pnpm-lock.yaml";

const MANIFEST = "package.json";

const WORKSPACE = "pnpm-workspace.yaml";

const TOP_KEYS = new Set([
  "lockfileVersion",
  "settings",
  "overrides",
  "packageExtensionsChecksum",
  "ignoredOptionalDependencies",
  "patchedDependencies",
  "pnpmfileChecksum",
  "catalogs",
  "importers",
  "packages",
  "snapshots",
  "time",
]);

const TOP_LINE = /^([A-Za-z]+):(?: (.+))?$/;

const ENTRY_LINE = /^ {2}([^\s'"][^\s]*|'[^']+'):$/;

const ENTRY_FIELD = /^ {4}[A-Za-z]+:(?: |$)|^ {5,}\S/;

const RESOLUTION_LINE = /^ {4}resolution:/;

const REGISTRY_RESOLUTION =
  /^ {4}resolution: \{integrity: sha512-[A-Za-z0-9+/]{86}==(?:, tarball: https:\/\/[^\s,{}'"#]+)?\}$/;

const LONE_CARRIAGE_RETURN = /\r(?!\n)/;

const SUPPORTED_VERSION = /^9\.\d+$/;

const PACKAGE_MANAGER = /^pnpm@\d+\.\d+\.\d+\+sha512\.[0-9a-f]{128}$/;

const SHOWN_LINE = 200;

const REGENERATE_HINT = "use the pnpm-lock.yaml that pnpm writes, unedited; pinata reads lockfileVersion 9";

const unquoted = (value: string) => value.replace(/^'(.*)'$/, "$1").replace(/^"(.*)"$/, "$1");

const unrecognised = (path: string, number: number, line: string) =>
  new LauncherError(
    `image.lockfile: line ${number} of ${path} is not a pnpm lockfile line pinata recognises: ${JSON.stringify(line.slice(0, SHOWN_LINE))}`,
    REGENERATE_HINT,
  );

const unchecked = (path: string, entry: Entry) =>
  new LauncherError(
    `image.lockfile: ${path} locks ${entry.name} without a sha512 integrity from a registry`,
    "pnpm installs such a package without checking it; lock that package from a registry so the lockfile records its sha512",
  );

const unsupported = (path: string, version: string | undefined) =>
  new LauncherError(
    `image.lockfile: ${path} has a document of lockfileVersion ${version ?? "missing"}, and pinata reads only lockfileVersion 9`,
    REGENERATE_HINT,
  );

const closedEntry = (path: string, state: ScanState): ScanState => {
  if (state.entry !== undefined && !state.entry.resolved) {
    throw unchecked(path, state.entry);
  }

  return { ...state, entry: undefined };
};

const finishedDocument = (path: string, state: ScanState): ScanState => {
  const closed = closedEntry(path, state);

  if (closed.version === undefined || !SUPPORTED_VERSION.test(closed.version)) {
    throw unsupported(path, closed.version);
  }

  return { keys: new Set(), piVersions: closed.piVersions };
};

const topLevelLine = (path: string, state: ScanState, number: number, line: string): ScanState => {
  const [, key = "", value] = TOP_LINE.exec(line) ?? [];
  const inlinePackages = key === "packages" && value !== undefined && value !== "{}";

  if (!TOP_KEYS.has(key) || state.keys.has(key) || inlinePackages) {
    throw unrecognised(path, number, line);
  }

  const closed = closedEntry(path, state);
  const version = key === "lockfileVersion" && value !== undefined ? unquoted(value) : state.version;

  return { ...closed, section: key, version, keys: new Set([...state.keys, key]) };
};

const entryLine = (path: string, state: ScanState, key: string): ScanState => {
  const closed = closedEntry(path, state);
  const name = unquoted(key);
  const piVersion = name.startsWith(`${PI_PACKAGE}@`) ? name.slice(PI_PACKAGE.length + 1) : undefined;
  const piVersions = piVersion === undefined ? state.piVersions : new Set([...state.piVersions, piVersion]);

  return { ...closed, entry: { name, resolved: false }, piVersions };
};

const packagesLine = (path: string, state: ScanState, number: number, line: string): ScanState => {
  const key = ENTRY_LINE.exec(line)?.[1];

  if (key !== undefined) {
    return entryLine(path, state, key);
  }

  const { entry } = state;

  if (entry === undefined || !ENTRY_FIELD.test(line) || (entry.resolved && RESOLUTION_LINE.test(line))) {
    throw unrecognised(path, number, line);
  }

  if (!RESOLUTION_LINE.test(line)) {
    return state;
  }

  if (!REGISTRY_RESOLUTION.test(line)) {
    throw unchecked(path, entry);
  }

  return { ...state, entry: { ...entry, resolved: true } };
};

const scannedLine = (path: string) => (state: ScanState, line: string, index: number) => {
  const number = index + 1;

  if (line.trim() === "") {
    return state;
  }

  if (line === "---") {
    return index === 0 ? state : finishedDocument(path, state);
  }

  if (!line.startsWith(" ")) {
    return topLevelLine(path, state, number, line);
  }

  if (state.section === undefined) {
    throw unrecognised(path, number, line);
  }

  return state.section === "packages" ? packagesLine(path, state, number, line) : state;
};

export const scanLockfile = (text: string, scan: LockScan) => {
  if (LONE_CARRIAGE_RETURN.test(text)) {
    throw new LauncherError(
      `image.lockfile: ${scan.path} has a carriage return that ends no line`,
      REGENERATE_HINT,
    );
  }

  const start: ScanState = { keys: new Set(), piVersions: new Set() };
  const scanned = finishedDocument(scan.path, text.split(/\r?\n/).reduce(scannedLine(scan.path), start));
  const versions = [...scanned.piVersions].sort();

  if (versions.length !== 1 || versions[0] !== scan.piVersion) {
    throw new LauncherError(
      `image.lockfile: ${scan.path} locks ${PI_PACKAGE} ${versions.join(" and ") || "in no version"}, and the host pi is ${scan.piVersion}`,
      `lock exactly ${scan.piVersion}, the host pi, and only that version, or install the locked pi on the host`,
    );
  }
};

export const checkPackageManager = (text: string, path: string) => {
  const manifest = parseJsonOrUndefined(text);
  const packageManager = isPlainObject(manifest) ? manifest.packageManager : undefined;

  if (typeof packageManager !== "string" || !PACKAGE_MANAGER.test(packageManager)) {
    throw new LauncherError(
      `image.lockfile: ${path} needs packageManager of the form pnpm@<x.y.z>+sha512.<128 hex digits>`,
      "the image downloads that pnpm and checks it against the hash; corepack use pnpm@<version> writes such a value",
    );
  }
};

const readText = (path: string) => readFile(path, "utf8");

const readLockText = <T>(path: string, read: (path: string) => Promise<T>) =>
  read(path).catch((error: unknown) => {
    throw new LauncherError(`image.lockfile: cannot read ${path}: ${errorMessage(error)}`);
  });

export const lockFiles = async (
  image: LockedImage,
  home: string | undefined,
  piVersion: string,
): Promise<Record<string, string>> => {
  const path = image.lockfile;

  if (path === undefined) {
    return {};
  }

  if (image.npmGlobal !== undefined) {
    throw new LauncherError(
      "image.lockfile and image.npmGlobal cannot be combined",
      "put the npm packages of image.npmGlobal in the package.json beside the lockfile and lock them there",
    );
  }

  const lockfile = expandHome(path, home);
  const folder = dirname(lockfile);
  const manifestPath = join(folder, MANIFEST);

  const lockText = await readLockText(lockfile, readText);

  const [manifestText, workspaceText] = await Promise.all([
    readLockText(manifestPath, readText),
    readLockText(join(folder, WORKSPACE), readTextIfExists),
  ]);

  scanLockfile(lockText, { path, piVersion });

  checkPackageManager(manifestText, manifestPath);

  const texts = [
    [LOCKFILE, lockText],
    [MANIFEST, manifestText],
    [WORKSPACE, workspaceText],
  ] as const;

  return Object.fromEntries(
    texts.flatMap(([name, text]) => (text === undefined ? [] : [[`${LOCK_DIR}/${name}`, text]])),
  );
};
