import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join } from "node:path";
import {
  hasErrorCode,
  isPlainObject,
  parseJsonOrUndefined,
  readTextOrUndefined,
  writeFileAtomicSync,
} from "../../helpers/index.ts";
import {
  folderMarkerOf,
  readFolderMarkers,
  removeMarker,
  type Side,
  writeFolderMarker,
  writeSessionMarker,
} from "./folder-markers.ts";
import { pathKey } from "./path-key.ts";
import { pooled } from "./pool.ts";
import { entriesIn } from "./real-dirs.ts";
import { NAMESPACE } from "./settings.ts";

const MARKER_EXT = ".json";

export type Live = {
  ids: Set<string>;
  files: Set<string>;
  foreign: Set<string>;
  folders: Set<string>;
  dead: string[];
};

type Current = { agentDir: string; id: string; file?: string; parentSession?: string };

export type Held = { session?: Current; folders: readonly string[] };

export type Liveness = { isAlive: (pid: number) => boolean; side: Side };

type Marker = { id: string; pid: number; file?: unknown; parentSession?: unknown };

export const liveDir = (agentDir: string) => join(agentDir, NAMESPACE, "live");

const writeMarker = (path: string, info: Current) => {
  const marker = {
    id: info.id,
    pid: process.pid,
    file: info.file ?? null,
    parentSession: info.parentSession ?? null,
  };

  try {
    mkdirSync(dirname(path), { recursive: true });

    if (!lstatSync(dirname(path)).isDirectory()) {
      return false;
    }

    writeFileAtomicSync(path, JSON.stringify(marker));

    return true;
  } catch {
    return false;
  }
};

const real = (path: string) => {
  try {
    return realpathSync(path);
  } catch {
    return undefined;
  }
};

const missing = (path: string) => {
  try {
    lstatSync(path);

    return false;
  } catch (error) {
    return hasErrorCode(error, "ENOENT");
  }
};

const resolved = (path: string) => {
  const parent = missing(path) ? real(dirname(path)) : undefined;

  return real(path) ?? (parent && join(parent, basename(path)));
};

const inSessionsRoot = (folder: string, agentDir: string) => {
  const root = resolved(join(agentDir, "sessions"));
  const own = real(folder);

  if (root === undefined) {
    return false;
  }

  return own === undefined ? missing(folder) && resolved(dirname(folder)) === root : dirname(own) === root;
};

const isSessionDir = (folder: string, sessionDir: string | undefined) => {
  const own = resolved(folder);

  return own !== undefined && sessionDir !== undefined && own === resolved(sessionDir);
};

const swept = (file: string, agentDir: string, sessionDir: string | undefined) =>
  isAbsolute(file) && (inSessionsRoot(dirname(file), agentDir) || isSessionDir(dirname(file), sessionDir));

const folderMarkers = (
  file: string | undefined,
  info: Current,
  side: Side,
  sessionDir: string | undefined,
) => (file && swept(file, info.agentDir, sessionDir) ? [folderMarkerOf(side, file)] : []);

const markerPaths = (info: Current, side: Side, sessionDir: string | undefined) => ({
  central: side.launch ? [] : [join(liveDir(info.agentDir), `${info.id}.${process.pid}${MARKER_EXT}`)],
  own: folderMarkers(info.file, info, side, sessionDir),
  parent: folderMarkers(info.parentSession, info, side, sessionDir),
});

type Owner = { markers?: string[] };

export const claimMarkers = (owner: Owner, info: Current, side: Side, sessionDir?: string) => {
  const wanted = markerPaths(info, side, sessionDir);
  const failed = [
    ...wanted.central.filter((path) => !writeMarker(path, info)),
    ...wanted.own.filter((path) => !writeSessionMarker(path)),
  ];
  const parents = wanted.parent.filter(writeFolderMarker);
  const next = [...wanted.central, ...wanted.own].filter((path) => !failed.includes(path)).concat(parents);
  const previous = owner.markers ?? [];

  previous.filter((path) => !next.includes(path)).forEach(removeMarker);
  owner.markers = next;

  return failed.length > 0 ? `${dirname(failed[0])}: cannot write the liveness marker` : undefined;
};

export const releaseMarkers = (owner: Owner) => {
  owner.markers?.forEach(removeMarker);
  owner.markers = [];
};

const readMarker = async (path: string) => ({
  path,
  data: parseJsonOrUndefined((await readTextOrUndefined(path)) ?? ""),
});

const paths = (owner: { file?: unknown; parentSession?: unknown }) =>
  [owner.file, owner.parentSession].filter((path): path is string => typeof path === "string").map(pathKey);

export const isLive = (live: Live, id: string | undefined, file: string, forced = false) =>
  (id !== undefined && live.ids.has(id)) ||
  (live.files.has(pathKey(file)) && !(forced && live.foreign.has(pathKey(file)))) ||
  live.folders.has(pathKey(dirname(file)));

const readCentral = async (agentDir: string, isAlive: (pid: number) => boolean) => {
  const dir = liveDir(agentDir);
  const entries = await entriesIn(dir);

  if (!entries) {
    return undefined;
  }

  const files = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(MARKER_EXT))
    .map((entry) => join(dir, entry.name));
  const markers = await pooled(files, readMarker, 1);

  const live = (data: unknown): data is Marker =>
    isPlainObject(data) && typeof data.id === "string" && typeof data.pid === "number" && isAlive(data.pid);

  const checked = markers.map(({ path, data }) => ({ path, marker: live(data) ? data : undefined }));

  return {
    alive: checked.flatMap(({ marker }) => (marker ? [marker] : [])),
    dead: checked.filter(({ marker }) => !marker).map(({ path }) => path),
  };
};

export const readLive = async (
  agentDir: string,
  held: Held,
  folders: readonly string[],
  liveness: Liveness,
): Promise<Live | undefined> => {
  const central = liveness.side.launch
    ? { alive: [], dead: [] }
    : await readCentral(agentDir, liveness.isAlive);

  if (!central) {
    return undefined;
  }

  const marked = await readFolderMarkers(folders, liveness.side, liveness.isAlive);

  if (!marked) {
    return undefined;
  }

  const heldFolders = new Set(held.folders.map(pathKey));
  const outside = (marker: string) => !heldFolders.has(pathKey(dirname(dirname(dirname(marker)))));
  const judged = new Set([
    ...(held.session ? paths(held.session) : []),
    ...central.alive.flatMap(paths),
    ...marked.files.map(pathKey),
  ]);
  const foreign = marked.foreign.map(pathKey);

  return {
    ids: new Set([...(held.session ? [held.session.id] : []), ...central.alive.map((marker) => marker.id)]),
    files: new Set([...judged, ...foreign]),
    foreign: new Set(foreign.filter((file) => !judged.has(file))),
    folders: heldFolders,
    dead: [...central.dead, ...marked.dead.filter(outside)],
  };
};
