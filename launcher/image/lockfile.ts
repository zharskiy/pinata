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

interface Document {
  version?: string;
  keys: Set<string>;
}

interface Entry {
  name: string;
  resolved: boolean;
}

interface ScanState {
  documents: Document[];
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

const RESOLUTION_LINE = /^ {4}resolution:/;

const FLOW_RESOLUTION = /^ {4}resolution: \{(.+)\}$/;

const INTEGRITY_FIELD = /(?:^|, )integrity: sha512-[A-Za-z0-9+/]{86}==(?:, |$)/;

const ENTRY_FIELD = /^ {4,}\S/;

const SUPPORTED_VERSION = /^9\.\d+$/;

const PACKAGE_MANAGER = /^pnpm@\d+\.\d+\.\d+\+sha512\.[0-9a-f]{128}$/;

const SHOWN_LINE = 200;

const REGENERATE_HINT = "use the pnpm-lock.yaml that pnpm writes, unedited; pinata reads lockfileVersion 9";

const newDocument = (): Document => ({ keys: new Set() });

const unquoted = (value: string) => value.replace(/^'(.*)'$/, "$1").replace(/^"(.*)"$/, "$1");

const unrecognised = (scan: LockScan, number: number, line: string) =>
  new LauncherError(
    `image.lockfile: line ${number} of ${scan.path} is not a pnpm lockfile line pinata recognises: ${JSON.stringify(line.slice(0, SHOWN_LINE))}`,
    REGENERATE_HINT,
  );

const withoutIntegrity = (scan: LockScan, entry: Entry) =>
  new LauncherError(
    `image.lockfile: ${scan.path} has no sha512 integrity for ${entry.name}`,
    "pnpm installs a package that has no integrity without checking it; lock that package from a registry so the lockfile records its sha512",
  );

const closedEntry = (scan: LockScan, state: ScanState): ScanState => {
  if (state.entry !== undefined && !state.entry.resolved) {
    throw withoutIntegrity(scan, state.entry);
  }

  return { ...state, entry: undefined };
};

const checkedDocument = (scan: LockScan, document: Document | undefined) => {
  if (document?.version === undefined) {
    throw new LauncherError(
      `image.lockfile: ${scan.path} has a document without lockfileVersion`,
      REGENERATE_HINT,
    );
  }

  if (!SUPPORTED_VERSION.test(document.version)) {
    throw new LauncherError(
      `image.lockfile: ${scan.path} has lockfileVersion ${document.version}, and pinata reads only lockfileVersion 9`,
      "write the lockfile with pnpm 9 or later",
    );
  }
};

const currentDocument = (state: ScanState) => state.documents.at(-1) ?? newDocument();

const topLevelLine = (scan: LockScan, state: ScanState, number: number, line: string): ScanState => {
  const [, key = "", value] = TOP_LINE.exec(line) ?? [];
  const document = currentDocument(state);
  const inlinePackages = key === "packages" && value !== undefined && value !== "{}";

  if (!TOP_KEYS.has(key) || document.keys.has(key) || inlinePackages) {
    throw unrecognised(scan, number, line);
  }

  const closed = closedEntry(scan, state);
  const version = key === "lockfileVersion" && value !== undefined ? unquoted(value) : document.version;
  const keys = new Set([...document.keys, key]);

  return {
    ...closed,
    section: key,
    documents: [...state.documents.slice(0, -1), { version, keys }],
  };
};

const entryLine = (scan: LockScan, state: ScanState, key: string): ScanState => {
  const closed = closedEntry(scan, state);
  const name = unquoted(key);
  const piVersion = name.startsWith(`${PI_PACKAGE}@`) ? name.slice(PI_PACKAGE.length + 1) : undefined;
  const piVersions = piVersion === undefined ? state.piVersions : new Set([...state.piVersions, piVersion]);

  return { ...closed, entry: { name, resolved: false }, piVersions };
};

const resolutionLine = (scan: LockScan, entry: Entry, line: string) => {
  const fields = FLOW_RESOLUTION.exec(line)?.[1] ?? "";

  if (!INTEGRITY_FIELD.test(fields)) {
    throw withoutIntegrity(scan, entry);
  }

  return { ...entry, resolved: true };
};

const packagesLine = (scan: LockScan, state: ScanState, number: number, line: string): ScanState => {
  const key = ENTRY_LINE.exec(line)?.[1];

  if (key !== undefined) {
    return entryLine(scan, state, key);
  }

  if (state.entry === undefined || !ENTRY_FIELD.test(line)) {
    throw unrecognised(scan, number, line);
  }

  return RESOLUTION_LINE.test(line) ? { ...state, entry: resolutionLine(scan, state.entry, line) } : state;
};

const opened = (state: ScanState) =>
  state.documents.length === 0 ? { ...state, documents: [newDocument()] } : state;

const scannedLine = (scan: LockScan) => (state: ScanState, line: string, index: number) => {
  const number = index + 1;

  if (line.trim() === "") {
    return state;
  }

  if (line === "---") {
    const closed = closedEntry(scan, state);

    return { ...closed, section: undefined, documents: [...closed.documents, newDocument()] };
  }

  if (!line.startsWith(" ")) {
    return topLevelLine(scan, opened(state), number, line);
  }

  if (state.section === undefined) {
    throw unrecognised(scan, number, line);
  }

  return state.section === "packages" ? packagesLine(scan, state, number, line) : state;
};

const checkedPiVersions = (scan: LockScan, versions: string[]) => {
  if (versions.length === 0) {
    throw new LauncherError(
      `image.lockfile: ${scan.path} does not lock ${PI_PACKAGE}; the host pi is ${scan.piVersion}`,
      `add ${PI_PACKAGE} ${scan.piVersion} to the dependencies of the package.json beside it and run pnpm install`,
    );
  }

  if (versions.length > 1 || versions[0] !== scan.piVersion) {
    throw new LauncherError(
      `image.lockfile: ${scan.path} locks ${PI_PACKAGE} ${versions.sort().join(" and ")}, and the host pi is ${scan.piVersion}`,
      `lock exactly ${scan.piVersion}, the host pi, and only that version, or install the locked pi on the host`,
    );
  }
};

export const scanLockfile = (text: string, scan: LockScan) => {
  const start: ScanState = { documents: [], piVersions: new Set() };
  const scanned = closedEntry(scan, text.split(/\r?\n/).reduce(scannedLine(scan), start));

  if (scanned.documents.length === 0) {
    checkedDocument(scan, undefined);
  }

  scanned.documents.forEach((document) => {
    checkedDocument(scan, document);
  });

  checkedPiVersions(scan, [...scanned.piVersions]);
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

const readLockText = (path: string, shownPath: string) =>
  readFile(path, "utf8").catch((error: unknown) => {
    throw new LauncherError(`image.lockfile: cannot read ${shownPath}: ${errorMessage(error)}`);
  });

const readOptionalLockText = (path: string) =>
  readTextIfExists(path).catch((error: unknown) => {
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

  const [lockText, manifestText, workspaceText] = await Promise.all([
    readLockText(lockfile, path),
    readLockText(manifestPath, manifestPath),
    readOptionalLockText(join(folder, WORKSPACE)),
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
